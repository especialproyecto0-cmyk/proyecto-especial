import { describe, it, expect, vi } from 'vitest';
import { In } from 'typeorm';
import { AffiliatePedagogyService } from './affiliate-pedagogy.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { AffiliatePedagogyRound } from './affiliate-pedagogy-round.entity.js';
import { AffiliatePedagogyAssignment } from './affiliate-pedagogy-assignment.entity.js';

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
