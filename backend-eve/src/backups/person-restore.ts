// Restaurar personas de un respaldo (Super Admin › Respaldos › «Restaurar
// personas»): lo que había de unas cédulas en un respaldo, comparado con hoy,
// y qué se trae. Nada más de la campaña se toca: solo se agregan o se
// actualizan esas personas. Funciones puras (sin base ni respaldo):
// person-restore.service.ts lee el respaldo y la base, y guarda.

export type Row = Record<string, unknown>;

// Los datos de la persona que se comparan y se pueden traer, con su nombre en pantalla
export const PERSON_FIELDS: Array<[string, string]> = [
  ['firstName', 'Nombres'],
  ['lastName', 'Apellidos'],
  ['phone', 'Celular'],
  ['phone2', 'Teléfono fijo'],
  ['email', 'Email'],
  ['address', 'Dirección'],
  ['neighborhood', 'Barrio'],
  ['municipality', 'Ciudad'],
  ['birthDate', 'Nacimiento'],
  ['sex', 'Sexo'],
];
// La foto de la persona va junta (es una sola cosa en pantalla)
export const PHOTO_FIELD = 'photo';
export const PERSON_PHOTO_COLUMNS = ['photoPath', 'photoAt', 'photoByName', 'photoByRole', 'photoByCedula'];

// Lo de una campaña, por cédula (grupos por código; cuentas por la cédula de su persona)
export interface Snapshot {
  persons: Map<string, Row>;
  coordinators: Map<string, Row>;
  leaders: Map<string, Row>;
  affiliates: Map<string, Row>;
  users: Map<string, Row>;
  groups: Map<string, Row>;
}

export const emptySnapshot = (): Snapshot => ({
  persons: new Map(),
  coordinators: new Map(),
  leaders: new Map(),
  affiliates: new Map(),
  users: new Map(),
  groups: new Map(),
});

export interface RestoreChoice {
  // Traer sus datos (nombre, celular…). Con una sola persona, fields dice cuáles.
  data: boolean;
  fields?: string[] | null;
  // Devolverle su lugar si hoy no lo tiene (afiliado de…, líder de…, coordinador de…)
  place: boolean;
  // Y si hoy está con otro líder (o coordinador, o grupo), moverlo de vuelta
  moveBack: boolean;
  // Si era líder o coordinador: también lo que tenía debajo
  below: boolean;
  // Su cuenta (usuario y clave como estaban), si hoy no tiene
  account: boolean;
}

// Un valor de la base como texto (lo que no es texto ni número, vacío)
export const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');

export const fullName = (row: Row | undefined) => (row ? `${str(row.firstName)} ${str(row.lastName)}`.trim() : '');

const norm = (v: unknown) => (str(v).trim() === '' ? null : str(v).trim());
export const sameValue = (a: unknown, b: unknown) => norm(a) === norm(b);

// Las cédulas de una lista que manda la pantalla (sin repetir ni vacías)
export function cleanCedulas(input: unknown, max: number): string[] | { error: string } {
  // Sin espacios ni puntos («1.045.000.000»); las cédulas de las cuentas de equipo llevan letras (PEDA-…)
  const list = [...new Set((Array.isArray(input) ? input : []).map((c) => str(c).replace(/[\s.,]/g, '')).filter(Boolean))];
  if (list.length === 0) return { error: 'Escribe al menos una cédula' };
  if (list.length > max) return { error: `Máximo ${max.toLocaleString('es-CO')} cédulas a la vez` };
  return list;
}

export function cleanChoice(input: unknown): RestoreChoice {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    data: o.data === true,
    fields: Array.isArray(o.fields) ? o.fields.map(String) : null,
    place: o.place === true,
    moveBack: o.moveBack === true,
    below: o.below === true,
    account: o.account === true,
  };
}

// Quién es padre de quién en el respaldo (para «lo que tenía debajo»)
export interface Parents {
  coordinatorOf: Map<string, string>; // líder → su coordinador
  leaderOf: Map<string, string>; // afiliado → su líder
}

