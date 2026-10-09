import { describe, it, expect } from 'vitest';
import { planSelected, summarizeSelected, normalizeCedulas, targetExists, SelectedDestination, SelectedSource, SelectedRequest } from './selected-integration.js';
import { parseScope, peopleInScope, roleOf, scopeExists, CampaignStructure } from './campaign-structure.js';

// Origen (Edil Carlos): coordinador C1 (grupo G1) → líderes L1, L2 → afiliados
const carlos = (): SelectedSource => ({
  coordinators: new Map([['C1', 'G1']]),
  leaders: new Map([
    ['L1', 'C1'],
    ['L2', 'C1'],
  ]),
  affiliates: new Map([
    ['L1', 'L1'],
    ['L2', 'L2'],
    ['A1', 'L1'],
    ['A2', 'L1'],
    ['A3', 'L2'],
  ]),
  persons: new Set(['C1', 'L1', 'L2', 'A1', 'A2', 'A3']),
});

// Destino (mi campaña): grupo R → coordinador MC → líder ML (con su afiliado X)
const mine = (): SelectedDestination => ({
  groups: new Set(['R']),
  coordinators: new Map([['MC', 'R']]),
  leaders: new Map([['ML', 'MC']]),
  affiliates: new Map([
    ['ML', 'ML'],
    ['X', 'ML'],
  ]),
  persons: new Set(['MC', 'ML', 'X']),
  claims: new Set(),
});

const req = (r: Partial<SelectedRequest>): SelectedRequest => ({ cedulas: [], as: 'affiliate', target: 'ML', withStructure: false, force: false, ...r });

describe('integrar específico: afiliados a un líder del destino', () => {
  it('afiliado nuevo entra con el líder elegido', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['A1'] }));
    expect(plan.items).toEqual([{ cedula: 'A1', outcome: 'new', roles: ['affiliate'], from: null, followers: null }]);
    expect(plan.ops.insertAffiliates).toEqual([{ cedula: 'A1', leaderCedula: 'ML' }]);
    expect(plan.ops.newPersons).toEqual(['A1']);
  });

  it('ya es de otro líder: no se mueve y queda en Cruces', () => {
    const dst = mine();
    dst.leaders.set('OTRO', 'MC');
    dst.affiliates.set('A1', 'OTRO');
    dst.persons.add('A1');
    const plan = planSelected(carlos(), dst, req({ cedulas: ['A1'] }));
    expect(plan.items[0]).toMatchObject({ outcome: 'kept', from: 'OTRO' });
    expect(plan.ops.moveAffiliates).toEqual([]);
    expect(plan.ops.newClaims).toEqual([{ cedula: 'A1', attemptedLeaderCedula: 'ML' }]);
    expect(plan.ops.existingPersons).toEqual(['A1']);
  });

  it('con "mover": pasa al líder elegido y el anterior queda en Cruces como el que lo perdió', () => {
    const dst = mine();
    dst.leaders.set('OTRO', 'MC');
    dst.affiliates.set('A1', 'OTRO');
    dst.claims.add('A1|ML'); // ML ya lo había intentado antes
    const plan = planSelected(carlos(), dst, req({ cedulas: ['A1'], force: true }));
    expect(plan.items[0]).toMatchObject({ outcome: 'moved', from: 'OTRO' });
    expect(plan.ops.moveAffiliates).toEqual([{ cedula: 'A1', leaderCedula: 'ML' }]);
    expect(plan.ops.newClaims).toEqual([{ cedula: 'A1', attemptedLeaderCedula: 'OTRO' }]);
    expect(plan.ops.deleteClaims).toEqual([{ cedula: 'A1', leaderCedula: 'ML' }]);
  });

  it('ya estaba con ese mismo líder: nada que hacer', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['X'], target: 'ML' }));
    // X no es de Carlos: no se puede traer
    expect(plan.items[0].outcome).toBe('notInSource');
    const src = carlos();
    src.persons.add('X');
    src.affiliates.set('X', 'L1');
    expect(planSelected(src, mine(), req({ cedulas: ['X'] })).items[0].outcome).toBe('already');
  });

  it('cédulas repetidas o con espacios cuentan una vez; nadie queda debajo de sí mismo', () => {
    expect(normalizeCedulas([' A1', 'A1', '', null, 'A2 '])).toEqual(['A1', 'A2']);
    const src = carlos();
    src.persons.add('ML');
    expect(planSelected(src, mine(), req({ cedulas: ['ML'], target: 'ML' })).items[0].outcome).toBe('self');
  });

  it('un coordinador NO entra como afiliado (dejaría a sus líderes sin coordinador)', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['C1'] }));
    expect(plan.items[0]).toMatchObject({ outcome: 'roleNotAllowed', roles: ['coordinator'] });
    expect(plan.ops.insertAffiliates).toEqual([]);
    expect(plan.ops.newPersons).toEqual([]);
  });

  it('un líder sí puede entrar como afiliado (todo líder es su propio afiliado)', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['L2'] }));
    expect(plan.items[0]).toMatchObject({ outcome: 'new', roles: ['leader', 'affiliate'] });
  });
});

