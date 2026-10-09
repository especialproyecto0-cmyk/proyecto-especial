// "Integrar específico" (Llevar gente a otra campaña): el Super Admin marca en
// el árbol del origen a quién lleva y dice dónde entra cada uno. Aquí solo se
// DECIDE qué pasa con cada persona (funciones puras); campaign-ops.service.ts
// escribe.
//
// Lo marcado llega como "raíces", cada una con su lugar en el destino:
// - Coordinador → a un grupo. Se lleva a todos sus líderes (ella misma
//   incluida si también es líder de su grupo, como Adriana) y los afiliados
//   de ellos, menos los que se desmarcaron (exclude).
// - Líder sin su coordinador → debajo de un coordinador. Se lleva a sus
//   afiliados, menos los desmarcados.
// - Afiliado suelto → debajo de un líder.
// El coordinador o el líder elegido puede ser uno que entra en esta misma
// integración (ej. un líder suelto debajo de la coordinadora que se trae).
//
// Reglas:
// - Es una copia: el origen no cambia.
// - Cada uno entra con el papel que tiene en el origen (no se pregunta).
// - Ya está en el destino con otro (afiliado de otro líder, líder de otro
//   coordinador, coordinador en otro grupo): se queda donde está, salvo que
//   se pida traerlo (bring), persona por persona. El afiliado que se queda
//   deja su intento en Cruces; el que se trae deja en Cruces al líder que lo
//   perdió.
// - Todo líder nuevo es también su propio afiliado (si no es ya afiliado de
//   alguien). Nadie entra a mano como afiliado de sí mismo.

import { CampaignStructure } from './campaign-structure.js';

export interface SelectedDestination extends CampaignStructure {
  groups: Set<string>;
  persons: Set<string>;
  claims: Set<string>; // `${cédula}|${líder que lo intentó}`
}

export interface SelectedSource extends CampaignStructure {
  persons: Set<string>;
}

export type SourceRole = 'coordinator' | 'leader' | 'affiliate';
export type Outcome = 'new' | 'already' | 'moved' | 'kept';
export type InvalidReason = 'notInSource' | 'roleNotAllowed' | 'self' | 'noTarget';

export interface TreeRequest {
  coordinators: Array<{ cedula: string; group: string }>;
  leaders: Array<{ cedula: string; coordinator: string }>;
  affiliates: Array<{ cedula: string; leader: string }>;
  exclude: Set<string>; // desmarcados debajo de una raíz (un líder sale con sus afiliados)
  bring: Set<string>; // ya están con otro en el destino: traerlos de todas formas
}

// Cada persona que se coloca, con lo que le pasa. to/from: el grupo
// (coordinador), el coordinador (líder) o el líder (afiliado).
export interface PlacedPerson {
  cedula: string;
  role: SourceRole;
  to: string;
  outcome: Outcome;
  from: string | null; // dónde estaba (moved) o dónde se queda (kept)
  root: boolean;
}

export interface InvalidRoot {
  cedula: string;
  role: SourceRole;
  target: string;
  reason: InvalidReason;
}

export interface IntegrationOps {
  insertCoordinators: Array<{ cedula: string; groupCode: string }>;
  moveCoordinators: Array<{ cedula: string; groupCode: string }>;
  insertLeaders: Array<{ cedula: string; coordinatorCedula: string }>;
  moveLeaders: Array<{ cedula: string; coordinatorCedula: string }>;
  insertAffiliates: Array<{ cedula: string; leaderCedula: string }>;
  moveAffiliates: Array<{ cedula: string; leaderCedula: string }>;
  newClaims: Array<{ cedula: string; attemptedLeaderCedula: string }>;
  deleteClaims: Array<{ cedula: string; leaderCedula: string }>;
  newPersons: string[];
  existingPersons: string[];
}

export interface TreePlan {
  people: PlacedPerson[];
  invalid: InvalidRoot[];
  ops: IntegrationOps;
  // El destino "después": dónde queda cada coordinador y cada líder.
  coordinators: Map<string, string | null>;
  leaders: Map<string, string>;
}

