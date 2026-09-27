import { describe, it, expect, vi } from 'vitest';
import { PedagogyService } from './pedagogy.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from '../leaders/leader.entity.js';
import { PedagogyNote } from './pedagogy-note.entity.js';
import { PedagogyAssignment } from './pedagogy-assignment.entity.js';
import { User } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';

// Estos métodos son los del borrado definitivo de historial "que sobrevive"
// (notas, asignaciones Pedagogo-Coordinador) que se agregaron esta sesión en
// Configuración — lo importante a probar es que el alcance (todo / un
// Coordinador / un Líder) de verdad filtra y no borra de más.
function buildService() {
  const leadersRepository = mockRepository<Leader>();
  const notesRepository = mockRepository<PedagogyNote>();
  const assignmentsRepository = mockRepository<PedagogyAssignment>();
  const usersRepository = mockRepository<User>();
  const peopleRepository = mockRepository<Person>();

  const service = new PedagogyService(leadersRepository, notesRepository, assignmentsRepository, usersRepository, peopleRepository);

  return { service, leadersRepository, notesRepository, assignmentsRepository };
}

describe('PedagogyService', () => {
  it('should be defined', () => {
    const { service } = buildService();
    expect(service).toBeDefined();
  });

  describe('previewDeleteAssignments / deleteAssignments', () => {
    it('sin coordinatorCedula cuenta y borra TODAS las asignaciones', async () => {
      const { service, assignmentsRepository } = buildService();
      vi.mocked(assignmentsRepository.count).mockResolvedValue(7);
      const preview = await service.previewDeleteAssignments();
      expect(preview).toEqual({ assignments: 7 });
      expect(assignmentsRepository.count).toHaveBeenCalledWith();

      const qb = { delete: vi.fn().mockReturnThis(), from: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue({}) };
      vi.mocked(assignmentsRepository.createQueryBuilder).mockReturnValue(qb as any);
      const result = await service.deleteAssignments();
      expect(result).toEqual({ deleted: 7 });
      expect(qb.from).toHaveBeenCalledWith(PedagogyAssignment);
    });

    it('con coordinatorCedula solo cuenta y borra las de ESE coordinador', async () => {
      const { service, assignmentsRepository } = buildService();
      vi.mocked(assignmentsRepository.count).mockResolvedValue(3);
      const preview = await service.previewDeleteAssignments('coord-1');
      expect(preview).toEqual({ assignments: 3 });
      expect(assignmentsRepository.count).toHaveBeenCalledWith({ where: { coordinatorCedula: 'coord-1' } });

      vi.mocked(assignmentsRepository.delete).mockResolvedValue({ affected: 3 } as any);
      const result = await service.deleteAssignments('coord-1');
      expect(result).toEqual({ deleted: 3 });
      expect(assignmentsRepository.delete).toHaveBeenCalledWith({ coordinatorCedula: 'coord-1' });
      // No debe haber tocado el camino de "borrar todas" (createQueryBuilder)
      expect(assignmentsRepository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  describe('notas de un líder puntual', () => {
    it('previewDeleteNotes cuenta las notas de ese líder', async () => {
      const { service, notesRepository } = buildService();
      vi.mocked(notesRepository.count).mockResolvedValue(4);
      const result = await service.previewDeleteNotes('lider-1');
      expect(result).toEqual({ notes: 4 });
      expect(notesRepository.count).toHaveBeenCalledWith({ where: { leaderCedula: 'lider-1' } });
    });

    it('deleteNotesForLeader borra las notas y limpia el pedagogyStatus del líder', async () => {
      const { service, notesRepository, leadersRepository } = buildService();
      vi.mocked(notesRepository.delete).mockResolvedValue({ affected: 4 } as any);
      const result = await service.deleteNotesForLeader('lider-1');
      expect(result).toEqual({ deleted: 4 });
      expect(notesRepository.delete).toHaveBeenCalledWith({ leaderCedula: 'lider-1' });
      expect(leadersRepository.update).toHaveBeenCalledWith({ personCedula: 'lider-1' }, { pedagogyStatus: null });
    });
  });

  describe('notas de TODOS los líderes de un coordinador', () => {
    it('sin líderes bajo ese coordinador, no cuenta notas (evita un In([]) que traería todo)', async () => {
      const { service, leadersRepository, notesRepository } = buildService();
      vi.mocked(leadersRepository.find).mockResolvedValue([]);
      const preview = await service.previewDeleteNotesForCoordinator('coord-1');
      expect(preview).toEqual({ notes: 0 });
      expect(notesRepository.count).not.toHaveBeenCalled();
    });

    it('con líderes, cuenta y borra solo las notas de esos líderes', async () => {
      const { service, leadersRepository, notesRepository } = buildService();
      vi.mocked(leadersRepository.find).mockResolvedValue([
        { personCedula: 'lider-1' } as Leader,
        { personCedula: 'lider-2' } as Leader,
      ]);
      vi.mocked(notesRepository.count).mockResolvedValue(9);
      const preview = await service.previewDeleteNotesForCoordinator('coord-1');
      expect(preview).toEqual({ notes: 9 });
      const countCall = vi.mocked(notesRepository.count).mock.calls[0][0] as any;
      expect(countCall.where.leaderCedula.value).toEqual(['lider-1', 'lider-2']);

      vi.mocked(notesRepository.delete).mockResolvedValue({ affected: 9 } as any);
      const result = await service.deleteNotesForCoordinator('coord-1');
      expect(result).toEqual({ deleted: 9 });
      expect(leadersRepository.update).toHaveBeenCalledWith({ coordinatorCedula: 'coord-1' }, { pedagogyStatus: null });
    });

    it('deleteNotesForCoordinator sin líderes no borra nada ni toca pedagogyStatus', async () => {
      const { service, leadersRepository, notesRepository } = buildService();
      vi.mocked(leadersRepository.find).mockResolvedValue([]);
      const result = await service.deleteNotesForCoordinator('coord-vacio');
      expect(result).toEqual({ deleted: 0 });
      expect(notesRepository.delete).not.toHaveBeenCalled();
      expect(leadersRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('previewDeleteAllNotes / deleteAllNotes', () => {
    it('cuenta y borra TODAS las notas, y limpia el pedagogyStatus de TODOS los líderes', async () => {
      const { service, notesRepository, leadersRepository } = buildService();
      vi.mocked(notesRepository.count).mockResolvedValue(20);
      const preview = await service.previewDeleteAllNotes();
      expect(preview).toEqual({ notes: 20 });

      const notesQb = { delete: vi.fn().mockReturnThis(), from: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue({}) };
      const leadersQb = { update: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue({}) };
      vi.mocked(notesRepository.createQueryBuilder).mockReturnValue(notesQb as any);
      vi.mocked(leadersRepository.createQueryBuilder).mockReturnValue(leadersQb as any);

      const result = await service.deleteAllNotes();
      expect(result).toEqual({ deleted: 20 });
      expect(notesQb.from).toHaveBeenCalledWith(PedagogyNote);
      expect(leadersQb.set).toHaveBeenCalledWith({ pedagogyStatus: null });
    });
  });

  describe('getPedagogoLeaderRoster()', () => {
    it('arma una fila por cada líder de los coordinadores asignados a cada pedagogo', async () => {
      const { service, assignmentsRepository, leadersRepository } = buildService();
      vi.mocked(assignmentsRepository.find).mockResolvedValue([
        {
          pedagogoCedula: 'ped-1',
          coordinatorCedula: 'coord-1',
          pedagogo: { firstName: 'Pedro', lastName: 'Gomez' },
          coordinator: { person: { firstName: 'Carlos', lastName: 'Ruiz', phone: '3000000000' } },
        } as any,
      ]);
      vi.mocked(leadersRepository.find).mockResolvedValue([
        {
          personCedula: 'lider-1',
          coordinatorCedula: 'coord-1',
          person: { firstName: 'Ana', lastName: 'Perez', phone: '3111111111', email: 'ana@x.com', address: 'Calle 1' },
        } as any,
      ]);

      const rows = await service.getPedagogoLeaderRoster();

      expect(rows).toEqual([
        {
          pedagogoCedula: 'ped-1',
          pedagogoName: 'Pedro Gomez',
          leaderCedula: 'lider-1',
          leaderName: 'Ana Perez',
          leaderPhone: '3111111111',
          leaderEmail: 'ana@x.com',
          leaderAddress: 'Calle 1',
          coordinatorCedula: 'coord-1',
          coordinatorName: 'Carlos Ruiz',
          coordinatorPhone: '3000000000',
        },
      ]);

      const findCall = vi.mocked(leadersRepository.find).mock.calls[0][0] as any;
      expect(findCall.where.coordinatorCedula.value).toEqual(['coord-1']);
      expect(findCall.relations).toEqual(['person']);
    });

    it('sin asignaciones, no consulta líderes y devuelve una lista vacía', async () => {
      const { service, assignmentsRepository, leadersRepository } = buildService();
      vi.mocked(assignmentsRepository.find).mockResolvedValue([]);

      const rows = await service.getPedagogoLeaderRoster();

      expect(rows).toEqual([]);
      expect(leadersRepository.find).not.toHaveBeenCalled();
    });
  });
});