describe('integrar específico: líderes a un coordinador del destino', () => {
  it('líder nuevo, solo él: queda como su propio afiliado', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['L1'], as: 'leader', target: 'MC' }));
    expect(plan.ops.insertLeaders).toEqual([{ cedula: 'L1', coordinatorCedula: 'MC' }]);
    expect(plan.ops.insertAffiliates).toEqual([{ cedula: 'L1', leaderCedula: 'L1' }]);
    expect(plan.items[0].followers).toBeNull();
  });

  it('líder con sus afiliados', () => {
    const dst = mine();
    dst.affiliates.set('A2', 'ML'); // A2 ya es de mi líder
    const plan = planSelected(carlos(), dst, req({ cedulas: ['L1'], as: 'leader', target: 'MC', withStructure: true }));
    expect(plan.items[0].followers).toEqual({ newLeaders: 0, keptLeaders: 0, newAffiliates: 1, conflicts: 1, already: 0 });
    expect(plan.ops.insertAffiliates).toEqual([
      { cedula: 'L1', leaderCedula: 'L1' },
      { cedula: 'A1', leaderCedula: 'L1' },
    ]);
    expect(plan.ops.newClaims).toEqual([{ cedula: 'A2', attemptedLeaderCedula: 'L1' }]);
  });

  it('un afiliado NO entra como líder, ni un coordinador como líder', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['A3', 'C1'], as: 'leader', target: 'MC', withStructure: true }));
    expect(plan.items.map((i) => i.outcome)).toEqual(['roleNotAllowed', 'roleNotAllowed']);
    expect(plan.ops.insertLeaders).toEqual([]);
  });

  it('quien es coordinador Y líder en el origen puede entrar como cualquiera de los dos', () => {
    const src = carlos();
    src.leaders.set('C1', 'C1'); // Aymer: coordinador y también líder
    expect(planSelected(src, mine(), req({ cedulas: ['C1'], as: 'leader', target: 'MC' })).items[0].outcome).toBe('new');
    expect(planSelected(src, mine(), req({ cedulas: ['C1'], as: 'coordinator', target: 'R' })).items[0].outcome).toBe('new');
  });

  it('ya es líder de otro coordinador: se queda, o con "mover" cambia de coordinador', () => {
    const dst = mine();
    dst.coordinators.set('OC', 'R');
    dst.leaders.set('L1', 'OC');
    dst.affiliates.set('L1', 'L1');
    const kept = planSelected(carlos(), dst, req({ cedulas: ['L1'], as: 'leader', target: 'MC' }));
    expect(kept.items[0]).toMatchObject({ outcome: 'kept', from: 'OC' });
    expect(kept.ops.moveLeaders).toEqual([]);
    const moved = planSelected(carlos(), dst, req({ cedulas: ['L1'], as: 'leader', target: 'MC', force: true }));
    expect(moved.items[0]).toMatchObject({ outcome: 'moved', from: 'OC' });
    expect(moved.ops.moveLeaders).toEqual([{ cedula: 'L1', coordinatorCedula: 'MC' }]);
  });

  it('"mover" no aplica a los afiliados que vienen detrás', () => {
    const dst = mine();
    dst.affiliates.set('A1', 'ML');
    const plan = planSelected(carlos(), dst, req({ cedulas: ['L1'], as: 'leader', target: 'MC', withStructure: true, force: true }));
    expect(plan.ops.moveAffiliates).toEqual([]);
    expect(plan.items[0].followers?.conflicts).toBe(1);
  });

  it('un coordinador puede ser líder de su propio grupo, como en el origen', () => {
    const src = carlos();
    src.coordinators.set('MC', 'G1');
    src.leaders.set('MC', 'MC');
    src.persons.add('MC');
    const plan = planSelected(src, mine(), req({ cedulas: ['MC'], as: 'leader', target: 'MC' }));
    expect(plan.items[0].outcome).toBe('new');
    expect(plan.ops.insertLeaders).toEqual([{ cedula: 'MC', coordinatorCedula: 'MC' }]);
  });
});

