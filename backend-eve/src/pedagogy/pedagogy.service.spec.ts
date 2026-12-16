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

  return { service, leadersRepository, notesRepository, assignmentsRepository, leaderAssignmentsRepository, usersRepository, peopleRepository };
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

  // Punto 81: el mapa de líderes con la dirección limpia (la de Google) y «Poner en el mapa» del Admin
  describe('ubicación de los líderes', () => {
    it('cada líder trae solo lo del mapa y la dirección limpia para «Buscarlo en Google Maps»', async () => {
      const { service, leadersRepository } = buildService();
      (leadersRepository as any).query = vi.fn().mockResolvedValue([
        { personCedula: '1', coordinatorCedula: '9', firstName: 'ANA', lastName: 'GÓMEZ', address: 'KR 31 #64-55 BLOQUE 2', lat: 10.9, lng: -74.8, geoPrecision: 'street', coordFirst: 'CARLOS', coordLast: 'PÉREZ' },
        { personCedula: '2', coordinatorCedula: '9', firstName: 'BETO', lastName: 'RUIZ', address: null, coordFirst: null },
      ]);
      const list = await service.getLeadersLocations();
      expect(list.map((l) => l.searchAddress)).toEqual(['Carrera 31 64-55', null]);
      expect(list[0]).toMatchObject({ person: { lat: 10.9, geoPrecision: 'street' }, coordinator: { person: { firstName: 'CARLOS' } } });
      expect(list[1].coordinator).toBeNull();
      expect(vi.mocked(leadersRepository.query).mock.calls[0][1]).toEqual([]);
      await service.getLeadersLocations(['9']);
      expect(vi.mocked(leadersRepository.query).mock.calls[1][0]).toContain('ANY($1)');
      expect(vi.mocked(leadersRepository.query).mock.calls[1][1]).toEqual([['9']]);
    });

    it('«Poner en el mapa» guarda el punto a mano, con la dirección de ahora', async () => {
      const { service, leadersRepository, peopleRepository } = buildService();
      vi.mocked(leadersRepository.findOne).mockResolvedValue({ personCedula: '1', person: { address: 'KR 31 #64-55' } } as any);
      const out = await service.setLeaderHome(' 1 ', { lat: 10.97, lng: -74.79 });
      expect(out).toMatchObject({ ok: true, precision: 'manual' });
      expect(peopleRepository.update).toHaveBeenCalledWith(
        { cedula: '1' },
        expect.objectContaining({ lat: 10.97, lng: -74.79, geoPrecision: 'manual', geocodedAddress: 'KR 31 #64-55', geocodeMisses: 0 }),
      );
    });

    it('no acepta un punto fuera de Colombia ni a alguien que no es líder de la campaña', async () => {
      const { service, leadersRepository, peopleRepository } = buildService();
      await expect(service.setLeaderHome('1', { lat: 40.4, lng: -3.7 })).rejects.toThrow('Ese punto no está en Colombia');
      vi.mocked(leadersRepository.findOne).mockResolvedValue(null);
      await expect(service.setLeaderHome('9', { lat: 10.97, lng: -74.79 })).rejects.toThrow('Ese líder no es de esta campaña');
      expect(peopleRepository.update).not.toHaveBeenCalled();
    });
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

    // n.º 180: recibía la ficha entera del líder y de su coordinador, y el usuario de quien los digitó
    it('getMyLeaders manda solo lo que usa su pantalla (nombre, celular, dirección y ubicación)', async () => {
      const { service, assignmentsRepository, leadersRepository, leaderAssignmentsRepository } = buildService();
      vi.mocked(assignmentsRepository.find).mockResolvedValue([{ coordinatorCedula: 'coord-1' } as any]);
      vi.mocked(leaderAssignmentsRepository.find).mockResolvedValue([]);
      const person = (cedula: string) => ({
        cedula,
        firstName: 'ANA',
        lastName: 'RUIZ',
        phone: '3001112233',
        phone2: '3009998877',
        email: 'ana@correo.co',
        birthDate: '1980-01-02',
        sex: 'F',
        address: 'CALLE 1 # 2-3',
        neighborhood: 'CENTRO',
        lat: 4.6,
        lng: -74.1,
        geoPrecision: 'exacta',
        restoredBy: 'jorge.super',
      });
      vi.mocked(leadersRepository.find).mockResolvedValue([
        {
          personCedula: 'lider-1',
          coordinatorCedula: 'coord-1',
          pedagogyStatus: null,
          enteredBy: 'dig.ana',
          person: person('lider-1'),
          coordinator: { personCedula: 'coord-1', enteredBy: 'dig.luis', person: person('coord-1') },
        } as any,
      ]);
      const [leader] = await service.getMyLeaders('ped-1');
      const text = JSON.stringify(leader);
      for (const extra of ['ana@correo.co', '1980-01-02', '3009998877', 'dig.ana', 'dig.luis', 'jorge.super', '"sex"']) expect(text).not.toContain(extra);
      expect(leader.person).toMatchObject({ firstName: 'ANA', phone: '3001112233', address: 'CALLE 1 # 2-3', lat: 4.6, lng: -74.1 });
      expect(leader.coordinator?.person).toEqual({ cedula: 'coord-1', firstName: 'ANA', lastName: 'RUIZ', phone: '3001112233' });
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

  describe('dirección incorrecta: "no vive aquí" y barrio de la corrección', () => {
    const base = { leaderCedula: 'lider-1', status: 'revisit' as const, hasPublicity: true, phoneCorrect: true, suggestedPhone: null, notes: 'Los vecinos dicen que se mudó' };
    function withNote() {
      const ctx = buildService();
      vi.spyOn(ctx.service, 'assertPedagogoCanAccessLeader').mockResolvedValue(undefined);
      vi.mocked(ctx.notesRepository.create).mockImplementation((x: any) => x);
      vi.mocked(ctx.notesRepository.save).mockImplementation(async (x: any) => ({ id: 9, ...x }));
      vi.mocked(ctx.leadersRepository.update).mockResolvedValue({} as any);
      return ctx;
    }

    it('"no vive aquí" se guarda sin dirección nueva y recuerda la dirección de ese día', async () => {
      const { service, notesRepository } = withNote();
      const people = (service as any).peopleRepository;
      vi.mocked(people.findOneBy).mockResolvedValue({ cedula: 'lider-1', address: 'CALLE 1 #2-3' });
      const note = await service.createNote('ped-1', { ...base, addressCorrect: false, addressUnknown: true, suggestedAddress: null });
      expect(note).toMatchObject({ addressCorrect: false, addressUnknown: true, suggestedAddress: null, suggestedNeighborhood: null, addressAtVisit: 'CALLE 1 #2-3' });
      expect(notesRepository.save).toHaveBeenCalled();
    });

    it('si no marca "no vive aquí", sigue pidiendo la dirección nueva', async () => {
      const { service } = withNote();
      await expect(service.createNote('ped-1', { ...base, addressCorrect: false, suggestedAddress: '' })).rejects.toThrow('Falta la dirección corregida');
    });

    it('con la dirección nueva guarda también el barrio, en mayúsculas', async () => {
      const { service } = withNote();
      const note = await service.createNote('ped-1', { ...base, addressCorrect: false, suggestedAddress: 'Calle 45b # 23-10', suggestedNeighborhood: 'las delicias' });
      expect(note).toMatchObject({ addressUnknown: false, suggestedNeighborhood: 'LAS DELICIAS', addressAtVisit: null });
      expect(note.suggestedAddress).toBeTruthy();
    });

    it('Correcciones: el "no vive aquí" sale aparte mientras el líder tenga la misma dirección', async () => {
      const { service, notesRepository } = buildService();
      const leader = (address: string) => ({ person: { firstName: 'Ana', lastName: 'P', address, neighborhood: 'CENTRO', phone: '300' }, coordinator: { person: { firstName: 'C', lastName: 'X' } } });
      vi.mocked(notesRepository.find).mockResolvedValue([
        { id: 1, leaderCedula: 'a', addressCorrect: false, addressUnknown: true, addressCorrectionApplied: false, addressAtVisit: 'CALLE 1 #2-3', notes: 'se mudó', leader: leader('CALLE 1 #2-3'), reviewedByPerson: { firstName: 'P', lastName: 'Q' } },
        { id: 2, leaderCedula: 'b', addressCorrect: false, addressUnknown: true, addressCorrectionApplied: false, addressAtVisit: 'CALLE 1 #2-3', notes: 'se mudó', leader: leader('CARRERA 9 #9-9'), reviewedByPerson: null },
        { id: 3, leaderCedula: 'c', addressCorrect: false, addressUnknown: false, addressCorrectionApplied: false, suggestedAddress: 'CALLE 5 #6-7', suggestedNeighborhood: 'BOSTON', leader: leader('CALLE 1 #2-3'), reviewedByPerson: null },
      ] as any);
      const pending = await service.getPendingCorrections();
      expect(pending.map((p) => p.noteId)).toEqual([1, 3]); // el 2 ya cambió de dirección en su ficha
      expect(pending[0]).toMatchObject({ addressUnknown: { address: 'CALLE 1 #2-3' }, addressCorrection: null, observation: 'se mudó', leaderPhone: '300' });
      expect(pending[1].addressCorrection).toMatchObject({ suggested: 'CALLE 5 #6-7', suggestedNeighborhood: 'BOSTON', previousNeighborhood: 'CENTRO' });
    });

    it('aplicar la corrección cambia dirección y barrio; "Ya lo resolví" solo marca el no-vive-aquí', async () => {
      const { service, notesRepository } = buildService();
      const people = (service as any).peopleRepository;
      vi.mocked(people.update).mockResolvedValue({} as any);
      vi.mocked(notesRepository.findOneBy).mockResolvedValueOnce({ id: 3, leaderCedula: 'c', addressCorrect: false, addressCorrectionApplied: false, suggestedAddress: 'CALLE 5 #6-7', suggestedNeighborhood: 'BOSTON' } as any);
      vi.mocked(notesRepository.save).mockImplementation(async (x: any) => x);
      expect(await service.applyCorrections([{ noteId: 3, field: 'address' }])).toEqual({ applied: 1 });
      expect(people.update).toHaveBeenCalledWith({ cedula: 'c' }, expect.objectContaining({ neighborhood: 'BOSTON' }));

      const unknown = { id: 1, addressUnknown: true, addressCorrectionApplied: false };
      vi.mocked(notesRepository.findOneBy).mockResolvedValueOnce(unknown as any);
      expect(await service.resolveUnknown(1, 'address')).toEqual({ resolved: true });
      expect(unknown.addressCorrectionApplied).toBe(true);
      vi.mocked(notesRepository.findOneBy).mockResolvedValueOnce({ id: 3, addressUnknown: false } as any);
      await expect(service.resolveUnknown(3, 'address')).rejects.toThrow('no existe');
    });
  });

  describe('teléfono incorrecto: "no sé cuál es el correcto"', () => {
    const base = { leaderCedula: 'lider-1', status: 'revisit' as const, hasPublicity: true, addressCorrect: true, suggestedAddress: null, notes: 'Contestó otra persona' };
    function withNote() {
      const ctx = buildService();
      vi.spyOn(ctx.service, 'assertPedagogoCanAccessLeader').mockResolvedValue(undefined);
      vi.mocked(ctx.notesRepository.create).mockImplementation((x: any) => x);
      vi.mocked(ctx.notesRepository.save).mockImplementation(async (x: any) => ({ id: 9, ...x }));
      vi.mocked(ctx.leadersRepository.update).mockResolvedValue({} as any);
      return ctx;
    }

    it('se guarda sin número nuevo y recuerda el número de ese día', async () => {
      const { service } = withNote();
      const people = (service as any).peopleRepository;
      vi.mocked(people.findOneBy).mockResolvedValue({ cedula: 'lider-1', address: 'CALLE 1 #2-3', phone: '3001234567' });
      const note = await service.createNote('ped-1', { ...base, phoneCorrect: false, phoneUnknown: true, suggestedPhone: '3119998877' });
      expect(note).toMatchObject({ phoneCorrect: false, phoneUnknown: true, suggestedPhone: null, phoneAtVisit: '3001234567', addressAtVisit: null });
    });

    it('si no marca "no sé cuál es", sigue pidiendo el número nuevo', async () => {
      const { service } = withNote();
      await expect(service.createNote('ped-1', { ...base, phoneCorrect: false, suggestedPhone: '' })).rejects.toThrow('Falta el teléfono corregido');
    });

    it('con el número nuevo queda como antes, sin "no sé"', async () => {
      const { service } = withNote();
      const note = await service.createNote('ped-1', { ...base, phoneCorrect: false, suggestedPhone: '311 999 8877' });
      expect(note).toMatchObject({ phoneUnknown: false, phoneAtVisit: null, suggestedPhone: '3119998877' });
    });

    it('Correcciones: sale aparte mientras el líder tenga el mismo número; "Ya lo resolví" lo quita', async () => {
      const { service, notesRepository } = buildService();
      const leader = (phone: string) => ({ person: { firstName: 'Ana', lastName: 'P', address: 'CALLE 1 #2-3', neighborhood: 'CENTRO', phone }, coordinator: { person: { firstName: 'C', lastName: 'X' } } });
      vi.mocked(notesRepository.find).mockResolvedValue([
        { id: 1, leaderCedula: 'a', addressCorrect: true, phoneCorrect: false, phoneUnknown: true, phoneCorrectionApplied: false, phoneAtVisit: '3001234567', notes: 'no es de él', leader: leader('3001234567'), reviewedByPerson: null },
        { id: 2, leaderCedula: 'b', addressCorrect: true, phoneCorrect: false, phoneUnknown: true, phoneCorrectionApplied: false, phoneAtVisit: '3001234567', notes: 'x', leader: leader('3119998877'), reviewedByPerson: null },
      ] as any);
      const pending = await service.getPendingCorrections();
      expect(pending.map((p) => p.noteId)).toEqual([1]); // el 2 ya cambió de número en su ficha
      expect(pending[0]).toMatchObject({ phoneUnknown: { phone: '3001234567', address: 'CALLE 1 #2-3', neighborhood: 'CENTRO' }, phoneCorrection: null, addressUnknown: null });

      const unknown = { id: 1, phoneUnknown: true, phoneCorrectionApplied: false, addressCorrectionApplied: false };
      vi.mocked(notesRepository.findOneBy).mockResolvedValueOnce(unknown as any);
      vi.mocked(notesRepository.save).mockImplementation(async (x: any) => x);
      expect(await service.resolveUnknown(1, 'phone')).toEqual({ resolved: true });
      expect(unknown).toMatchObject({ phoneCorrectionApplied: true, addressCorrectionApplied: false });
      vi.mocked(notesRepository.findOneBy).mockResolvedValueOnce({ id: 1, phoneUnknown: false, addressUnknown: true } as any);
      await expect(service.resolveUnknown(1, 'phone')).rejects.toThrow('no existe');
    });
  });

  it('la lista de pedagogos no lleva la contraseña cifrada ni la versión de sesión', async () => {
    const { service, usersRepository } = buildService();
    vi.mocked(usersRepository.find).mockResolvedValue([
      { id: 1, personCedula: 'PED-1', username: 'ana.pedagogo', role: 'pedagogo', passwordHash: '$2b$10$secreto', sessionVersion: 3, person: { firstName: 'Ana' } },
    ] as any);
    const [p] = await service.getPedagogos();
    expect(p).toMatchObject({ personCedula: 'PED-1', username: 'ana.pedagogo', person: { firstName: 'Ana' } });
    expect(p).not.toHaveProperty('passwordHash');
    expect(p).not.toHaveProperty('sessionVersion');
  });
});

// «Los Pedagogos ven el historial de visitas» (Configuración): apagado si nadie lo ha tocado
describe('PedagogyService — el historial de visitas para el pedagogo', () => {
  function withSetting(value: boolean | null) {
    const settings = mockRepository<any>();
    vi.mocked(settings.findOneBy).mockResolvedValue(value === null ? null : ({ id: 1, pedagogosSeeHistory: value } as any));
    const notes = mockRepository<PedagogyNote>();
    const service = new PedagogyService(
      mockRepository<Leader>(),
      notes,
      mockRepository<PedagogyAssignment>(),
      mockRepository<User>(),
      mockRepository<Person>(),
      mockRepository<PedagogyLeaderAssignment>(),
      undefined,
      settings,
    );
    return { service, notes };
  }

  it('sin tocar o apagado: no le da las notas; prendido, sí', async () => {
    await expect(withSetting(null).service.assertHistoryOpen()).rejects.toThrow('El admin no tiene abierto el historial de visitas');
    await expect(withSetting(false).service.assertHistoryOpen()).rejects.toThrow();
    await expect(withSetting(true).service.assertHistoryOpen()).resolves.toBeUndefined();
  });

  it('sus visitas: solo las suyas, cuántas y la última, sin lo anotado', async () => {
    const { service, notes } = withSetting(false);
    const lastAt = new Date('2026-11-03T15:00:00Z');
    vi.mocked(notes.manager.query).mockResolvedValue([{ count: 2, lastAt }]);
    expect(await service.myVisits('PED1', 'L1')).toEqual({ count: 2, lastAt, historyOpen: false });
    const [sql, params] = vi.mocked(notes.manager.query).mock.calls[0];
    expect(sql).toContain('"reviewedByCedula" = $2');
    expect(params).toEqual(['L1', 'PED1']);
  });
});

// Tanda A2, hallazgo n.º 163: la observación de una visita con tope, y el estado solo entre los que existen
describe('visita del Pedagogo de líderes: tope de la observación y estados válidos', () => {
  const base = { leaderCedula: 'lider-1', status: 'ok' as const, hasPublicity: true, addressCorrect: true, phoneCorrect: true, notes: 'Bien' };
  function withNote() {
    const ctx = buildService();
    vi.spyOn(ctx.service, 'assertPedagogoCanAccessLeader').mockResolvedValue(undefined);
    vi.mocked(ctx.notesRepository.create).mockImplementation((x: any) => x);
    vi.mocked(ctx.notesRepository.save).mockImplementation(async (x: any) => ({ id: 9, ...x }));
    vi.mocked(ctx.leadersRepository.update).mockResolvedValue({} as any);
    return ctx;
  }
  it('una observación de más de 2.000 letras no se guarda', async () => {
    const { service, notesRepository } = withNote();
    await expect(service.createNote('ped-1', { ...base, notes: 'x'.repeat(2001) } as any)).rejects.toThrow('hasta 2.000 letras');
    expect(notesRepository.save).not.toHaveBeenCalled();
  });
  it('un estado que no existe no se guarda', async () => {
    const { service, notesRepository } = withNote();
    await expect(service.createNote('ped-1', { ...base, status: 'x'.repeat(100) } as any)).rejects.toThrow('Estado de la visita inválido');
    expect(notesRepository.save).not.toHaveBeenCalled();
  });
  it('lo normal se guarda', async () => {
    const { service } = withNote();
    await expect(service.createNote('ped-1', { ...base, notes: 'x'.repeat(2000) } as any)).resolves.toMatchObject({ id: 9, status: 'ok' });
  });
});
