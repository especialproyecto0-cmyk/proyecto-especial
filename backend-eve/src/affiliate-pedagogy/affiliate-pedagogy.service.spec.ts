import { describe, it, expect, vi } from 'vitest';
import { In } from 'typeorm';
import { AffiliatePedagogyService } from './affiliate-pedagogy.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { AffiliatePedagogyRound } from './affiliate-pedagogy-round.entity.js';
import { AffiliatePedagogyAssignment } from './affiliate-pedagogy-assignment.entity.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Rondas superadas: cuando un líder ya está en una ronda más nueva, la vieja
// queda cerrada para él. Caso real del checklist: Yelis estaba en la Ronda 1
// con Pedro, el Admin la pasó a la Ronda 2 y después la asignó a Gaby en la
// Ronda 1 — Gaby no la veía y nada explicaba por qué.
function buildService() {
  const roundsRepository = mockRepository<AffiliatePedagogyRound>();
  const assignmentsRepository = mockRepository<AffiliatePedagogyAssignment>();
  const service = new AffiliatePedagogyService(
    roundsRepository,
    assignmentsRepository,
    mockRepository(),
    mockRepository(),
    mockRepository(),
    mockRepository(),
    mockRepository(),
    mockRepository(),
  );
  return { service, roundsRepository, assignmentsRepository };
}

const R1 = {
  id: 1,
  name: 'Ronda 1',
  createdAt: new Date('2026-10-01'),
} as AffiliatePedagogyRound;
const R2 = {
  id: 2,
  name: 'Ronda 2',
  createdAt: new Date('2026-10-05'),
} as AffiliatePedagogyRound;
const assignment = (
  roundId: number,
  pedagogoCedula: string,
  leaderCedula: string,
) =>
  ({
    id: roundId * 100 + Number(leaderCedula.length),
    roundId,
    pedagogoCedula,
    leaderCedula,
  }) as AffiliatePedagogyAssignment;

// find() con { where: { leaderCedula: In([...]) } } → todas las asignaciones de esos líderes
function withAssignments(
  repo: ReturnType<typeof buildService>['assignmentsRepository'],
  all: AffiliatePedagogyAssignment[],
) {
  vi.mocked(repo.find).mockImplementation(async (opts: any) => {
    const where = opts?.where ?? {};
    return all.filter((a) => {
      if (where.roundId != null && a.roundId !== where.roundId) return false;
      if (where.pedagogoCedula && a.pedagogoCedula !== where.pedagogoCedula)
        return false;
      if (
        where.leaderCedula &&
        !where.leaderCedula.value.includes(a.leaderCedula)
      )
        return false;
      return true;
    });
  });
}

