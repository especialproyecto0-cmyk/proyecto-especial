import { describe, it, expect, vi } from 'vitest';
import { CallAssignmentsService } from './call-assignments.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { CallAssignment } from './call-assignment.entity.js';
import { User } from '../users/user.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';

const person = (firstName: string) => ({ firstName, lastName: '' });

// Datos: llamadores Ana (LLA-A) y Beto (LLA-B); coordinadores C1, C2, C3;
// líderes L1 (de C1), L2 (de C2), L3 (de C3), L4 (de C3).
function buildService(existing: Partial<CallAssignment>[]) {
  const assignments = mockRepository<CallAssignment>();
  const users = mockRepository<User>();
  const leaders = mockRepository<Leader>();
  const coordinators = mockRepository<Coordinator>();
  const allLeaders = [
    { personCedula: 'L1', coordinatorCedula: 'C1', person: person('Lina') },
    { personCedula: 'L2', coordinatorCedula: 'C2', person: person('Luis') },
    { personCedula: 'L3', coordinatorCedula: 'C3', person: person('Lola') },
    { personCedula: 'L4', coordinatorCedula: 'C3', person: person('Leo') },
  ];
  const allCoordinators = ['C1', 'C2', 'C3'].map((c) => ({
    personCedula: c,
    person: person(`Coord ${c}`),
  }));
  const pick = (list: any[], where: any) =>
    list.filter((x) => where.personCedula.value.includes(x.personCedula));

  vi.mocked(assignments.find).mockResolvedValue(existing as CallAssignment[]);
  vi.mocked(assignments.create).mockImplementation((x: any) => x);
  vi.mocked(users.findOne).mockImplementation(async ({ where }: any) =>
    ['LLA-A', 'LLA-B'].includes(where.personCedula) ? ({} as User) : null,
  );
  vi.mocked(users.find).mockResolvedValue([
    { personCedula: 'LLA-A', username: 'ana', person: person('Ana') },
    { personCedula: 'LLA-B', username: 'beto', person: person('Beto') },
  ] as User[]);
  vi.mocked(leaders.find).mockImplementation(
    async ({ where }: any) => pick(allLeaders, where) as Leader[],
  );
  vi.mocked(coordinators.find).mockImplementation(
    async ({ where }: any) => pick(allCoordinators, where) as Coordinator[],
  );

  const service = new CallAssignmentsService(
    assignments,
    users,
    leaders,
    coordinators,
  );
  return { service, assignments };
}

describe('CallAssignmentsService.assign — cada coordinador o líder con UN solo llamador', () => {
  it('asigna varios coordinadores y líderes sueltos de una vez', async () => {
    const { service, assignments } = buildService([]);
    const result = await service.assign('LLA-A', ['C1', 'C2'], ['L3']);
    expect(result).toEqual({ assigned: 3, skipped: [] });
    expect(assignments.save).toHaveBeenCalledWith([
      { callerCedula: 'LLA-A', coordinatorCedula: 'C1', leaderCedula: null },
      { callerCedula: 'LLA-A', coordinatorCedula: 'C2', leaderCedula: null },
      { callerCedula: 'LLA-A', coordinatorCedula: null, leaderCedula: 'L3' },
    ]);
  });

  it('salta (y dice por qué) lo que ya está con otro llamador o ya lo tiene', async () => {
    const { service, assignments } = buildService([
      { callerCedula: 'LLA-B', coordinatorCedula: 'C1', leaderCedula: null },
      { callerCedula: 'LLA-A', coordinatorCedula: null, leaderCedula: 'L3' },
    ]);
    const result = await service.assign(
      'LLA-A',
      ['C1', 'C2'],
      ['L3', 'L1', 'NADIE'],
    );
    expect(result.assigned).toBe(1);
    expect(result.skipped.map((s) => [s.cedula, s.reason])).toEqual([
      ['C1', 'ya está con Beto'],
      ['L3', 'ya lo tiene'],
      ['L1', 'su coordinador está con Beto'],
      ['NADIE', 'no es líder'],
    ]);
    expect(assignments.save).toHaveBeenCalledWith([
      { callerCedula: 'LLA-A', coordinatorCedula: 'C2', leaderCedula: null },
    ]);
  });

  it('un coordinador con líderes repartidos con otro llamador no se puede dar completo', async () => {
    const { service, assignments } = buildService([
      { callerCedula: 'LLA-B', coordinatorCedula: null, leaderCedula: 'L4' },
    ]);
    const result = await service.assign('LLA-A', ['C3'], ['L3']);
    expect(result.skipped).toEqual([
      {
        cedula: 'C3',
        name: 'Coord C3',
        reason: 'tiene líderes repartidos con Beto',
      },
    ]);
    // Pero sí puede llevarse otro líder suelto de ese mismo coordinador (repartir uno grande)
    expect(assignments.save).toHaveBeenCalledWith([
      { callerCedula: 'LLA-A', coordinatorCedula: null, leaderCedula: 'L3' },
    ]);
  });

  it('en la misma tanda, un líder cuyo coordinador se acaba de dar completo se salta', async () => {
    const { service } = buildService([]);
    const result = await service.assign('LLA-A', ['C3'], ['L4']);
    expect(result.assigned).toBe(1);
    expect(result.skipped).toEqual([
      {
        cedula: 'L4',
        name: 'Leo',
        reason: 'ya tiene a su coordinador completo',
      },
    ]);
  });

  it('solo se le asigna a un Llamador, y algo tiene que venir', async () => {
    const { service, assignments } = buildService([]);
    await expect(service.assign('ADMIN-1', ['C1'], [])).rejects.toThrow(
      'Ese usuario no es Llamador',
    );
    await expect(service.assign('LLA-A', [], [])).rejects.toThrow(
      'Falta el llamador',
    );
    expect(assignments.save).not.toHaveBeenCalled();
  });
});

describe('CallAssignmentsService.unassignMany — quitar las marcadas de una vez', () => {
  it('borra las que vienen (sin repetir) y dice cuántas', async () => {
    const { service, assignments } = buildService([]);
    vi.mocked(assignments.delete).mockResolvedValue({ affected: 2, raw: [] });
    expect(await service.unassignMany([4, '7', 4])).toEqual({ removed: 2 });
    const where = vi.mocked(assignments.delete).mock.calls[0][0] as any;
    expect(where.id.value).toEqual([4, 7]);
  });

  it('sin nada marcado no borra nada', async () => {
    const { service, assignments } = buildService([]);
    await expect(service.unassignMany([])).rejects.toThrow(
      'No hay nada marcado',
    );
    await expect(service.unassignMany(['x', -1])).rejects.toThrow(
      'No hay nada marcado',
    );
    expect(assignments.delete).not.toHaveBeenCalled();
  });
});