// Las cédulas que se traen: las pedidas y, con «lo que tenía debajo», los
// líderes de sus coordinadores y los afiliados de esos líderes y de sus líderes
export function withBelow(requested: string[], parents: Parents, below: boolean): Set<string> {
  const all = new Set(requested);
  if (!below) return all;
  const leaders = new Set<string>();
  for (const [leader, coordinator] of parents.coordinatorOf) if (all.has(coordinator) || all.has(leader)) leaders.add(leader);
  for (const leader of leaders) all.add(leader);
  for (const [affiliate, leader] of parents.leaderOf) if (leaders.has(leader)) all.add(affiliate);
  return all;
}

// ---------------- Comparar (para la pantalla) ----------------

export interface RolePlan {
  role: 'coordinator' | 'leader' | 'affiliate';
  // De quién era en el respaldo y de quién es hoy (grupo, coordinador o líder)
  backupParent: { key: string; name: string } | null;
  nowParent: { key: string; name: string } | null;
  // missing: hoy no lo tiene · moved: hoy está con otro · same: igual
  state: 'missing' | 'moved' | 'same';
}

export interface PersonPlan {
  cedula: string;
  name: string;
  inBackup: boolean;
  existsNow: boolean;
  fields: Array<{ key: string; label: string; backup: unknown; now: unknown; differs: boolean }>;
  roles: RolePlan[];
  account: { backup: string | null; now: string | null };
  below: { leaders: number; affiliates: number };
  // gone: hoy no está en la campaña (o quedó sin ninguno de sus lugares) ·
  // changed: está con algo distinto · same: igual · notInBackup
  status: 'gone' | 'changed' | 'same' | 'notInBackup';
}

const hasPhoto = (row: Row | undefined) => !!row?.photoPath;

function parentLabel(kind: 'group' | 'person', key: unknown, snap: Snapshot, other: Snapshot) {
  const k = str(key);
  if (!k) return null;
  if (kind === 'group') return { key: k, name: str((snap.groups.get(k) ?? other.groups.get(k))?.name) || k };
  return { key: k, name: fullName(snap.persons.get(k) ?? other.persons.get(k)) || k };
}

export function personPlan(cedula: string, backup: Snapshot, now: Snapshot, parents: Parents): PersonPlan {
  const b = backup.persons.get(cedula);
  const n = now.persons.get(cedula);
  const fields = [
    ...PERSON_FIELDS.map(([key, label]) => ({ key, label, backup: b?.[key] ?? null, now: n?.[key] ?? null, differs: !!b && !sameValue(b?.[key], n?.[key]) })),
    { key: PHOTO_FIELD, label: 'Foto de la persona', backup: hasPhoto(b), now: hasPhoto(n), differs: hasPhoto(b) && !hasPhoto(n) },
  ];
  const roles: RolePlan[] = [];
  const role = (r: RolePlan['role'], table: 'coordinators' | 'leaders' | 'affiliates', parentKey: string, kind: 'group' | 'person') => {
    const inBackup = backup[table].get(cedula);
    if (!inBackup) return;
    const inNow = now[table].get(cedula);
    const backupParent = parentLabel(kind, inBackup[parentKey], backup, now);
    const nowParent = inNow ? parentLabel(kind, inNow[parentKey], now, backup) : null;
    const state = !inNow ? 'missing' : sameValue(inBackup[parentKey], inNow[parentKey]) ? 'same' : 'moved';
    roles.push({ role: r, backupParent, nowParent, state });
  };
  role('coordinator', 'coordinators', 'groupCode', 'group');
  role('leader', 'leaders', 'coordinatorCedula', 'person');
  role('affiliate', 'affiliates', 'leaderCedula', 'person');
  const leadersBelow = [...parents.coordinatorOf].filter(([, c]) => c === cedula).map(([l]) => l);
  const leaderSet = new Set([...leadersBelow, ...(backup.leaders.has(cedula) ? [cedula] : [])]);
  const affiliatesBelow = [...parents.leaderOf].filter(([, l]) => leaderSet.has(l)).length;
  // Al borrar un afiliado, líder o coordinador la persona se queda en la base sin
  // ese lugar: para quien la busca, «hoy no está en la campaña»
  const noRoleNow = roles.length > 0 && roles.every((r) => r.state === 'missing');
  const status: PersonPlan['status'] = !b
    ? 'notInBackup'
    : !n || noRoleNow
      ? 'gone'
      : fields.some((f) => f.differs) || roles.some((r) => r.state !== 'same') || (!!backup.users.get(cedula) && !now.users.get(cedula))
        ? 'changed'
        : 'same';
  return {
    cedula,
    name: fullName(b) || fullName(n) || cedula,
    inBackup: !!b,
    existsNow: !!n,
    fields,
    roles,
    account: { backup: (backup.users.get(cedula)?.username as string) ?? null, now: (now.users.get(cedula)?.username as string) ?? null },
    below: { leaders: leadersBelow.length, affiliates: affiliatesBelow },
    status,
  };
}