describe('AffiliatePedagogyService — rondas superadas', () => {
  const yelisEnDosRondas = [
    assignment(1, 'gaby', 'yelis'),
    assignment(2, 'pedro', 'yelis'),
    assignment(1, 'gaby', 'otra'),
  ];

  it('getMyRounds cuenta los líderes abiertos y los que ya pasaron a una ronda más nueva', async () => {
    const { service, roundsRepository, assignmentsRepository } = buildService();
    withAssignments(assignmentsRepository, yelisEnDosRondas);
    vi.mocked(roundsRepository.findBy).mockImplementation(async (where: any) =>
      [R2, R1].filter((r) => where.id.value.includes(r.id)),
    );

    const gaby = await service.getMyRounds('gaby');
    expect(gaby.map((r) => [r.name, r.openLeaders, r.closedLeaders])).toEqual([
      ['Ronda 1', 1, 1],
    ]);
    expect(roundsRepository.findBy).toHaveBeenCalledWith({ id: In([1]) });

    const pedro = await service.getMyRounds('pedro');
    expect(pedro.map((r) => [r.name, r.openLeaders, r.closedLeaders])).toEqual([
      ['Ronda 2', 1, 0],
    ]);
  });

  it('getMyRounds sin asignaciones no consulta rondas', async () => {
    const { service, roundsRepository, assignmentsRepository } = buildService();
    withAssignments(assignmentsRepository, []);
    expect(await service.getMyRounds('gaby')).toEqual([]);
    expect(roundsRepository.findBy).not.toHaveBeenCalled();
  });

  it('getMyLeaders no muestra en la ronda vieja al líder que ya pasó a una más nueva', async () => {
    const { service, assignmentsRepository } = buildService();
    withAssignments(assignmentsRepository, yelisEnDosRondas);
    const leadersRepository = (service as any).leadersRepository;
    vi.mocked(leadersRepository.find).mockResolvedValue([]);
    await service.getMyLeaders('gaby', 1);
    expect(leadersRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { personCedula: In(['otra']) } }),
    );
  });

  it('getAssignments marca con closedBy las asignaciones de una ronda superada', async () => {
    const { service, roundsRepository, assignmentsRepository } = buildService();
    withAssignments(assignmentsRepository, yelisEnDosRondas);
    vi.mocked(roundsRepository.findBy).mockResolvedValue([R2]);

    const rows = await service.getAssignments(1);
    expect(rows.map((a) => [a.leaderCedula, a.closedBy])).toEqual([
      ['yelis', { roundId: 2, roundName: 'Ronda 2' }],
      ['otra', null],
    ]);
    // En la ronda más nueva no hay nada cerrado
    const newest = await service.getAssignments(2);
    expect(newest.map((a) => a.closedBy)).toEqual([null]);
  });

  it('assign rechaza, con explicación, asignar en una ronda vieja a un líder que ya está en una más nueva', async () => {
    const { service, roundsRepository, assignmentsRepository } = buildService();
    withAssignments(assignmentsRepository, [assignment(2, 'pedro', 'yelis')]);
    vi.mocked(assignmentsRepository.existsBy).mockResolvedValue(false);
    vi.mocked(roundsRepository.findBy).mockResolvedValue([R2]);

    await expect(service.assign(1, 'gaby', 'yelis')).rejects.toThrow(
      /ya está en «Ronda 2».*quítalo primero de «Ronda 2»/,
    );
    expect(assignmentsRepository.save).not.toHaveBeenCalled();
  });

  it('assign en la ronda más nueva (o en una sin conflicto) sí guarda', async () => {
    const { service, assignmentsRepository } = buildService();
    withAssignments(assignmentsRepository, [assignment(1, 'pedro', 'yelis')]);
    vi.mocked(assignmentsRepository.existsBy).mockResolvedValue(false);
    vi.mocked(assignmentsRepository.create).mockImplementation((x: any) => x);
    vi.mocked(assignmentsRepository.save).mockImplementation(
      async (x: any) => x,
    );

    await service.assign(2, 'gaby', 'yelis');
    expect(assignmentsRepository.save).toHaveBeenCalledWith({
      roundId: 2,
      pedagogoCedula: 'gaby',
      leaderCedula: 'yelis',
    });
  });

  it('bulkAssign se salta a los ya asignados y a los que están en una ronda más nueva', async () => {
    const { service, roundsRepository, assignmentsRepository } = buildService();
    withAssignments(assignmentsRepository, [
      assignment(1, 'pedro', 'ya'),
      assignment(2, 'pedro', 'yelis'),
    ]);
    vi.mocked(roundsRepository.findBy).mockResolvedValue([R2]);
    vi.mocked(assignmentsRepository.create).mockImplementation((x: any) => x);

    const result = await service.bulkAssign(1, 'gaby', [
      'ya',
      'yelis',
      'nueva',
    ]);
    expect(result).toEqual({ assigned: 1, skipped: 2, closed: 1 });
    expect(assignmentsRepository.save).toHaveBeenCalledWith([
      { roundId: 1, pedagogoCedula: 'gaby', leaderCedula: 'nueva' },
    ]);
  });
});