describe('integrar específico: coordinadores a un grupo del destino', () => {
  it('coordinador con toda su estructura', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['C1'], as: 'coordinator', target: 'R', withStructure: true }));
    expect(plan.ops.insertCoordinators).toEqual([{ cedula: 'C1', groupCode: 'R' }]);
    expect(plan.ops.insertLeaders).toEqual([
      { cedula: 'L1', coordinatorCedula: 'C1' },
      { cedula: 'L2', coordinatorCedula: 'C1' },
    ]);
    expect(plan.items[0].followers).toEqual({ newLeaders: 2, keptLeaders: 0, newAffiliates: 3, conflicts: 0, already: 0 });
    expect(new Set(plan.ops.newPersons)).toEqual(new Set(['C1', 'L1', 'L2', 'A1', 'A2', 'A3']));
  });

  // Adriana: coordinadora con 3 líderes, y ella misma es uno de ellos. Antes
  // pasaban sus otros 2 líderes, pero ella no entraba como líder ni pasaban
  // los afiliados que tiene como líder.
  it('coordinadora que también es líder de su grupo: se lleva a todos sus líderes, ella incluida, con sus afiliados', () => {
    const src = carlos();
    src.leaders.set('C1', 'C1');
    src.affiliates.set('C1', 'C1');
    src.affiliates.set('A4', 'C1');
    src.affiliates.set('A5', 'C1');
    for (const c of ['A4', 'A5']) src.persons.add(c);

    const plan = planSelected(src, mine(), req({ cedulas: ['C1'], as: 'coordinator', target: 'R', withStructure: true }));
    expect(plan.ops.insertCoordinators).toEqual([{ cedula: 'C1', groupCode: 'R' }]);
    expect(new Set(plan.ops.insertLeaders.map((l) => `${l.cedula}>${l.coordinatorCedula}`))).toEqual(new Set(['L1>C1', 'L2>C1', 'C1>C1']));
    expect(new Set(plan.ops.insertAffiliates.map((a) => `${a.cedula}>${a.leaderCedula}`))).toEqual(
      new Set(['L1>L1', 'L2>L2', 'A1>L1', 'A2>L1', 'A3>L2', 'C1>C1', 'A4>C1', 'A5>C1']),
    );
    expect(plan.items[0].followers).toEqual({ newLeaders: 3, keptLeaders: 0, newAffiliates: 5, conflicts: 0, already: 0 });
  });

  it('coordinador solo, y en otro grupo: se queda o se mueve', () => {
    const dst = mine();
    dst.groups.add('E');
    dst.coordinators.set('C1', 'E');
    expect(planSelected(carlos(), dst, req({ cedulas: ['C1'], as: 'coordinator', target: 'R' })).items[0]).toMatchObject({
      outcome: 'kept',
      from: 'E',
    });
    expect(planSelected(carlos(), dst, req({ cedulas: ['C1'], as: 'coordinator', target: 'R', force: true })).ops.moveCoordinators).toEqual([
      { cedula: 'C1', groupCode: 'R' },
    ]);
  });

  it('un líder NO entra como coordinador; el destino tiene que existir', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['L2', 'A1'], as: 'coordinator', target: 'R', withStructure: true }));
    expect(plan.items.map((i) => i.outcome)).toEqual(['roleNotAllowed', 'roleNotAllowed']);
    expect(plan.ops.insertCoordinators).toEqual([]);
    expect(targetExists(mine(), 'coordinator', 'R', null)).toBe(true);
    expect(targetExists(mine(), 'coordinator', 'INT-2', 'INT-2')).toBe(true);
    expect(targetExists(mine(), 'coordinator', 'NO', 'INT-2')).toBe(false);
    expect(targetExists(mine(), 'affiliate', 'MC', null)).toBe(false);
  });

  it('el resumen suma lo de cada uno', () => {
    const plan = planSelected(carlos(), mine(), req({ cedulas: ['C1', 'NADIE'], as: 'coordinator', target: 'R', withStructure: true }));
    expect(summarizeSelected(plan)).toMatchObject({ selected: 2, new: 1, invalid: 1, followers: { newLeaders: 2, newAffiliates: 3 }, newPersons: 6 });
  });
});

describe('cruzar por partes de la campaña', () => {
  const st: CampaignStructure = carlos();

  it('lee el alcance', () => {
    expect(parseScope(undefined)).toEqual({ kind: 'campaign' });
    expect(parseScope('coordinator:C1')).toEqual({ kind: 'coordinator', cedula: 'C1' });
    expect(parseScope('leader:L2')).toEqual({ kind: 'leader', cedula: 'L2' });
    expect(parseScope('grupo:1')).toBeNull();
    expect(scopeExists(st, { kind: 'leader', cedula: 'C1' })).toBe(false);
  });

  it('coordinador = él, sus líderes y los afiliados de ellos; líder = él y sus afiliados', () => {
    expect(peopleInScope(st, { kind: 'coordinator', cedula: 'C1' })).toEqual(new Set(['C1', 'L1', 'L2', 'A1', 'A2', 'A3']));
    expect(peopleInScope(st, { kind: 'leader', cedula: 'L1' })).toEqual(new Set(['L1', 'A1', 'A2']));
    expect(peopleInScope(st, { kind: 'campaign' }).size).toBe(6);
  });

  it('el papel de cada persona', () => {
    expect(roleOf(st, 'C1')).toEqual({ role: 'coordinator', leaderCedula: null, coordinatorCedula: 'C1', groupCode: 'G1' });
    expect(roleOf(st, 'L1')).toEqual({ role: 'leader', leaderCedula: null, coordinatorCedula: 'C1', groupCode: 'G1' });
    expect(roleOf(st, 'A3')).toEqual({ role: 'affiliate', leaderCedula: 'L2', coordinatorCedula: 'C1', groupCode: 'G1' });
    expect(roleOf(st, 'NADIE')).toBeNull();
  });
});
