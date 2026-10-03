import { describe, it, expect, vi } from 'vitest';
import { PersonDetailService, countAffiliates } from './person-detail.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { CallLog } from '../calls/call-log.entity.js';

const person = (cedula: string, firstName: string, lastName = 'X') => ({ cedula, firstName, lastName }) as Person;

function buildService() {
  const peopleRepository = mockRepository<Person>();
  const coordinatorsRepository = mockRepository<Coordinator>();
  const leadersRepository = mockRepository<Leader>();
  const affiliatesRepository = mockRepository<Affiliate>();
  const callsRepository = mockRepository<CallLog>();

  // Por defecto: la persona existe y no tiene ningún rol.
  vi.mocked(peopleRepository.findOneBy).mockResolvedValue({ cedula: '100', firstName: 'ANA', lastName: 'RUIZ', phone: '300' } as Person);
  vi.mocked(coordinatorsRepository.findOne).mockResolvedValue(null);
  vi.mocked(leadersRepository.findOne).mockResolvedValue(null);
  vi.mocked(affiliatesRepository.findOne).mockResolvedValue(null);
  vi.mocked(callsRepository.count).mockResolvedValue(0);
  vi.mocked(callsRepository.findOne).mockResolvedValue(null);

  const service = new PersonDetailService(peopleRepository, coordinatorsRepository, leadersRepository, affiliatesRepository, callsRepository);
  return { service, peopleRepository, coordinatorsRepository, leadersRepository, affiliatesRepository, callsRepository };
}

