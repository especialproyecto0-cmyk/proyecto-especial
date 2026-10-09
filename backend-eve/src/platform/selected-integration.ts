// "Integrar específico": traer personas puntuales de una campaña (origen) a
// otra (destino), en el papel y debajo de quien diga el Super Admin — un
// afiliado de Carlos como afiliado de mi líder X, un líder de Carlos (con o
// sin sus afiliados) debajo de mi coordinador Y, etc. Aquí solo se DECIDE qué
// pasa con cada persona (funciones puras); campaign-ops.service.ts escribe.
//
// Reglas (las mismas del masivo, más la casilla "mover"):
// - Es una copia: el origen no cambia.
// - Ya es afiliado de OTRO líder en el destino: gana quien lo tenía primero y
//   queda como intento en Cruces... salvo que se marque "mover": entonces pasa
//   al líder elegido y el líder anterior queda en Cruces como el que lo perdió.
// - Líder/Coordinador que ya existe en el destino debajo de otro coordinador/
//   en otro grupo: se queda, salvo "mover" (el líder se lleva a sus afiliados).
// - "Mover" vale solo para las personas elegidas; los que vienen detrás con
//   su estructura siguen la regla normal (gana quien los tenía primero).
// - Nadie entra a mano como afiliado de sí mismo (todo líder ya lo es solo).
//   Un coordinador sí puede ser líder de su propio grupo, como en el origen
//   (ej. Adriana, coordinadora y también líder de sus afiliados): al traerla
//   con su estructura viene también como líder, con sus afiliados.
// - Cada persona entra con un papel que YA tiene en el origen: un coordinador
//   solo como coordinador, un líder como líder o como afiliado (todo líder es
//   también su propio afiliado), un afiliado solo como afiliado. Lo demás se
//   bloquea con el motivo (ej. un coordinador no entra como afiliado: dejaría
//   a sus líderes sin quién los coordine).

import { CampaignStructure } from './campaign-structure.js';

export type IntegrateAs = 'affiliate' | 'leader' | 'coordinator';
export const INTEGRATE_AS: IntegrateAs[] = ['affiliate', 'leader', 'coordinator'];

export interface SelectedRequest {
  cedulas: string[];
  as: IntegrateAs;
  target: string; // cédula del líder (afiliado), del coordinador (líder) o código del grupo (coordinador)
  withStructure: boolean; // líder con sus afiliados / coordinador con sus líderes y afiliados
  force: boolean; // "Moverlo aunque ya tenga"
}

export interface SelectedDestination extends CampaignStructure {
  groups: Set<string>;
  persons: Set<string>;
  claims: Set<string>; // `${cédula}|${líder que lo intentó}`
}

export interface SelectedSource extends CampaignStructure {
  persons: Set<string>;
}

export type Outcome = 'new' | 'already' | 'moved' | 'kept' | 'notInSource' | 'self' | 'roleNotAllowed';
export type SourceRole = 'coordinator' | 'leader' | 'affiliate';

// Los papeles que la persona tiene en el origen (puede tener varios).
export function sourceRoles(src: CampaignStructure, cedula: string): SourceRole[] {
  const roles: SourceRole[] = [];
  if (src.coordinators.has(cedula)) roles.push('coordinator');
  if (src.leaders.has(cedula)) roles.push('leader');
  if (src.affiliates.has(cedula)) roles.push('affiliate');
  return roles;
}

// ¿Puede entrar con ese papel, según lo que es en el origen?
export function roleAllowed(roles: SourceRole[], as: IntegrateAs): boolean {
  if (as === 'affiliate') return roles.includes('affiliate') || roles.includes('leader');
  return roles.includes(as);
}

export interface SelectedItem {
  cedula: string;
  outcome: Outcome;
  roles: SourceRole[]; // lo que es en el origen
  from: string | null; // dónde estaba (moved) o dónde se queda (kept): líder, coordinador o grupo
  followers: FollowerCounts | null; // con su estructura
}