// La cédula pegada o escrita, limpia y sin repetir.
export function normalizeCedulas(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((v) => String(v ?? '').trim()).filter(Boolean))];
}

export function planTree(src: SelectedSource, dst: SelectedDestination, req: TreeRequest, newGroupCode: string): TreePlan {
  // Estado del destino "después", para que cada decisión vea las anteriores.
  const coordinators = new Map(dst.coordinators);
  const leaders = new Map(dst.leaders);
  const affiliates = new Map(dst.affiliates);
  const claims = new Set(dst.claims);
  const ops: IntegrationOps = {
    insertCoordinators: [],
    moveCoordinators: [],
    insertLeaders: [],
    moveLeaders: [],
    insertAffiliates: [],
    moveAffiliates: [],
    newClaims: [],
    deleteClaims: [],
    newPersons: [],
    existingPersons: [],
  };
  const touched = new Set<string>();
  const people: PlacedPerson[] = [];
  const invalid: InvalidRoot[] = [];
  const placed = { coordinator: new Set<string>(), leader: new Set<string>(), affiliate: new Set<string>() };

  // Los afiliados de cada líder del origen (sin él mismo), de una vez.
  const affiliatesOf = new Map<string, string[]>();
  for (const [affiliate, leader] of src.affiliates) {
    if (affiliate === leader) continue;
    const list = affiliatesOf.get(leader);
    if (list) list.push(affiliate);
    else affiliatesOf.set(leader, [affiliate]);
  }
  const leadersOf = new Map<string, string[]>();
  for (const [leader, coordinator] of src.leaders) {
    const list = leadersOf.get(coordinator);
    if (list) list.push(leader);
    else leadersOf.set(coordinator, [leader]);
  }

  const addClaim = (cedula: string, leader: string) => {
    const key = `${cedula}|${leader}`;
    if (cedula === leader || claims.has(key)) return;
    claims.add(key);
    ops.newClaims.push({ cedula, attemptedLeaderCedula: leader });
  };
  const dropClaim = (cedula: string, leader: string) => {
    const key = `${cedula}|${leader}`;
    if (!claims.has(key)) return;
    claims.delete(key);
    ops.deleteClaims.push({ cedula, leaderCedula: leader });
  };
  const record = (cedula: string, role: SourceRole, to: string, root: boolean, result: { outcome: Outcome; from: string | null }) => {
    placed[role].add(cedula);
    people.push({ cedula, role, to, root, ...result });
  };

  function placeAffiliate(cedula: string, leader: string, root: boolean) {
    touched.add(cedula);
    const owner = affiliates.get(cedula);
    let result: { outcome: Outcome; from: string | null };
    if (owner === leader) result = { outcome: 'already', from: null };
    else if (owner === undefined) {
      affiliates.set(cedula, leader);
      ops.insertAffiliates.push({ cedula, leaderCedula: leader });
      result = { outcome: 'new', from: null };
    } else if (req.bring.has(cedula)) {
      affiliates.set(cedula, leader);
      ops.moveAffiliates.push({ cedula, leaderCedula: leader });
      dropClaim(cedula, leader);
      addClaim(cedula, owner); // el líder anterior queda en Cruces como el que lo perdió
      result = { outcome: 'moved', from: owner };
    } else {
      addClaim(cedula, leader);
      result = { outcome: 'kept', from: owner };
    }
    record(cedula, 'affiliate', leader, root, result);
  }

  // Todo líder es también su propio afiliado (si no es ya afiliado de alguien).
  function ensureSelfAffiliate(leader: string) {
    if (affiliates.has(leader)) return;
    affiliates.set(leader, leader);
    ops.insertAffiliates.push({ cedula: leader, leaderCedula: leader });
  }

  function placeLeader(cedula: string, coordinator: string, root: boolean) {
    touched.add(cedula);
    const current = leaders.get(cedula);
    let result: { outcome: Outcome; from: string | null };
    if (current === coordinator) result = { outcome: 'already', from: null };
    else if (current === undefined) {
      leaders.set(cedula, coordinator);
      ops.insertLeaders.push({ cedula, coordinatorCedula: coordinator });
      ensureSelfAffiliate(cedula);
      result = { outcome: 'new', from: null };
    } else if (req.bring.has(cedula)) {
      leaders.set(cedula, coordinator);
      ops.moveLeaders.push({ cedula, coordinatorCedula: coordinator });
      result = { outcome: 'moved', from: current };
    } else result = { outcome: 'kept', from: current };
    record(cedula, 'leader', coordinator, root, result);
    // Sus afiliados entran con él, aunque él se quede con su coordinador de antes
    for (const affiliate of affiliatesOf.get(cedula) ?? []) {
      if (!req.exclude.has(affiliate) && !placed.affiliate.has(affiliate)) placeAffiliate(affiliate, cedula, false);
    }
  }

  function placeCoordinator(cedula: string, groupCode: string) {
    touched.add(cedula);
    let result: { outcome: Outcome; from: string | null };
    if (!coordinators.has(cedula)) {
      coordinators.set(cedula, groupCode);
      ops.insertCoordinators.push({ cedula, groupCode });
      result = { outcome: 'new', from: null };
    } else {
      const current = coordinators.get(cedula) ?? null;
      if (current === groupCode) result = { outcome: 'already', from: null };
      else if (req.bring.has(cedula)) {
        coordinators.set(cedula, groupCode);
        ops.moveCoordinators.push({ cedula, groupCode });
        result = { outcome: 'moved', from: current };
      } else result = { outcome: 'kept', from: current };
    }
    record(cedula, 'coordinator', groupCode, true, result);
    // Todos sus líderes, ella misma incluida si es líder de su propio grupo
    for (const leader of leadersOf.get(cedula) ?? []) {
      if (!req.exclude.has(leader) && !placed.leader.has(leader)) placeLeader(leader, cedula, false);
    }
  }

  const check = (cedula: string, role: SourceRole, target: string, isRole: boolean): boolean => {
    let reason: InvalidReason | null = null;
    if (!src.persons.has(cedula)) reason = 'notInSource';
    else if (!isRole) reason = 'roleNotAllowed';
    if (reason) invalid.push({ cedula, role, target, reason });
    return reason === null;
  };

  // Primero los coordinadores, luego los líderes (que pueden ir debajo de una
  // coordinadora que acaba de entrar) y al final los afiliados sueltos.
  for (const { cedula, group } of req.coordinators) {
    if (placed.coordinator.has(cedula) || !check(cedula, 'coordinator', group, src.coordinators.has(cedula))) continue;
    if (!dst.groups.has(group) && group !== newGroupCode) {
      invalid.push({ cedula, role: 'coordinator', target: group, reason: 'noTarget' });
      continue;
    }
    placeCoordinator(cedula, group);
  }
  for (const { cedula, coordinator } of req.leaders) {
    if (placed.leader.has(cedula) || !check(cedula, 'leader', coordinator, src.leaders.has(cedula))) continue;
    if (!coordinators.has(coordinator)) {
      invalid.push({ cedula, role: 'leader', target: coordinator, reason: 'noTarget' });
      continue;
    }
    placeLeader(cedula, coordinator, true);
  }
  for (const { cedula, leader } of req.affiliates) {
    if (placed.affiliate.has(cedula) || !check(cedula, 'affiliate', leader, src.affiliates.has(cedula))) continue;
    if (cedula === leader) {
      invalid.push({ cedula, role: 'affiliate', target: leader, reason: 'self' });
      continue;
    }
    if (!leaders.has(leader)) {
      invalid.push({ cedula, role: 'affiliate', target: leader, reason: 'noTarget' });
      continue;
    }
    placeAffiliate(cedula, leader, true);
  }

  const created = new Set([
    ...ops.insertCoordinators.map((o) => o.cedula),
    ...ops.insertLeaders.map((o) => o.cedula),
    ...ops.insertAffiliates.map((o) => o.cedula),
  ]);
  ops.newPersons = [...created].filter((c) => !dst.persons.has(c));
  ops.existingPersons = [...touched].filter((c) => dst.persons.has(c));
  return { people, invalid, ops, coordinators, leaders };
}