// Caso real: Gaby subió fotos en la Ronda 2 y el Admin le pasó esos líderes
// a Pedro en la misma ronda. Jorge prefiere el control: Pedro ve las fotos
// ("subida por Gaby") pero no las quita ni las reemplaza — solo el Admin.
describe('AffiliatePedagogyService — quitar fotos', () => {
  // Las fotos se guardan con la campaña en la llave (c1/pedagogia-afiliados/ronda-2/afi.jpg)
  const inCampaign1 = <T>(fn: () => Promise<T>) =>
    tenantStorage.run({ campaignId: 1, dataSource: {} as any }, fn);
  const KEY = 'c1/pedagogia-afiliados/ronda-2/afi.jpg';

  function withPhoto() {
    const built = buildService();
    const photosRepository = (built.service as any).photosRepository;
    const affiliatesRepository = (built.service as any).affiliatesRepository;
    const photo = {
      id: 7,
      roundId: 2,
      affiliateCedula: 'afi',
      leaderCedula: 'yelis',
      pedagogoCedula: 'gaby',
      pedagogo: { firstName: 'GABY', lastName: 'PRUEBA' },
    };
    vi.mocked(photosRepository.findOneBy).mockResolvedValue(photo);
    vi.mocked(photosRepository.findOne).mockResolvedValue(photo);
    vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({
      personCedula: 'afi',
      leaderCedula: 'yelis',
      pedagogyFlagReason: null,
    });
    return { ...built, photosRepository };
  }

  it('el Pedagogo que tiene hoy al líder no puede quitar ni reemplazar la foto que subió otro', async () => {
    const { service, assignmentsRepository, photosRepository } = withPhoto();
    withAssignments(assignmentsRepository, [assignment(2, 'pedro', 'yelis')]);
    vi.mocked(assignmentsRepository.existsBy).mockResolvedValue(true);

    const locked =
      'Esta foto la subió GABY PRUEBA — solo el Admin puede quitarla o cambiarla';
    await expect(service.removePhoto('afi', 2, 'pedro')).rejects.toThrow(
      locked,
    );
    await expect(
      inCampaign1(() => service.savePhoto('afi', 2, KEY, 'pedro')),
    ).rejects.toThrow(locked);
    await expect(service.getUploadSignature('afi', 2, 'pedro')).rejects.toThrow(
      locked,
    );
    expect(photosRepository.delete).not.toHaveBeenCalled();
    expect(photosRepository.update).not.toHaveBeenCalled();
  });

  it('quien la subió sí la puede quitar (se equivocó de persona)', async () => {
    const { service, assignmentsRepository, photosRepository } = withPhoto();
    withAssignments(assignmentsRepository, [assignment(2, 'gaby', 'yelis')]);
    vi.mocked(assignmentsRepository.existsBy).mockResolvedValue(true);

    await expect(service.removePhoto('afi', 2, 'gaby')).resolves.toEqual({
      removed: true,
    });
    expect(assignmentsRepository.existsBy).toHaveBeenCalledWith({
      pedagogoCedula: 'gaby',
      roundId: 2,
      leaderCedula: 'yelis',
    });
    expect(photosRepository.delete).toHaveBeenCalledWith(7);
  });

  it('un Pedagogo que no tiene a ese líder en la ronda no puede quitarla', async () => {
    const { service, assignmentsRepository, photosRepository } = withPhoto();
    vi.mocked(assignmentsRepository.existsBy).mockResolvedValue(false);

    await expect(service.removePhoto('afi', 2, 'gaby')).rejects.toThrow(
      'Ese líder no está asignado a ti en esta ronda',
    );
    expect(photosRepository.delete).not.toHaveBeenCalled();
  });

  it('al reemplazar su propia foto queda con fecha nueva (la URL cambia y no sale la vieja)', async () => {
    const { service, assignmentsRepository, photosRepository } = withPhoto();
    withAssignments(assignmentsRepository, [assignment(2, 'gaby', 'yelis')]);
    vi.mocked(assignmentsRepository.existsBy).mockResolvedValue(true);

    await inCampaign1(() => service.savePhoto('afi', 2, KEY, 'gaby'));
    expect(photosRepository.update).toHaveBeenCalledWith(7, {
      photoPath: KEY,
      pedagogoCedula: 'gaby',
      leaderCedula: 'yelis',
      uploadedAt: expect.any(Date),
    });
  });

  it('solo acepta la llave de ese afiliado en esa ronda y campaña', async () => {
    const { service, assignmentsRepository, photosRepository } = withPhoto();
    withAssignments(assignmentsRepository, [assignment(2, 'gaby', 'yelis')]);
    vi.mocked(assignmentsRepository.existsBy).mockResolvedValue(true);

    for (const bad of [
      'c1/pedagogia-afiliados/ronda-2/otro.jpg',
      'c2/pedagogia-afiliados/ronda-2/afi.jpg',
      'c1/pedagogia-afiliados/ronda-1/afi.jpg',
      'https://otro.sitio/afi.jpg',
      '',
    ]) {
      await expect(
        inCampaign1(() => service.savePhoto('afi', 2, bad, 'gaby')),
      ).rejects.toThrow('Foto inválida');
    }
    expect(photosRepository.update).not.toHaveBeenCalled();
  });

  it('removeRoundPhotos: toda la ronda, o los líderes de unos coordinadores y unos líderes', async () => {
    const { service, roundsRepository } = buildService();
    const photosRepository = (service as any).photosRepository;
    const leadersRepository = (service as any).leadersRepository;
    vi.mocked(roundsRepository.findOneBy).mockResolvedValue(R2);
    vi.mocked(photosRepository.delete).mockResolvedValue({ affected: 5 });

    expect(await service.removeRoundPhotos(2, { all: true })).toEqual({
      removed: 5,
    });
    expect(photosRepository.delete).toHaveBeenLastCalledWith({ roundId: 2 });

    vi.mocked(leadersRepository.find).mockResolvedValue([
      { personCedula: 'coord1' },
      { personCedula: 'l1' },
    ]);
    await service.removeRoundPhotos(2, {
      coordinatorCedulas: ['coord1'],
      leaderCedulas: ['l9', ' l1 '],
    });
    expect(leadersRepository.find).toHaveBeenCalledWith({
      where: { coordinatorCedula: In(['coord1']) },
    });
    expect(photosRepository.delete).toHaveBeenLastCalledWith({
      roundId: 2,
      leaderCedula: In(['l9', 'l1', 'coord1']),
    });
  });

  it('removeRoundPhotos: afiliados puntuales, solos o junto con líderes', async () => {
    const { service, roundsRepository } = buildService();
    const photosRepository = (service as any).photosRepository;
    vi.mocked(roundsRepository.findOneBy).mockResolvedValue(R2);
    vi.mocked(photosRepository.delete)
      .mockResolvedValueOnce({ affected: 2 })
      .mockResolvedValueOnce({ affected: 3 })
      .mockResolvedValueOnce({ affected: 1 });

    expect(
      await service.removeRoundPhotos(2, { affiliateCedulas: ['a1', 'a2'] }),
    ).toEqual({ removed: 2 });
    expect(photosRepository.delete).toHaveBeenLastCalledWith({
      roundId: 2,
      affiliateCedula: In(['a1', 'a2']),
    });

    expect(
      await service.removeRoundPhotos(2, {
        leaderCedulas: ['l1'],
        affiliateCedulas: ['a9'],
      }),
    ).toEqual({ removed: 4 });
    expect(photosRepository.delete).toHaveBeenCalledWith({
      roundId: 2,
      leaderCedula: In(['l1']),
    });
    expect(photosRepository.delete).toHaveBeenLastCalledWith({
      roundId: 2,
      affiliateCedula: In(['a9']),
    });
  });

  it('removeRoundPhotos sin elegir a nadie no borra nada', async () => {
    const { service, roundsRepository } = buildService();
    const photosRepository = (service as any).photosRepository;
    vi.mocked(roundsRepository.findOneBy).mockResolvedValue(R2);
    await expect(
      service.removeRoundPhotos(2, { leaderCedulas: [' '] }),
    ).rejects.toThrow('Elige a quién quitarle las fotos');
    await expect(
      service.removeRoundPhotos(2, { all: false }),
    ).rejects.toThrow();
    expect(photosRepository.delete).not.toHaveBeenCalled();
  });
});