export interface FollowerCounts {
  newLeaders: number;
  keptLeaders: number; // ya eran líderes de otro coordinador: se quedan
  newAffiliates: number;
  conflicts: number; // ya eran de otro líder: quedan en Cruces
  already: number; // ya estaban ahí mismo
}

export interface SelectedPlan {
  items: SelectedItem[];
  ops: {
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
  };
}

// La cédula pegada o escrita, limpia y sin repetir.
export function normalizeCedulas(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((v) => String(v ?? '').trim()).filter(Boolean))];
}

export function targetExists(dst: SelectedDestination, as: IntegrateAs, target: string, newGroupCode: string | null): boolean {
  if (as === 'affiliate') return dst.leaders.has(target);
  if (as === 'leader') return dst.coordinators.has(target);
  return dst.groups.has(target) || target === newGroupCode;
}

export function planSelected(src: SelectedSource, dst: SelectedDestination, req: SelectedRequest): SelectedPlan {
  // Estado del destino "después", para que cada decisión vea las anteriores.
  const coordinators = new Map(dst.coordinators);
  const leaders = new Map(dst.leaders);
  const affiliates = new Map(dst.affiliates);
  const claims = new Set(dst.claims);
  const ops: SelectedPlan['ops'] = {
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

  function placeAffiliate(cedula: string, leader: string, force: boolean): { outcome: Outcome; from: string | null } {
    touched.add(cedula);
    const owner = affiliates.get(cedula);
    if (owner === leader) return { outcome: 'already', from: null };
    if (owner === undefined) {
      affiliates.set(cedula, leader);
      ops.insertAffiliates.push({ cedula, leaderCedula: leader });
      return { outcome: 'new', from: null };
    }
    if (force) {
      affiliates.set(cedula, leader);
      ops.moveAffiliates.push({ cedula, leaderCedula: leader });
      dropClaim(cedula, leader);
      addClaim(cedula, owner); // el líder anterior queda en Cruces como el que lo perdió
      return { outcome: 'moved', from: owner };
    }
    addClaim(cedula, leader);
    return { outcome: 'kept', from: owner };
  }

  // Todo líder es también su propio afiliado (si no es ya afiliado de alguien).
  function ensureSelfAffiliate(leader: string) {
    if (affiliates.has(leader)) return;
    affiliates.set(leader, leader);
    ops.insertAffiliates.push({ cedula: leader, leaderCedula: leader });
  }

  function placeLeader(cedula: string, coordinator: string, force: boolean): { outcome: Outcome; from: string | null } {
    touched.add(cedula);
    const current = leaders.get(cedula);
    if (current === coordinator) return { outcome: 'already', from: null };
    if (current === undefined) {
      leaders.set(cedula, coordinator);
      ops.insertLeaders.push({ cedula, coordinatorCedula: coordinator });
      ensureSelfAffiliate(cedula);
      return { outcome: 'new', from: null };
    }
    if (force) {
      leaders.set(cedula, coordinator);
      ops.moveLeaders.push({ cedula, coordinatorCedula: coordinator });
      return { outcome: 'moved', from: current };
    }
    return { outcome: 'kept', from: current };
  }

  function placeCoordinator(cedula: string, groupCode: string, force: boolean): { outcome: Outcome; from: string | null } {
    touched.add(cedula);
    if (!coordinators.has(cedula)) {
      coordinators.set(cedula, groupCode);
      ops.insertCoordinators.push({ cedula, groupCode });
      return { outcome: 'new', from: null };
    }
    const current = coordinators.get(cedula) ?? null;
    if (current === groupCode) return { outcome: 'already', from: null };
    if (force) {
      coordinators.set(cedula, groupCode);
      ops.moveCoordinators.push({ cedula, groupCode });
      return { outcome: 'moved', from: current };
    }
    return { outcome: 'kept', from: current };
  }

  const emptyCounts = (): FollowerCounts => ({ newLeaders: 0, keptLeaders: 0, newAffiliates: 0, conflicts: 0, already: 0 });
  function countAffiliate(counts: FollowerCounts, outcome: Outcome) {
    if (outcome === 'new') counts.newAffiliates++;
    else if (outcome === 'kept') counts.conflicts++;
    else counts.already++;
  }
  // Los afiliados que el líder tiene en el origen (él mismo ya quedó como su
  // propio afiliado, o como afiliado de quien lo tenía).
  function bringAffiliatesOf(leader: string, counts: FollowerCounts) {
    for (const [affiliate, owner] of src.affiliates) {
      if (owner !== leader || affiliate === leader) continue;
      countAffiliate(counts, placeAffiliate(affiliate, leader, false).outcome);
    }
  }

  const items: SelectedItem[] = [];
  for (const cedula of normalizeCedulas(req.cedulas)) {
    const roles = sourceRoles(src, cedula);
    const blocked = (outcome: Outcome) => items.push({ cedula, outcome, roles, from: null, followers: null });
    if (!src.persons.has(cedula)) {
      blocked('notInSource');
      continue;
    }
    if (req.as === 'affiliate' && cedula === req.target) {
      blocked('self');
      continue;
    }
    if (!roleAllowed(roles, req.as)) {
      blocked('roleNotAllowed');
      continue;
    }

    if (req.as === 'affiliate') {
      items.push({ cedula, roles, ...placeAffiliate(cedula, req.target, req.force), followers: null });
    } else if (req.as === 'leader') {
      const result = placeLeader(cedula, req.target, req.force);
      let followers: FollowerCounts | null = null;
      if (req.withStructure && src.leaders.has(cedula)) bringAffiliatesOf(cedula, (followers = emptyCounts()));
      items.push({ cedula, roles, ...result, followers });
    } else {
      const result = placeCoordinator(cedula, req.target, req.force);
      let followers: FollowerCounts | null = null;
      if (req.withStructure && src.coordinators.has(cedula)) {
        followers = emptyCounts();
        for (const [leader, coordinator] of src.leaders) {
          if (coordinator !== cedula) continue; // ella misma también, si es líder de su grupo
          const placed = placeLeader(leader, cedula, false);
          if (placed.outcome === 'new') followers.newLeaders++;
          else if (placed.outcome === 'kept') followers.keptLeaders++;
          bringAffiliatesOf(leader, followers);
        }
      }
      items.push({ cedula, roles, ...result, followers });
    }
  }

  const created = new Set([
    ...ops.insertCoordinators.map((o) => o.cedula),
    ...ops.insertLeaders.map((o) => o.cedula),
    ...ops.insertAffiliates.map((o) => o.cedula),
  ]);
  ops.newPersons = [...created].filter((c) => !dst.persons.has(c));
  ops.existingPersons = [...touched].filter((c) => dst.persons.has(c));
  return { items, ops };
}

export function summarizeSelected(plan: SelectedPlan) {
  const count = (o: Outcome) => plan.items.filter((i) => i.outcome === o).length;
  const followers = plan.items.reduce<FollowerCounts>(
    (acc, i) => {
      if (!i.followers) return acc;
      for (const k of Object.keys(acc) as Array<keyof FollowerCounts>) acc[k] += i.followers[k];
      return acc;
    },
    { newLeaders: 0, keptLeaders: 0, newAffiliates: 0, conflicts: 0, already: 0 },
  );
  return {
    selected: plan.items.length,
    new: count('new'),
    already: count('already'),
    moved: count('moved'),
    kept: count('kept'),
    invalid: count('notInSource') + count('self') + count('roleNotAllowed'),
    roleNotAllowed: count('roleNotAllowed'),
    followers,
    newPersons: plan.ops.newPersons.length,
    existingPersons: plan.ops.existingPersons.length,
  };
}