// Cuántas filas escribiría integrar (0 = ya está todo, no hay nada que hacer).
export function planChanges(ops: IntegrationOps): number {
  return Object.entries(ops)
    .filter(([key]) => key !== 'existingPersons')
    .reduce((sum, [, list]) => sum + (list as unknown[]).length, 0);
}

export function summarizeTree(plan: TreePlan) {
  const count = (pred: (p: PlacedPerson) => boolean) => plan.people.filter(pred).length;
  return {
    totals: {
      coordinators: count((p) => p.role === 'coordinator'),
      leaders: count((p) => p.role === 'leader'),
      affiliates: count((p) => p.role === 'affiliate'),
    },
    counts: {
      new: count((p) => p.outcome === 'new'),
      already: count((p) => p.outcome === 'already'),
      moved: count((p) => p.outcome === 'moved'),
      kept: count((p) => p.outcome === 'kept'),
      conflicts: count((p) => p.outcome === 'moved' || p.outcome === 'kept'),
      invalid: plan.invalid.length,
    },
    changes: planChanges(plan.ops),
    newPersons: plan.ops.newPersons.length,
    existingPersons: plan.ops.existingPersons.length,
  };
}

// Cómo queda el destino donde entra gente: grupo › coordinador › líder, con
// cuántos llegan a cada uno. status: 'new' entra, 'moved' se trae de otro
// lado, 'existing' ya estaba y recibe gente.
export interface LandingLeader {
  cedula: string;
  status: 'new' | 'moved' | 'existing';
  affiliatesIn: number;
}
export interface LandingCoordinator {
  cedula: string;
  status: 'new' | 'moved' | 'existing';
  leaders: LandingLeader[];
}
export interface LandingGroup {
  code: string | null;
  coordinators: LandingCoordinator[];
}