// Sugerido por barrio: el barrio principal de cada líder, cuántos de sus
// afiliados viven ahí, y en la ronda elegida quién lo trabaja o si ya pasó
// a una ronda más nueva (ahí no se le puede asignar).
describe('AffiliatePedagogyService — sugerido por barrio', () => {
  it('trae el barrio, la proporción y el estado de cada líder en la ronda', async () => {
    const { service, assignmentsRepository } = buildService();
    const affiliatesRepository = (service as any).affiliatesRepository;
    const leadersRepository = (service as any).leadersRepository;
    vi.mocked(affiliatesRepository.manager.query).mockResolvedValue([
      { leaderCedula: 'ana', neighborhood: 'LAS DELICIAS', matching: '30', total: '40' },
      { leaderCedula: 'beto', neighborhood: 'Las Delicias 2', matching: '12', total: '50' },
      { leaderCedula: 'caro', neighborhood: 'LAS DELICIAS', matching: '5', total: '9' },
    ]);
    vi.mocked(leadersRepository.find).mockResolvedValue([
      { personCedula: 'ana', coordinatorCedula: 'c1', person: { firstName: 'ANA', lastName: 'UNO' }, coordinator: { person: { firstName: 'COORD', lastName: 'UNO' } } },
      { personCedula: 'beto', coordinatorCedula: 'c1', person: { firstName: 'BETO', lastName: 'DOS' }, coordinator: { person: { firstName: 'COORD', lastName: 'UNO' } } },
      { personCedula: 'caro', coordinatorCedula: 'c2', person: { firstName: 'CARO', lastName: 'TRES' }, coordinator: null },
    ]);
    vi.mocked(assignmentsRepository.find).mockResolvedValue([
      { roundId: 2, leaderCedula: 'beto', pedagogoCedula: 'p1', pedagogo: { firstName: 'PEDRO', lastName: 'P' } },
    ] as never);
    vi.spyOn(service as any, 'getNewerRounds').mockResolvedValue(new Map([['caro', { roundId: 3, roundName: 'Ronda 3' }]]));

    const res = await service.suggestLeadersByNeighborhood('  delicias ', 2);
    expect(res.more).toBe(false);
    expect(res.leaders.map((l) => [l.leaderName, l.neighborhood, l.matching, l.total, l.pedagogo?.name ?? null, l.closedBy?.roundName ?? null])).toEqual([
      ['ANA UNO', 'LAS DELICIAS', 30, 40, null, null],
      ['BETO DOS', 'Las Delicias 2', 12, 50, 'PEDRO P', null],
      ['CARO TRES', 'LAS DELICIAS', 5, 9, null, 'Ronda 3'],
    ]);
    expect(res.leaders[2].coordinatorName).toBe('—');
    // el texto buscado va escapado como parámetro (nada de SQL armado con él)
    expect(vi.mocked(affiliatesRepository.manager.query).mock.calls[0][1]).toEqual(['%delicias%']);
    expect(assignmentsRepository.find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ roundId: 2 }) }));
  });

  it('sin búsqueda no consulta nada; sin ronda no dice quién los ve', async () => {
    const { service, assignmentsRepository } = buildService();
    const affiliatesRepository = (service as any).affiliatesRepository;
    expect(await service.suggestLeadersByNeighborhood('   ', 2)).toEqual({ leaders: [], more: false });
    expect(affiliatesRepository.manager.query).not.toHaveBeenCalled();

    vi.mocked(affiliatesRepository.manager.query).mockResolvedValue([{ leaderCedula: 'ana', neighborhood: 'X', matching: '1', total: '1' }]);
    vi.mocked((service as any).leadersRepository.find).mockResolvedValue([]);
    const res = await service.suggestLeadersByNeighborhood('x');
    expect(assignmentsRepository.find).not.toHaveBeenCalled();
    expect(res.leaders[0]).toMatchObject({ leaderName: 'ana', pedagogo: null, closedBy: null });
  });
});