// ---------------- Qué se hace (igual para ver antes y para guardar) ----------------

export interface Skipped {
  cedula: string;
  name: string;
  reason: string;
}

export interface RestoreOps {
  insertPersons: Row[];
  updatePersons: Array<{ cedula: string; patch: Row }>;
  insertGroups: Row[];
  insertCoordinators: Row[];
  moveCoordinators: Array<{ cedula: string; groupCode: string }>;
  insertLeaders: Row[];
  moveLeaders: Array<{ cedula: string; coordinatorCedula: string }>;
  insertAffiliates: Row[];
  moveAffiliates: Array<{ cedula: string; leaderCedula: string }>;
  insertUsers: Row[];
  // A quién se le tocó algo (para anotarle en la ficha que se restauró)
  touched: string[];
  skipped: Skipped[];
  // Lo que se deja como está a propósito (hoy está con otro y no se pidió moverlo)
  kept: Skipped[];
}

// orderOf: cada cédula en el orden en que se pidió (las de «debajo» después)
export function buildOps(
  restoreSet: Set<string>,
  requested: Set<string>,
  backup: Snapshot,
  now: Snapshot,
  choice: RestoreChoice,
  takenUsernames: Set<string>,
): RestoreOps {
  const ops: RestoreOps = {
    insertPersons: [],
    updatePersons: [],
    insertGroups: [],
    insertCoordinators: [],
    moveCoordinators: [],
    insertLeaders: [],
    moveLeaders: [],
    insertAffiliates: [],
    moveAffiliates: [],
    insertUsers: [],
    touched: [],
    skipped: [],
    kept: [],
  };
  const touched = new Set<string>();
  const name = (c: string) => fullName(backup.persons.get(c)) || fullName(now.persons.get(c)) || c;
  const skip = (c: string, reason: string) => ops.skipped.push({ cedula: c, name: name(c), reason });
  const keep = (c: string, reason: string) => ops.kept.push({ cedula: c, name: name(c), reason });
  const onlyOne = requested.size === 1;

  // Quién existe después (hoy o porque vuelve ahora)
  const groupsAfter = new Set(now.groups.keys());
  const coordinatorsAfter = new Set(now.coordinators.keys());
  const leadersAfter = new Set(now.leaders.keys());

  // 1. La persona y sus datos
  for (const c of restoreSet) {
    const b = backup.persons.get(c);
    const n = now.persons.get(c);
    if (!b) {
      if (requested.has(c)) skip(c, 'No estaba en ese respaldo');
      continue;
    }
    if (!n) {
      ops.insertPersons.push(b);
      touched.add(c);
      continue;
    }
    if (!choice.data) continue;
    const wanted = onlyOne && requested.has(c) && choice.fields ? new Set(choice.fields) : null;
    const patch: Row = {};
    for (const [key] of PERSON_FIELDS) {
      if (wanted && !wanted.has(key)) continue;
      // Sin escoger campo por campo, lo vacío en el respaldo no borra lo que hoy sí tiene
      if (!wanted && norm(b[key]) === null) continue;
      if (!sameValue(b[key], n[key])) patch[key] = b[key] ?? null;
    }
    if ((!wanted || wanted.has(PHOTO_FIELD)) && hasPhoto(b) && !hasPhoto(n)) {
      for (const col of PERSON_PHOTO_COLUMNS) patch[col] = b[col] ?? null;
    }
    if (Object.keys(patch).length > 0) {
      ops.updatePersons.push({ cedula: c, patch });
      touched.add(c);
    }
  }

  // 2. Su lugar: coordinadores (con su grupo), líderes y afiliados, en ese orden
  if (choice.place) {
    for (const c of restoreSet) {
      const b = backup.coordinators.get(c);
      if (!b) continue;
      const group = str(b.groupCode);
      const n = now.coordinators.get(c);
      if (!groupsAfter.has(group) && backup.groups.has(group)) {
        ops.insertGroups.push(backup.groups.get(group)!);
        groupsAfter.add(group);
      }
      if (!n) {
        if (!groupsAfter.has(group)) {
          skip(c, 'Su grupo ya no existe');
          continue;
        }
        ops.insertCoordinators.push(b);
        coordinatorsAfter.add(c);
        touched.add(c);
      } else if (!sameValue(b.groupCode, n.groupCode)) {
        if (choice.moveBack && groupsAfter.has(group)) {
          ops.moveCoordinators.push({ cedula: c, groupCode: group });
          touched.add(c);
        } else keep(c, 'Hoy es coordinador de otro grupo: se dejó así');
      }
    }
    for (const c of restoreSet) {
      const b = backup.leaders.get(c);
      if (!b) continue;
      const coordinator = str(b.coordinatorCedula);
      const n = now.leaders.get(c);
      if (!n) {
        if (!coordinatorsAfter.has(coordinator)) {
          skip(c, 'Su coordinador ya no está: restáuralo también');
          continue;
        }
        ops.insertLeaders.push(b);
        leadersAfter.add(c);
        touched.add(c);
      } else if (!sameValue(b.coordinatorCedula, n.coordinatorCedula)) {
        if (choice.moveBack && coordinatorsAfter.has(coordinator)) {
          ops.moveLeaders.push({ cedula: c, coordinatorCedula: coordinator });
          touched.add(c);
        } else keep(c, 'Hoy es líder de otro coordinador: se dejó así');
      }
    }
    for (const c of restoreSet) {
      const b = backup.affiliates.get(c);
      if (!b) continue;
      const leader = str(b.leaderCedula);
      const n = now.affiliates.get(c);
      if (!n) {
        if (!leadersAfter.has(leader)) {
          skip(c, 'Su líder ya no está: restáuralo también');
          continue;
        }
        ops.insertAffiliates.push(b);
        touched.add(c);
      } else if (!sameValue(b.leaderCedula, n.leaderCedula)) {
        if (choice.moveBack && leadersAfter.has(leader)) {
          ops.moveAffiliates.push({ cedula: c, leaderCedula: leader });
          touched.add(c);
        } else keep(c, 'Hoy está con otro líder: se dejó así');
      }
    }
  }

  // 3. Su cuenta, si hoy no tiene y su usuario está libre
  if (choice.account) {
    for (const c of restoreSet) {
      const b = backup.users.get(c);
      if (!b || now.users.has(c)) continue;
      const username = str(b.username);
      if (!username || takenUsernames.has(username)) {
        skip(c, `Su usuario «${username}» ya lo tiene otra cuenta`);
        continue;
      }
      ops.insertUsers.push(b);
      takenUsernames.add(username);
      touched.add(c);
    }
  }

  ops.touched = [...touched];
  return ops;
}

// Lo que dice la pantalla antes de guardar y al terminar
export function opsTotals(ops: RestoreOps) {
  return {
    personsAdded: ops.insertPersons.length,
    personsUpdated: ops.updatePersons.length,
    coordinatorsAdded: ops.insertCoordinators.length,
    coordinatorsMoved: ops.moveCoordinators.length,
    leadersAdded: ops.insertLeaders.length,
    leadersMoved: ops.moveLeaders.length,
    affiliatesAdded: ops.insertAffiliates.length,
    affiliatesMoved: ops.moveAffiliates.length,
    groupsAdded: ops.insertGroups.length,
    accountsAdded: ops.insertUsers.length,
    touched: ops.touched.length,
    skipped: ops.skipped.length,
    kept: ops.kept.length,
  };
}
