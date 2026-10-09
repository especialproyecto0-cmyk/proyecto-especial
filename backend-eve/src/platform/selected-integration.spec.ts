import { describe, it, expect } from 'vitest';
import { planTree, summarizeTree, landingOf, normalizeCedulas, SelectedDestination, SelectedSource, TreeRequest } from './selected-integration.js';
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

const NEW_GROUP = 'INT-2';
const req = (r: Partial<Omit<TreeRequest, 'exclude' | 'bring'>> & { exclude?: string[]; bring?: string[] } = {}): TreeRequest => ({
  coordinators: r.coordinators ?? [],
  leaders: r.leaders ?? [],
  affiliates: r.affiliates ?? [],
  exclude: new Set(r.exclude ?? []),
  bring: new Set(r.bring ?? []),
});
const plan = (r: Parameters<typeof req>[0], src = carlos(), dst = mine()) => planTree(src, dst, req(r), NEW_GROUP);
const pairs = (list: Array<{ cedula: string } & Record<string, string>>, key: string) => new Set(list.map((o) => `${o.cedula}>${o[key]}`));

describe('integrar específico: coordinadores con su gente', () => {
  it('se lleva a todos sus líderes y los afiliados de ellos, al grupo elegido', () => {
    const p = plan({ coordinators: [{ cedula: 'C1', group: 'R' }] });
    expect(p.ops.insertCoordinators).toEqual([{ cedula: 'C1', groupCode: 'R' }]);
    expect(pairs(p.ops.insertLeaders, 'coordinatorCedula')).toEqual(new Set(['L1>C1', 'L2>C1']));
    expect(pairs(p.ops.insertAffiliates, 'leaderCedula')).toEqual(new Set(['A1>L1', 'A2>L1', 'A3>L2', 'L1>L1', 'L2>L2']));
    expect(summarizeTree(p)).toMatchObject({ totals: { coordinators: 1, leaders: 2, affiliates: 3 }, counts: { new: 6, conflicts: 0, invalid: 0 }, newPersons: 6 });
  });

  // Adriana: coordinadora con 3 líderes, y ella misma es uno de ellos.
  it('coordinadora que también es líder de su grupo: entra ella como líder, con sus afiliados', () => {
    const src = carlos();
    src.leaders.set('C1', 'C1');
    src.affiliates.set('C1', 'C1');
    src.affiliates.set('A4', 'C1');
    src.persons.add('A4');
    const p = plan({ coordinators: [{ cedula: 'C1', group: 'R' }] }, src);
    expect(pairs(p.ops.insertLeaders, 'coordinatorCedula')).toEqual(new Set(['L1>C1', 'L2>C1', 'C1>C1']));
    expect(pairs(p.ops.insertAffiliates, 'leaderCedula')).toContain('A4>C1');
    expect(summarizeTree(p).totals).toEqual({ coordinators: 1, leaders: 3, affiliates: 4 });
  });

  it('los desmarcados no entran: un líder sale con sus afiliados; un afiliado sale solo', () => {
    const p = plan({ coordinators: [{ cedula: 'C1', group: 'R' }], exclude: ['L2', 'A1'] });
    expect(pairs(p.ops.insertLeaders, 'coordinatorCedula')).toEqual(new Set(['L1>C1']));
    expect(pairs(p.ops.insertAffiliates, 'leaderCedula')).toEqual(new Set(['A2>L1', 'L1>L1']));
  });

  it('al grupo nuevo con el nombre del origen, aunque todavía no exista; a otro grupo inexistente, no', () => {
    expect(plan({ coordinators: [{ cedula: 'C1', group: NEW_GROUP }] }).ops.insertCoordinators).toEqual([{ cedula: 'C1', groupCode: NEW_GROUP }]);
    const p = plan({ coordinators: [{ cedula: 'C1', group: 'NO' }] });
    expect(p.invalid).toEqual([{ cedula: 'C1', role: 'coordinator', target: 'NO', reason: 'noTarget' }]);
    expect(p.ops.insertLeaders).toEqual([]);
  });

  it('ya es coordinador en otro grupo: se queda (su gente igual entra con él), o se trae si se pide', () => {
    const dst = mine();
    dst.groups.add('E');
    dst.coordinators.set('C1', 'E');
    const kept = plan({ coordinators: [{ cedula: 'C1', group: 'R' }] }, carlos(), dst);
    expect(kept.people[0]).toMatchObject({ cedula: 'C1', outcome: 'kept', from: 'E' });
    expect(kept.ops.moveCoordinators).toEqual([]);
    expect(kept.ops.insertLeaders).toHaveLength(2);
    const moved = plan({ coordinators: [{ cedula: 'C1', group: 'R' }], bring: ['C1'] }, carlos(), dst);
    expect(moved.ops.moveCoordinators).toEqual([{ cedula: 'C1', groupCode: 'R' }]);
  });
});