describe('quitar asignaciones en bloque', () => {
  it('borra solo los ids marcados, sin repetir', async () => {
    const { service, assignmentsRepository } = buildService();
    vi.mocked(assignmentsRepository.delete).mockResolvedValue({ affected: 3 } as any);
    expect(await service.unassignMany([4, 5, 6, 5, 'x'])).toEqual({ removed: 3 });
    expect(assignmentsRepository.delete).toHaveBeenCalledWith({ id: expect.objectContaining({ _value: [4, 5, 6] }) });
  });

  it('sin ids es un error y no borra nada', async () => {
    const { service, assignmentsRepository } = buildService();
    await expect(service.unassignMany([])).rejects.toThrow('No hay asignaciones para quitar');
    expect(assignmentsRepository.delete).not.toHaveBeenCalled();
  });
});

describe('AffiliatePedagogyService — afiliados de un líder', () => {
  it('trae la dirección, el barrio y el celular de cada uno para ir a buscarlo (null si no lo tiene)', async () => {
    const { service } = buildService();
    const affiliatesRepository = (service as any).affiliatesRepository;
    const photosRepository = (service as any).photosRepository;
    vi.mocked(affiliatesRepository.find).mockResolvedValue([
      {
        personCedula: '30',
        person: { firstName: 'ANA', lastName: 'PEREZ', phone: '3001112233', address: 'CALLE 15 #5-5', neighborhood: 'EL PRADO' },
        pedagogyFlagReason: null,
        pedagogyFlagComment: null,
      },
      { personCedula: '31', person: { firstName: 'LUIS', lastName: 'ROJAS', phone: '', address: null }, pedagogyFlagReason: null },
    ]);
    vi.mocked(photosRepository.find).mockResolvedValue([]);
    const rows = await service.getAffiliatesForLeader('20', 1, 'peda');
    expect(rows.map((r) => r.person)).toEqual([
      { firstName: 'ANA', lastName: 'PEREZ', phone: '3001112233', address: 'CALLE 15 #5-5', neighborhood: 'EL PRADO' },
      { firstName: 'LUIS', lastName: 'ROJAS', phone: null, address: null, neighborhood: null },
    ]);
  });
});