describe('PersonDetailService', () => {
  it('una cédula que no existe responde 404 con mensaje claro', async () => {
    const { service, peopleRepository } = buildService();
    vi.mocked(peopleRepository.findOneBy).mockResolvedValue(null);
    await expect(service.getDetail('999')).rejects.toThrow('No hay nadie con la cédula "999"');
  });

  it('una persona sin ningún rol devuelve solo sus datos', async () => {
    const { service } = buildService();
    const detail = await service.getDetail('100');
    expect(detail.person).toMatchObject({ cedula: '100', firstName: 'ANA', phone: '300' });
    expect(detail.coordinator).toBeNull();
    expect(detail.leader).toBeNull();
    expect(detail.affiliate).toBeNull();
  });

  it('Coordinador: trae su grupo, sus líderes (por nombre) con sus conteos, y los totales', async () => {
    const { service, coordinatorsRepository, leadersRepository, affiliatesRepository } = buildService();
    vi.mocked(coordinatorsRepository.findOne).mockResolvedValue({
      personCedula: '100',
      group: { code: 'G1', name: 'Norte' },
    } as Coordinator);
    vi.mocked(leadersRepository.find).mockResolvedValue([
      { personCedula: 'L2', person: person('L2', 'ZOE'), pedagogyStatus: null },
      { personCedula: 'L1', person: person('L1', 'BETO'), pedagogyStatus: 'ok' },
    ] as Leader[]);
    vi.mocked(affiliatesRepository.find).mockResolvedValue([
      { personCedula: 'A1', leaderCedula: 'L1', crossStatus: 'found', photoStatus: 'approved' },
      { personCedula: 'A2', leaderCedula: 'L1', crossStatus: 'not_found', photoStatus: 'uploaded' },
      { personCedula: 'L2', leaderCedula: 'L2', crossStatus: 'not_crossed', photoStatus: 'pending' },
    ] as Affiliate[]);

    const { coordinator } = await service.getDetail('100');

    expect(coordinator!.group).toEqual({ code: 'G1', name: 'Norte' });
    expect(coordinator!.totals).toEqual({ leaders: 2, affiliates: 3, inCensus: 1, notFound: 1, notCrossed: 1, photoApproved: 1, photoPending: 1 });
    expect(coordinator!.leaders.map((l) => l.name)).toEqual(['BETO X', 'ZOE X']);
    expect(coordinator!.leaders[0].counts).toMatchObject({ affiliates: 2, inCensus: 1 });
    expect(coordinator!.leaders[1].counts).toMatchObject({ affiliates: 1, inCensus: 0 });
  });

  it('Coordinador sin líderes: no consulta afiliados y devuelve todo en cero', async () => {
    const { service, coordinatorsRepository, leadersRepository, affiliatesRepository } = buildService();
    vi.mocked(coordinatorsRepository.findOne).mockResolvedValue({ personCedula: '100', group: null } as unknown as Coordinator);
    vi.mocked(leadersRepository.find).mockResolvedValue([]);

    const { coordinator } = await service.getDetail('100');

    expect(affiliatesRepository.find).not.toHaveBeenCalled();
    expect(coordinator!.totals.affiliates).toBe(0);
    expect(coordinator!.group).toBeNull();
  });

  it('Líder: trae su coordinador y grupo, y sus afiliados con él mismo primero', async () => {
    const { service, leadersRepository, affiliatesRepository } = buildService();
    vi.mocked(leadersRepository.findOne).mockResolvedValue({
      personCedula: '100',
      coordinatorCedula: 'C1',
      coordinator: { person: person('C1', 'CARLOS'), group: { code: 'G1', name: 'Norte' } },
      pedagogyStatus: 'revisit',
    } as unknown as Leader);
    vi.mocked(affiliatesRepository.find).mockResolvedValue([
      { personCedula: 'A9', leaderCedula: '100', person: person('A9', 'ALBA'), crossStatus: 'found', photoStatus: 'approved', votingPlace: 'P1', votingTable: '3' },
      { personCedula: '100', leaderCedula: '100', person: person('100', 'ANA'), crossStatus: 'found', photoStatus: 'pending', votingPlace: 'P2', votingTable: '1' },
    ] as Affiliate[]);

    const { leader } = await service.getDetail('100');

    expect(leader!.coordinator).toEqual({ cedula: 'C1', name: 'CARLOS X' });
    expect(leader!.group).toEqual({ code: 'G1', name: 'Norte' });
    expect(leader!.pedagogyStatus).toBe('revisit');
    expect(leader!.affiliates.map((a) => [a.cedula, a.isSelf])).toEqual([
      ['100', true],
      ['A9', false],
    ]);
    expect(leader!.totals).toMatchObject({ affiliates: 2, inCensus: 2, photoApproved: 1 });
  });

  it('Afiliado: trae la cadena completa, su puesto de votación y su última llamada', async () => {
    const { service, affiliatesRepository, callsRepository } = buildService();
    vi.mocked(affiliatesRepository.findOne).mockResolvedValue({
      personCedula: '100',
      leaderCedula: 'L1',
      leader: {
        person: person('L1', 'LUIS'),
        coordinatorCedula: 'C1',
        coordinator: { person: person('C1', 'CARLOS'), group: { code: 'G1', name: 'Norte' } },
      },
      crossStatus: 'found',
      votingPlace: 'COLEGIO',
      votingTable: '7',
      votingMunicipality: 'BARRANQUILLA',
      photoStatus: 'approved',
      pedagogyFlagReason: null,
    } as unknown as Affiliate);
    vi.mocked(callsRepository.count).mockResolvedValue(3);
    vi.mocked(callsRepository.findOne).mockResolvedValue({
      result: 'confirmado',
      calledAt: new Date('2026-10-01T10:00:00Z'),
      caller: person('X1', 'MARTA', 'LOPEZ'),
    } as CallLog);

    const { affiliate } = await service.getDetail('100');

    expect(affiliate!.leader).toEqual({ cedula: 'L1', name: 'LUIS X' });
    expect(affiliate!.coordinator).toEqual({ cedula: 'C1', name: 'CARLOS X' });
    expect(affiliate!.group).toEqual({ code: 'G1', name: 'Norte' });
    expect(affiliate!.isSelf).toBe(false);
    expect(affiliate!).toMatchObject({ votingPlace: 'COLEGIO', votingTable: '7', votingMunicipality: 'BARRANQUILLA' });
    expect(affiliate!.calls).toEqual({ total: 3, last: { result: 'confirmado', calledAt: new Date('2026-10-01T10:00:00Z'), callerName: 'MARTA LOPEZ' } });
  });

  it('un Líder es también su propio afiliado: vienen las dos secciones y el afiliado se marca como "él mismo"', async () => {
    const { service, leadersRepository, affiliatesRepository } = buildService();
    vi.mocked(leadersRepository.findOne).mockResolvedValue({ personCedula: '100', coordinatorCedula: 'C1', coordinator: null } as unknown as Leader);
    vi.mocked(affiliatesRepository.find).mockResolvedValue([]);
    vi.mocked(affiliatesRepository.findOne).mockResolvedValue({
      personCedula: '100',
      leaderCedula: '100',
      leader: { person: person('100', 'ANA'), coordinatorCedula: 'C1', coordinator: null },
      crossStatus: 'not_crossed',
      photoStatus: 'pending',
    } as unknown as Affiliate);

    const detail = await service.getDetail('100');

    expect(detail.leader).not.toBeNull();
    expect(detail.affiliate!.isSelf).toBe(true);
    // Coordinador sin persona cargada: sale la cédula en vez de un nombre vacío.
    expect(detail.leader!.coordinator).toEqual({ cedula: 'C1', name: 'C1' });
  });
});

describe('countAffiliates', () => {
  it('cuenta censo y fotos por estado', () => {
    expect(
      countAffiliates([
        { crossStatus: 'found', photoStatus: 'approved' },
        { crossStatus: 'not_found', photoStatus: 'rejected' },
        { crossStatus: 'not_crossed', photoStatus: 'uploaded' },
      ]),
    ).toEqual({ affiliates: 3, inCensus: 1, notFound: 1, notCrossed: 1, photoApproved: 1, photoPending: 1 });
  });
});