describe('integrar específico: líderes sueltos y afiliados sueltos', () => {
  it('un líder suelto entra con su coordinador del destino, con sus afiliados y como su propio afiliado', () => {
    const p = plan({ leaders: [{ cedula: 'L1', coordinator: 'MC' }] });
    expect(p.ops.insertLeaders).toEqual([{ cedula: 'L1', coordinatorCedula: 'MC' }]);
    expect(pairs(p.ops.insertAffiliates, 'leaderCedula')).toEqual(new Set(['L1>L1', 'A1>L1', 'A2>L1']));
  });

  it('un líder suelto puede ir debajo de la coordinadora que entra en esta misma vuelta', () => {
    const p = plan({ coordinators: [{ cedula: 'C1', group: 'R' }], leaders: [{ cedula: 'L2', coordinator: 'C1' }], exclude: ['L2'] });
    expect(p.invalid).toEqual([]);
    expect(pairs(p.ops.insertLeaders, 'coordinatorCedula')).toEqual(new Set(['L1>C1', 'L2>C1']));
  });

  it('un afiliado suelto entra con el líder elegido, también uno que entra ahora', () => {
    expect(plan({ affiliates: [{ cedula: 'A3', leader: 'ML' }] }).ops.insertAffiliates).toEqual([{ cedula: 'A3', leaderCedula: 'ML' }]);
    const p = plan({ leaders: [{ cedula: 'L1', coordinator: 'MC' }], affiliates: [{ cedula: 'A3', leader: 'L1' }] });
    expect(pairs(p.ops.insertAffiliates, 'leaderCedula')).toContain('A3>L1');
  });

  it('cada uno solo con el papel que tiene en el origen; destino que no existe; nadie afiliado de sí mismo', () => {
    const src = carlos();
    src.persons.add('ML');
    const p = plan(
      {
        leaders: [
          { cedula: 'A1', coordinator: 'MC' },
          { cedula: 'L1', coordinator: 'NO' },
        ],
        affiliates: [
          { cedula: 'NADIE', leader: 'ML' },
          { cedula: 'L1', leader: 'L1' },
        ],
      },
      src,
    );
    expect(p.invalid.map((i) => `${i.cedula}:${i.reason}`)).toEqual(['A1:roleNotAllowed', 'L1:noTarget', 'NADIE:notInSource', 'L1:self']);
    expect(p.ops.insertAffiliates).toEqual([]);
  });

  it('un coordinador puede ser líder de su propio grupo, como en el origen', () => {
    const src = carlos();
    src.coordinators.set('MC', 'G1');
    src.leaders.set('MC', 'MC');
    src.persons.add('MC');
    expect(plan({ leaders: [{ cedula: 'MC', coordinator: 'MC' }] }, src).ops.insertLeaders).toEqual([{ cedula: 'MC', coordinatorCedula: 'MC' }]);
  });

  it('ya es líder de otro coordinador: se queda (sus afiliados entran con él), o se trae si se pide', () => {
    const dst = mine();
    dst.coordinators.set('OC', 'R');
    dst.leaders.set('L1', 'OC');
    dst.affiliates.set('L1', 'L1');
    const kept = plan({ leaders: [{ cedula: 'L1', coordinator: 'MC' }] }, carlos(), dst);
    expect(kept.people[0]).toMatchObject({ outcome: 'kept', from: 'OC' });
    expect(pairs(kept.ops.insertAffiliates, 'leaderCedula')).toEqual(new Set(['A1>L1', 'A2>L1']));
    const moved = plan({ leaders: [{ cedula: 'L1', coordinator: 'MC' }], bring: ['L1'] }, carlos(), dst);
    expect(moved.ops.moveLeaders).toEqual([{ cedula: 'L1', coordinatorCedula: 'MC' }]);
  });
});

