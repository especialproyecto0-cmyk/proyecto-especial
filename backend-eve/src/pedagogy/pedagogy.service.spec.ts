import { describe, it, expect, vi } from 'vitest';
import { PedagogyService } from './pedagogy.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from '../leaders/leader.entity.js';
import { PedagogyNote } from './pedagogy-note.entity.js';
import { PedagogyAssignment } from './pedagogy-assignment.entity.js';
import { User } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';
import { PedagogyLeaderAssignment } from './pedagogy-leader-assignment.entity.js';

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
  const leaderAssignmentsRepository = mockRepository<PedagogyLeaderAssignment>();
  // Sin líderes sueltos, salvo que la prueba diga otra cosa
  vi.mocked(leaderAssignmentsRepository.find).mockResolvedValue([]);
  vi.mocked(leaderAssignmentsRepository.createQueryBuilder).mockImplementation(() => leaderQb(0) as any);

  const service = new PedagogyService(
    leadersRepository,
    notesRepository,
    assignmentsRepository,
    usersRepository,
    peopleRepository,
    leaderAssignmentsRepository,
  );

  return { service, leadersRepository, notesRepository, assignmentsRepository, leaderAssignmentsRepository };
}

// Query builder de las asignaciones de líderes sueltos (contar y borrar)
function leaderQb(count: number) {
  return {
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    getCount: vi.fn().mockResolvedValue(count),
    execute: vi.fn().mockResolvedValue({}),
  };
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

    it('incluye los líderes sueltos, sin repetir el que ya salió por su coordinador', async () => {
      const { service, assignmentsRepository, leadersRepository, leaderAssignmentsRepository } = buildService();
      vi.mocked(assignmentsRepository.find).mockResolvedValue([
        { pedagogoCedula: 'ped-1', coordinatorCedula: 'coord-1', pedagogo: { firstName: 'Pedro', lastName: 'Gomez' } } as any,
      ]);
      vi.mocked(leadersRepository.find).mockResolvedValue([{ personCedula: 'lider-1', coordinatorCedula: 'coord-1', person: {} } as any]);
      const suelto = (leaderCedula: string, coordinatorCedula: string) =>
        ({
          pedagogoCedula: 'ped-1',
          leaderCedula,
          pedagogo: { firstName: 'Pedro', lastName: 'Gomez' },
          leader: { coordinatorCedula, person: { firstName: 'Yelis', lastName: 'Diaz' }, coordinator: { person: { firstName: 'Otra', lastName: 'Coord' } } },
        }) as any;
      vi.mocked(leaderAssignmentsRepository.find).mockResolvedValue([suelto('lider-1', 'coord-1'), suelto('lider-9', 'coord-2')]);

      const rows = await service.getPedagogoLeaderRoster();
      expect(rows.map((r) => [r.leaderCedula, r.coordinatorName])).toEqual([
        ['lider-1', '—'],
        ['lider-9', 'Otra Coord'],
      ]);
    });
  });

  describe('líderes sueltos (de varios coordinadores)', () => {
    it('getMyLeaders suma los de sus coordinadores y los sueltos en una sola consulta', async () => {
      const { service, assignmentsRepository, leadersRepository, leaderAssignmentsRepository } = buildService();
      vi.mocked(assignmentsRepository.find).mockResolvedValue([{ coordinatorCedula: 'coord-1' } as any]);
      vi.mocked(leaderAssignmentsRepository.find).mockResolvedValue([{ leaderCedula: 'lider-9' } as any]);
      vi.mocked(leadersRepository.find).mockResolvedValue([]);
      await service.getMyLeaders('ped-1');
      const where = (vi.mocked(leadersRepository.find).mock.calls[0][0] as any).where;
      expect(where.map((w: any) => Object.keys(w)[0])).toEqual(['coordinatorCedula', 'personCedula']);
      expect(where[1].personCedula.value).toEqual(['lider-9']);
    });

    it('getMyLeaders sin nada asignado no consulta líderes', async () => {
      const { service, assignmentsRepository, leadersRepository } = buildService();
      vi.mocked(assignmentsRepository.find).mockResolvedValue([]);
      expect(await service.getMyLeaders('ped-1')).toEqual([]);
      expect(leadersRepository.find).not.toHaveBeenCalled();
    });

    it('el pedagogo puede evaluar a un líder suelto aunque no tenga a su coordinador', async () => {
      const { service, assignmentsRepository, leadersRepository, leaderAssignmentsRepository } = buildService();
      vi.mocked(leadersRepository.findOneBy).mockResolvedValue({ personCedula: 'lider-9', coordinatorCedula: 'coord-2' } as Leader);
      vi.mocked(assignmentsRepository.existsBy).mockResolvedValue(false);
      vi.mocked(leaderAssignmentsRepository.existsBy).mockResolvedValue(true);
      await expect(service.assertPedagogoCanAccessLeader('ped-1', 'lider-9')).resolves.toMatchObject({ personCedula: 'lider-9' });

      vi.mocked(leaderAssignmentsRepository.existsBy).mockResolvedValue(false);
      await expect(service.assertPedagogoCanAccessLeader('ped-1', 'lider-9')).rejects.toThrow('no está entre tus asignados');
    });

    it('assignLeaders guarda solo los nuevos: salta repetidos, cubiertos por su coordinador y cédulas que no son líderes', async () => {
      const { service, assignmentsRepository, leadersRepository, leaderAssignmentsRepository } = buildService();
      vi.mocked(leadersRepository.find).mockResolvedValue([
        { personCedula: 'nuevo-a', coordinatorCedula: 'coord-2' },
        { personCedula: 'nuevo-b', coordinatorCedula: 'coord-3' },
        { personCedula: 'ya-suelto', coordinatorCedula: 'coord-2' },
        { personCedula: 'cubierto', coordinatorCedula: 'coord-1' },
      ] as Leader[]);
      vi.mocked(leaderAssignmentsRepository.find).mockResolvedValue([{ leaderCedula: 'ya-suelto' } as any]);
      vi.mocked(assignmentsRepository.find).mockResolvedValue([{ coordinatorCedula: 'coord-1' } as any]);
      vi.mocked(leaderAssignmentsRepository.create).mockImplementation((x: any) => x);

      const result = await service.assignLeaders('ped-1', ['nuevo-a', 'nuevo-b', 'ya-suelto', 'cubierto', 'no-existe', 'nuevo-a']);
      expect(result).toEqual({ assigned: 2, skipped: 3, covered: 1 });
      expect(leaderAssignmentsRepository.save).toHaveBeenCalledWith([
        { pedagogoCedula: 'ped-1', leaderCedula: 'nuevo-a' },
        { pedagogoCedula: 'ped-1', leaderCedula: 'nuevo-b' },
      ]);
    });

    it('assignLeaders sin líderes no guarda nada', async () => {
      const { service, leaderAssignmentsRepository } = buildService();
      await expect(service.assignLeaders('ped-1', [])).rejects.toThrow('Falta el pedagogo o los líderes');
      expect(leaderAssignmentsRepository.save).not.toHaveBeenCalled();
    });

    it('borrar asignaciones de un coordinador también borra los líderes sueltos que son de él', async () => {
      const { service, assignmentsRepository, leaderAssignmentsRepository } = buildService();
      const qb = leaderQb(2);
      vi.mocked(leaderAssignmentsRepository.createQueryBuilder).mockReturnValue(qb as any);
      vi.mocked(assignmentsRepository.count).mockResolvedValue(3);
      expect(await service.previewDeleteAssignments('coord-1')).toEqual({ assignments: 5 });

      vi.mocked(assignmentsRepository.delete).mockResolvedValue({ affected: 3 } as any);
      expect(await service.deleteAssignments('coord-1')).toEqual({ deleted: 5 });
      expect(qb.from).toHaveBeenCalledWith(PedagogyLeaderAssignment);
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('FROM leaders WHERE "coordinatorCedula"'), { coordinatorCedula: 'coord-1' });
      expect(qb.execute).toHaveBeenCalled();
    });
  });

  describe('asignar y quitar en bloque (Asignaciones)', () => {
    it('assignBulk da coordinadores completos nuevos, quita los sueltos que sobran y asigna los líderes sueltos', async () => {
      const { service, assignmentsRepository, leadersRepository, leaderAssignmentsRepository } = buildService();
      const usersRepository = (service as any).usersRepository;
      vi.mocked(usersRepository.existsBy).mockResolvedValue(true);
      // Ya tenía coord-1; coord-9 no existe
      vi.mocked(assignmentsRepository.find).mockResolvedValue([{ coordinatorCedula: 'coord-1' } as any]);
      vi.mocked(leadersRepository.manager.query).mockResolvedValue([{ personCedula: 'coord-2' }]);
      vi.mocked(assignmentsRepository.create).mockImplementation((x: any) => x);
      const qb = leaderQb(0);
      vi.mocked(leaderAssignmentsRepository.createQueryBuilder).mockReturnValue(qb as any);
      vi.mocked(leadersRepository.find).mockResolvedValue([{ personCedula: 'lider-5', coordinatorCedula: 'coord-7' }] as Leader[]);
      vi.mocked(leaderAssignmentsRepository.create).mockImplementation((x: any) => x);

      const result = await service.assignBulk('ped-1', ['coord-1', 'coord-2', 'coord-9'], ['lider-5']);
      expect(result).toEqual({ coordinators: 1, leaders: 1, skipped: 2 });
      expect(leadersRepository.manager.query).toHaveBeenCalledWith(expect.stringContaining('FROM coordinators'), [['coord-2', 'coord-9']]);
      expect(assignmentsRepository.save).toHaveBeenCalledWith([{ pedagogoCedula: 'ped-1', coordinatorCedula: 'coord-2' }]);
      expect(qb.where).toHaveBeenCalledWith('"pedagogoCedula" = :pedagogoCedula', { pedagogoCedula: 'ped-1' });
      expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('IN (:...coordinators)'), { coordinators: ['coord-2'] });
      expect(leaderAssignmentsRepository.save).toHaveBeenCalledWith([{ pedagogoCedula: 'ped-1', leaderCedula: 'lider-5' }]);
    });

    it('assignBulk rechaza un pedagogo que no existe, sin guardar nada', async () => {
      const { service, assignmentsRepository } = buildService();
      vi.mocked((service as any).usersRepository.existsBy).mockResolvedValue(false);
      await expect(service.assignBulk('nadie', ['coord-1'], [])).rejects.toThrow('Ese pedagogo no existe');
      expect(assignmentsRepository.save).not.toHaveBeenCalled();
    });

    it('assignBulk sin coordinadores ni líderes es un error', async () => {
      const { service } = buildService();
      await expect(service.assignBulk('ped-1', [], [])).rejects.toThrow('Falta el pedagogo');
    });

    it('removeBulk borra solo los ids que llegan, de las dos tablas', async () => {
      const { service, assignmentsRepository, leaderAssignmentsRepository } = buildService();
      vi.mocked(assignmentsRepository.delete).mockResolvedValue({ affected: 2 } as any);
      vi.mocked(leaderAssignmentsRepository.delete).mockResolvedValue({ affected: 70 } as any);
      const leaderIds = Array.from({ length: 70 }, (_, i) => i + 1);
      expect(await service.removeBulk([10, 11, 10], leaderIds)).toEqual({ removed: 72 });
      expect(assignmentsRepository.delete).toHaveBeenCalledWith({ id: expect.objectContaining({ _value: [10, 11] }) });
      expect(leaderAssignmentsRepository.delete).toHaveBeenCalledWith({ id: expect.objectContaining({ _value: leaderIds }) });
    });

    it('removeBulk solo con líderes no toca los coordinadores completos', async () => {
      const { service, assignmentsRepository, leaderAssignmentsRepository } = buildService();
      vi.mocked(leaderAssignmentsRepository.delete).mockResolvedValue({ affected: 1 } as any);
      expect(await service.removeBulk([], [5])).toEqual({ removed: 1 });
      expect(assignmentsRepository.delete).not.toHaveBeenCalled();
    });

    it('removeBulk sin nada es un error', async () => {
      const { service } = buildService();
      await expect(service.removeBulk(undefined, ['x'])).rejects.toThrow('No hay asignaciones para quitar');
    });
  });
});