export function landingOf(plan: TreePlan): LandingGroup[] {
  const statusOf = (inserted: Array<{ cedula: string }>, moved: Array<{ cedula: string }>) => {
    const map = new Map<string, 'new' | 'moved'>();
    inserted.forEach((o) => map.set(o.cedula, 'new'));
    moved.forEach((o) => map.set(o.cedula, 'moved'));
    return (cedula: string) => map.get(cedula) ?? 'existing';
  };
  const coordinatorStatus = statusOf(plan.ops.insertCoordinators, plan.ops.moveCoordinators);
  const leaderStatus = statusOf(plan.ops.insertLeaders, plan.ops.moveLeaders);

  // Los líderes que reciben afiliados (nuevos o traídos), y los que entran o se mueven
  const affiliatesIn = new Map<string, number>();
  for (const o of [...plan.ops.insertAffiliates, ...plan.ops.moveAffiliates]) {
    if (o.cedula === o.leaderCedula) continue; // el líder como su propio afiliado no cuenta
    affiliatesIn.set(o.leaderCedula, (affiliatesIn.get(o.leaderCedula) ?? 0) + 1);
  }
  const leaderSet = new Set([...affiliatesIn.keys(), ...plan.ops.insertLeaders.map((o) => o.cedula), ...plan.ops.moveLeaders.map((o) => o.cedula)]);
  const coordinatorSet = new Set([...plan.ops.insertCoordinators.map((o) => o.cedula), ...plan.ops.moveCoordinators.map((o) => o.cedula)]);
  const byCoordinator = new Map<string, LandingLeader[]>();
  for (const leader of leaderSet) {
    const coordinator = plan.leaders.get(leader);
    if (coordinator === undefined) continue;
    coordinatorSet.add(coordinator);
    const list = byCoordinator.get(coordinator) ?? [];
    list.push({ cedula: leader, status: leaderStatus(leader), affiliatesIn: affiliatesIn.get(leader) ?? 0 });
    byCoordinator.set(coordinator, list);
  }
  const groups = new Map<string | null, LandingCoordinator[]>();
  for (const coordinator of coordinatorSet) {
    const code = plan.coordinators.get(coordinator) ?? null;
    const list = groups.get(code) ?? [];
    list.push({ cedula: coordinator, status: coordinatorStatus(coordinator), leaders: byCoordinator.get(coordinator) ?? [] });
    groups.set(code, list);
  }
  return [...groups].map(([code, coordinators]) => ({ code, coordinators }));
}