describe('integrar específico: los que ya son de otro líder, uno por uno', () => {
  const taken = () => {
    const dst = mine();
    dst.affiliates.set('A1', 'ML');
    dst.persons.add('A1');
    return dst;
  };

  it('por defecto se quedan donde están y su intento queda en Cruces', () => {
    const p = plan({ leaders: [{ cedula: 'L1', coordinator: 'MC' }] }, carlos(), taken());
    expect(p.people.find((x) => x.cedula === 'A1')).toMatchObject({ outcome: 'kept', from: 'ML', to: 'L1', root: false });
    expect(p.ops.newClaims).toEqual([{ cedula: 'A1', attemptedLeaderCedula: 'L1' }]);
    expect(summarizeTree(p).counts).toMatchObject({ conflicts: 1, kept: 1, moved: 0 });
  });

  it('traerlo (también a uno que viene detrás): pasa al líder nuevo y el anterior queda en Cruces', () => {
    const p = plan({ leaders: [{ cedula: 'L1', coordinator: 'MC' }], bring: ['A1'] }, carlos(), taken());
    expect(p.ops.moveAffiliates).toEqual([{ cedula: 'A1', leaderCedula: 'L1' }]);
    expect(p.ops.newClaims).toEqual([{ cedula: 'A1', attemptedLeaderCedula: 'ML' }]);
    expect(summarizeTree(p).counts).toMatchObject({ conflicts: 1, moved: 1, kept: 0 });
  });

  it('ya estaba con ese mismo líder: nada que hacer', () => {
    const dst = taken();
    const p = plan({ affiliates: [{ cedula: 'A1', leader: 'ML' }] }, carlos(), dst);
    expect(p.people[0].outcome).toBe('already');
    expect(summarizeTree(p).changes).toBe(0);
  });
});

describe('integrar específico: cómo queda el destino', () => {
  it('grupo › coordinador › líder, con lo que llega a cada uno', () => {
    const p = plan({ coordinators: [{ cedula: 'C1', group: NEW_GROUP }], affiliates: [{ cedula: 'A3', leader: 'ML' }], exclude: ['A3'] });
    const landing = landingOf(p);
    const group = landing.find((g) => g.code === NEW_GROUP)!;
    expect(group.coordinators).toEqual([
      {
        cedula: 'C1',
        status: 'new',
        leaders: expect.arrayContaining([
          { cedula: 'L1', status: 'new', affiliatesIn: 2 },
          { cedula: 'L2', status: 'new', affiliatesIn: 0 },
        ]),
      },
    ]);
    const mineGroup = landing.find((g) => g.code === 'R')!;
    expect(mineGroup.coordinators).toEqual([{ cedula: 'MC', status: 'existing', leaders: [{ cedula: 'ML', status: 'existing', affiliatesIn: 1 }] }]);
  });

  it('cédulas pegadas: limpias y sin repetir', () => {
    expect(normalizeCedulas([' A1', 'A1', '', null, 'A2 '])).toEqual(['A1', 'A2']);
  });

  it('muchos afiliados no lo vuelven lento', () => {
    const src = carlos();
    for (let i = 0; i < 40_000; i++) {
      src.affiliates.set(`Z${i}`, i % 2 ? 'L1' : 'L2');
      src.persons.add(`Z${i}`);
    }
    const started = Date.now();
    const p = plan({ coordinators: [{ cedula: 'C1', group: 'R' }] }, src);
    expect(summarizeTree(p).totals.affiliates).toBe(40_003);
    expect(Date.now() - started).toBeLessThan(2000);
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