// n.º 63: la explicación de «Marcar para eliminar» no tenía tope, y al arrancar se traían a la memoria todas las
// marcas con su nota completa (con muchas notas largas, varios GB)
describe('AffiliatePedagogyService — la nota de «Marcar para eliminar»', () => {
  function build() {
    const flagsRepository = mockRepository();
    const affiliatesRepository = mockRepository();
    const tenancy = { forEachCampaign: vi.fn(async (fn: (c: { id: number }) => Promise<void>) => fn({ id: 1 })) };
    const service = new AffiliatePedagogyService(
      mockRepository(),
      mockRepository(),
      mockRepository(),
      flagsRepository as never,
      affiliatesRepository as never,
      mockRepository(),
      mockRepository(),
      mockRepository(),
      tenancy as never,
    );
    return { service, flagsRepository, affiliatesRepository };
  }

  // n.º 182: recibía la ficha entera de sus líderes y coordinadores y los usuarios de quienes los digitaron
  it('sus líderes: solo nombre, celular y dirección; del coordinador, nombre y celular', async () => {
    const { service } = build();
    const assignments = (service as unknown as { assignmentsRepository: { find: ReturnType<typeof vi.fn> } }).assignmentsRepository;
    assignments.find.mockResolvedValue([{ leaderCedula: 'lider-1', roundId: 1 }]);
    const leaders = (service as unknown as { leadersRepository: { find: ReturnType<typeof vi.fn> } }).leadersRepository;
    const person = { cedula: 'x', firstName: 'ANA', lastName: 'RUIZ', phone: '300', phone2: '301', email: 'a@b.co', birthDate: '1980-01-02', sex: 'F', address: 'CALLE 1', lat: 4.6, lng: -74.1 };
    leaders.find.mockResolvedValue([
      { personCedula: 'lider-1', coordinatorCedula: 'c-1', enteredBy: 'dig.ana', person, coordinator: { personCedula: 'c-1', enteredBy: 'dig.luis', person } },
    ]);
    const [leader] = await service.getMyLeaders('ped-1', 1);
    const text = JSON.stringify(leader);
    for (const extra of ['a@b.co', '1980-01-02', '"301"', 'dig.ana', 'dig.luis', '"sex"', '"lat"']) expect(text).not.toContain(extra);
    expect(leader.person).toMatchObject({ firstName: 'ANA', phone: '300', address: 'CALLE 1' });
    expect(leader.coordinator?.person).toEqual({ cedula: 'x', firstName: 'ANA', lastName: 'RUIZ', phone: '300' });
  });

  // n.º 75: un Pedagogo podía reemplazar la marca que otro puso y después quitarla
  it('la marca de otro Pedagogo no se reemplaza; la propia sí', async () => {
    const { service, affiliatesRepository, flagsRepository } = build();
    vi.spyOn(service, 'assertPedagogoCanAccessLeaderInRound').mockResolvedValue(undefined);
    const photos = (service as unknown as { photosRepository: { existsBy: ReturnType<typeof vi.fn> } }).photosRepository;
    photos.existsBy.mockResolvedValue(false);
    vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '111', leaderCedula: '50', pedagogyFlaggedByCedula: '800' } as never);
    await expect(service.flagAffiliate('111', 1, '900', 'otro', null)).rejects.toThrow('Otro pedagogo ya lo marcó');
    expect(affiliatesRepository.update).not.toHaveBeenCalled();
    expect(flagsRepository.upsert).not.toHaveBeenCalled();

    // Si otro lo marca mientras tanto (entre leer y guardar), el guardado no lo pisa
    vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '111', leaderCedula: '50', pedagogyFlaggedByCedula: null } as never);
    vi.mocked(affiliatesRepository.update).mockResolvedValue({ affected: 0 } as never);
    await expect(service.flagAffiliate('111', 1, '900', 'otro', null)).rejects.toThrow('Otro pedagogo ya lo marcó');
    expect(flagsRepository.upsert).not.toHaveBeenCalled();
    const [where] = vi.mocked(affiliatesRepository.update).mock.calls[0];
    expect(JSON.stringify(where)).toContain('"pedagogyFlaggedByCedula":"900"');

    vi.mocked(affiliatesRepository.update).mockResolvedValue({ affected: 1 } as never);
    await expect(service.flagAffiliate('111', 1, '900', 'otro', null)).resolves.toEqual({ flagged: true });
    expect(flagsRepository.upsert).toHaveBeenCalledTimes(1);
  });

  it('desmarcar: solo quien marcó, también si la marca cambió de dueño mientras tanto', async () => {
    const { service, affiliatesRepository, flagsRepository } = build();
    vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue({ personCedula: '111', pedagogyFlaggedByCedula: '900' } as never);
    vi.mocked(affiliatesRepository.update).mockResolvedValue({ affected: 0 } as never);
    await expect(service.unflagAffiliate('111', '900')).rejects.toThrow('Solo el Pedagogo que lo marcó');
    expect(flagsRepository.delete).not.toHaveBeenCalled();
    vi.mocked(affiliatesRepository.update).mockResolvedValue({ affected: 1 } as never);
    await expect(service.unflagAffiliate('111', '900')).resolves.toEqual({ unflagged: true });
    expect(flagsRepository.delete).toHaveBeenCalledWith({ affiliateCedula: '111', flaggedByCedula: '900' });
  });

  it('con más de 500 letras no se guarda, y lo dice', async () => {
    const { service, affiliatesRepository } = build();
    await expect(service.flagAffiliate('111', 1, '900', 'otro', 'x'.repeat(501))).rejects.toThrow(
      'La explicación puede tener hasta 500 letras (tiene 501).',
    );
    expect(affiliatesRepository.findOneBy).not.toHaveBeenCalled();
  });

  it('con 500 (o con espacios de más alrededor) sigue; si no es texto, va sin nota en vez de romperse', async () => {
    const { service, affiliatesRepository } = build();
    vi.mocked(affiliatesRepository.findOneBy).mockResolvedValue(null);
    await expect(service.flagAffiliate('111', 1, '900', 'otro', `  ${'x'.repeat(500)}  `)).rejects.toThrow('Afiliado no encontrado');
    await expect(service.flagAffiliate('111', 1, '900', 'otro', { mucho: 'texto' } as never)).rejects.toThrow('Afiliado no encontrado');
    expect(affiliatesRepository.findOneBy).toHaveBeenCalledTimes(2);
  });

  it('al arrancar, el espejo de las marcas se arma dentro de la base: no trae afiliados ni notas al servidor', async () => {
    const { service, flagsRepository, affiliatesRepository } = build();
    await service.onModuleInit();
    expect(affiliatesRepository.find).not.toHaveBeenCalled();
    expect(flagsRepository.upsert).not.toHaveBeenCalled();
    const sql = vi.mocked(flagsRepository.manager.query).mock.calls[0][0] as string;
    expect(sql).toMatch(/INSERT INTO affiliate_pedagogy_flags[\s\S]*SELECT[\s\S]*FROM affiliates a/);
    expect(sql).toContain('IS DISTINCT FROM');
    // Hallazgo n.º 166: solo las marcas cuya persona sigue en la campaña (la llave foránea del espejo lo exige)
    expect(sql).toContain('EXISTS (SELECT 1 FROM persons p WHERE p.cedula = a."pedagogyFlaggedByCedula")');
  });

  // Hallazgo n.º 166: una campaña con una marca rota no deja al servidor sin arrancar para todas
  it('si el espejo falla en una campaña, el arranque sigue con las demás', async () => {
    const { service, flagsRepository } = build();
    vi.mocked(flagsRepository.manager.query).mockRejectedValueOnce(new Error('viola la llave foránea')).mockResolvedValue([]);
    await expect(service.onModuleInit()).resolves.toBeUndefined();
  });
});
