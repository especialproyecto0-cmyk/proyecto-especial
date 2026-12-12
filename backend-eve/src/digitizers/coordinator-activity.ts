import { Logger } from '@nestjs/common';
import { colombiaDay } from './digitizer-sheets.rules.js';
import { ADMIN_VERIFIER_NAME } from './coordinator-digit.rules.js';

// El calendario de actividad de los coordinadores (Cargas › Digitadores ›
// Coordinadores › 📅): un contador por día. Cada vez que el coordinador
// digita o corrige, el verificador aprueba, deja por fuera o devuelve, o el
// admin integra, se le suma 1 al renglón de ese día (coordinator_activity);
// deshacer una decisión le resta. Entrar a EVE marca el día. Los plazos para
// digitar quedan en coordinator_digit_periods.
//
// Lo de antes de que existiera el calendario se arma una sola vez, al
// arrancar, con lo que ya estaba guardado en cada registro (fillActivityHistory):
// todo lo anterior a system_settings.activitySince, que es cuando se empezó a
// anotar al pasar. Así nada se cuenta dos veces.
//
// Anotar nunca frena lo que se está haciendo: si falla, se avisa en el log y sigue.

// helper: un Ayudante del coordinador (cuenta como lo que digitó el coordinador, y se ve aparte)
// leader: el líder que digita su propia gente (punto 91)
export type ActivityRole = 'coordinator' | 'helper' | 'leader' | 'verifier' | 'admin';
export const ACTIVITY_COUNTERS = ['typed', 'corrected', 'approved', 'notIn', 'returned', 'integrated'] as const;
export type ActivityCounter = (typeof ACTIVITY_COUNTERS)[number];

export interface ActivityEntry {
  coordinator: string;
  username: string;
  name?: string | null;
  role: ActivityRole;
  // Cuándo pasó (el día sale de aquí, en Colombia; al digitar, también la hora)
  at: Date;
  // Otro día (deshacer: el de la decisión que se deshace)
  day?: string;
  counts?: Partial<Record<ActivityCounter, number>>;
  login?: boolean;
}

export interface ActivityRow {
  day: string;
  coordinator: string;
  username: string;
  name: string | null;
  role: ActivityRole;
  counts: Record<ActivityCounter, number>;
  login: boolean;
  firstAt: Date | null;
  lastAt: Date | null;
}

export interface Db {
  query(sql: string, params?: unknown[]): Promise<any>;
}

const zero = (): Record<ActivityCounter, number> => ({ typed: 0, corrected: 0, approved: 0, notIn: 0, returned: 0, integrated: 0 });

// Junta los del mismo día, coordinador y persona: una sola fila por llave
export function mergeEntries(entries: ActivityEntry[]): ActivityRow[] {
  const rows = new Map<string, ActivityRow>();
  for (const e of entries) {
    if (!e.coordinator || !e.username) continue;
    const day = e.day ?? colombiaDay(e.at);
    const key = [day, e.coordinator, e.username, e.role].join('|');
    const row = rows.get(key) ?? { day, coordinator: e.coordinator, username: e.username, name: null, role: e.role, counts: zero(), login: false, firstAt: null, lastAt: null };
    if (e.name) row.name = e.name;
    for (const k of ACTIVITY_COUNTERS) row.counts[k] += Math.trunc(e.counts?.[k] ?? 0);
    if (e.login) row.login = true;
    if ((e.counts?.typed ?? 0) > 0) {
      if (!row.firstAt || e.at < row.firstAt) row.firstAt = e.at;
      if (!row.lastAt || e.at > row.lastAt) row.lastAt = e.at;
    }
    rows.set(key, row);
  }
  return [...rows.values()];
}

const COLUMNS = `(day, "coordinatorCedula", "actorUsername", "actorName", "actorRole", typed, corrected, approved, "notIn", returned, integrated, login, "firstAt", "lastAt")`;

// Lo que llega se suma a lo que ya había ese día
const ADD = `ON CONFLICT (day, "coordinatorCedula", "actorUsername", "actorRole") DO UPDATE SET
    "actorName" = coalesce(EXCLUDED."actorName", a."actorName"),
    typed = a.typed + EXCLUDED.typed, corrected = a.corrected + EXCLUDED.corrected,
    approved = a.approved + EXCLUDED.approved, "notIn" = a."notIn" + EXCLUDED."notIn",
    returned = a.returned + EXCLUDED.returned, integrated = a.integrated + EXCLUDED.integrated,
    login = a.login OR EXCLUDED.login,
    "firstAt" = least(a."firstAt", EXCLUDED."firstAt"), "lastAt" = greatest(a."lastAt", EXCLUDED."lastAt")`;

// Si la campaña todavía no tiene «desde cuándo se anota», es desde ahora
// ($15). Entrar a EVE otra vez el mismo día no vuelve a escribir.
const RECORD_SQL = `WITH since_new AS (
    INSERT INTO system_settings (id, "activitySince") VALUES (1, $15) ON CONFLICT (id) DO NOTHING RETURNING id
  ), since_set AS (
    UPDATE system_settings SET "activitySince" = $15 WHERE id = 1 AND "activitySince" IS NULL RETURNING id
  )
  INSERT INTO coordinator_activity AS a ${COLUMNS}
  SELECT * FROM unnest($1::varchar[], $2::varchar[], $3::varchar[], $4::text[], $5::varchar[], $6::int[], $7::int[], $8::int[],
                       $9::int[], $10::int[], $11::int[], $12::bool[], $13::timestamptz[], $14::timestamptz[])
  ${ADD}
  WHERE EXCLUDED.typed <> 0 OR EXCLUDED.corrected <> 0 OR EXCLUDED.approved <> 0 OR EXCLUDED."notIn" <> 0
     OR EXCLUDED.returned <> 0 OR EXCLUDED.integrated <> 0 OR (EXCLUDED.login AND NOT a.login)`;

const logger = new Logger('Calendario de actividad');

export async function recordActivity(db: Db, entries: ActivityEntry[], now = new Date()): Promise<void> {
  const rows = mergeEntries(entries).filter((r) => r.login || ACTIVITY_COUNTERS.some((k) => r.counts[k] !== 0));
  if (rows.length === 0) return;
  try {
    await db.query(RECORD_SQL, [
      rows.map((r) => r.day),
      rows.map((r) => r.coordinator),
      rows.map((r) => r.username),
      rows.map((r) => r.name),
      rows.map((r) => r.role),
      ...ACTIVITY_COUNTERS.map((k) => rows.map((r) => r.counts[k])),
      rows.map((r) => r.login),
      rows.map((r) => r.firstAt),
      rows.map((r) => r.lastAt),
      now,
    ]);
  } catch (err) {
    logger.warn(`No se anotó la actividad: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ---- Lo de antes, una sola vez ----

const DAY = (col: string) => `to_char(${col} AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD')`;
const FROM_DRAFTS = `FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId" WHERE s."fromCoordinator" IS NOT NULL`;

// Cada uno: lo que pasó antes de activitySince ($1), sumado por día
const HISTORY_SQL = [
  // Lo que digitó (con la hora del primero y del último)
  `SELECT ${DAY('d."createdAt"')}, s."fromCoordinator", d."enteredBy", max(s."enteredByName"), 'coordinator',
          count(*)::int, 0, 0, 0, 0, 0, false, min(d."createdAt"), max(d."createdAt")
     ${FROM_DRAFTS} AND d."createdAt" < $1 GROUP BY 1, 2, 3`,
  // Lo que corrigió de lo devuelto
  `SELECT ${DAY('d."correctedAt"')}, s."fromCoordinator", d."enteredBy", max(s."enteredByName"), 'coordinator',
          0, count(*)::int, 0, 0, 0, 0, false, NULL::timestamptz, NULL::timestamptz
     ${FROM_DRAFTS} AND d."correctedAt" < $1 GROUP BY 1, 2, 3`,
  // Lo que aprobó o dejó por fuera el verificador
  `SELECT ${DAY('d."verifiedAt"')}, s."fromCoordinator", d."verifiedBy", max(d."verifiedByName"), 'verifier',
          0, 0, (count(*) FILTER (WHERE d."verifyStatus" IN ('ok', 'unlisted')))::int, (count(*) FILTER (WHERE d."verifyStatus" = 'rejected'))::int,
          0, 0, false, NULL::timestamptz, NULL::timestamptz
     ${FROM_DRAFTS} AND d."verifiedAt" < $1 AND d."verifiedBy" IS NOT NULL AND d."verifyStatus" IN ('ok', 'unlisted', 'rejected') GROUP BY 1, 2, 3`,
  // Lo que devolvió (si ya se corrigió, de quién fue se sabe solo por el nombre)
  `SELECT ${DAY('d."returnedAt"')}, s."fromCoordinator",
          coalesce(CASE WHEN d."verifyStatus" = 'returned' THEN d."verifiedBy" END, '~' || coalesce(d."returnedByName", 'verificador')),
          max(d."returnedByName"), 'verifier', 0, 0, 0, 0, count(*)::int, 0, false, NULL::timestamptz, NULL::timestamptz
     ${FROM_DRAFTS} AND d."returnedAt" < $1 GROUP BY 1, 2, 3`,
  // Lo que quedó en la base al integrar
  `SELECT ${DAY('d."updatedAt"')}, s."fromCoordinator", coalesce(s."closedBy", 'admin'), NULL::text, 'admin',
          0, 0, 0, 0, 0, count(*)::int, false, NULL::timestamptz, NULL::timestamptz
     ${FROM_DRAFTS} AND NOT d.pending AND d.result IN ('new', 'existing') AND d."updatedAt" < $1 GROUP BY 1, 2, 3`,
];

// Los plazos de antes no se anotaban: uno aproximado por coordinador, desde
// su primer registro (o desde ahora, si tiene el plazo prendido y no ha
// digitado) hasta su fecha límite, o hasta su último registro si está apagado
const HISTORY_PERIODS_SQL = `INSERT INTO coordinator_digit_periods ("coordinatorCedula", "startedAt", until, "endedAt", inferred)
  SELECT c."personCedula", coalesce(x.first, $1), CASE WHEN c."digitEnabled" THEN c."digitUntil" END,
         CASE WHEN c."digitEnabled" THEN NULL ELSE coalesce(x.last, $1) END, true
    FROM coordinators c
    LEFT JOIN (SELECT s."fromCoordinator" AS cedula, min(d."createdAt") AS first, max(d."createdAt") AS last
                 ${FROM_DRAFTS} AND d."createdAt" < $1 GROUP BY 1) x ON x.cedula = c."personCedula"
   WHERE (c."digitEnabled" OR x.first IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM coordinator_digit_periods p WHERE p."coordinatorCedula" = c."personCedula")`;

export interface Transactional {
  transaction<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

// Devuelve cuántos renglones del calendario se armaron (null: ya estaba hecho)
export async function fillActivityHistory(manager: Db & Transactional, bootAt: Date): Promise<number | null> {
  await manager.query(`INSERT INTO system_settings (id, "activitySince") VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, [bootAt]);
  await manager.query(`UPDATE system_settings SET "activitySince" = $1 WHERE id = 1 AND "activitySince" IS NULL`, [bootAt]);
  return manager.transaction(async (db) => {
    const [setting] = await db.query(`SELECT "activitySince" AS since, "activityFilledAt" AS filled FROM system_settings WHERE id = 1 FOR UPDATE`);
    if (!setting || setting.filled) return null;
    let rows = 0;
    for (const select of HISTORY_SQL) {
      const out = await db.query(`INSERT INTO coordinator_activity AS a ${COLUMNS} ${select} ${ADD} RETURNING a.id`, [setting.since]);
      rows += Array.isArray(out) ? out.length : 0;
    }
    await db.query(HISTORY_PERIODS_SQL, [setting.since]);
    await db.query(`UPDATE system_settings SET "activityFilledAt" = now() WHERE id = 1`);
    return rows;
  });
}

// ---- Los plazos ----

// Después de cambiar el plazo de digitar de unos coordinadores ($1, a las $2):
// si quedó abierto, se alarga (o acorta) el plazo abierto, o empieza uno
// nuevo; si quedó apagado, el abierto termina ahora.
export const SYNC_PERIODS_SQL = `WITH cur AS (
    SELECT "personCedula" AS cedula, ("digitEnabled" AND ("digitUntil" IS NULL OR "digitUntil" > $2)) AS open, "digitUntil" AS until
      FROM coordinators WHERE "personCedula" = ANY($1)
  ), active AS (
    SELECT DISTINCT ON (p."coordinatorCedula") p.id, p."coordinatorCedula" AS cedula
      FROM coordinator_digit_periods p JOIN cur ON cur.cedula = p."coordinatorCedula"
     WHERE p."endedAt" IS NULL AND (p.until IS NULL OR p.until > $2)
     ORDER BY p."coordinatorCedula", p."startedAt" DESC, p.id DESC
  ), extended AS (
    UPDATE coordinator_digit_periods p SET until = cur.until FROM active, cur
     WHERE p.id = active.id AND cur.cedula = active.cedula AND cur.open RETURNING p.id
  ), stopped AS (
    UPDATE coordinator_digit_periods p SET "endedAt" = $2 FROM active, cur
     WHERE p.id = active.id AND cur.cedula = active.cedula AND NOT cur.open RETURNING p.id
  )
  INSERT INTO coordinator_digit_periods ("coordinatorCedula", "startedAt", until, inferred)
  SELECT cur.cedula, $2, cur.until, false FROM cur
   WHERE cur.open AND NOT EXISTS (SELECT 1 FROM active WHERE active.cedula = cur.cedula)`;

export interface PeriodRow {
  id: number;
  startedAt: Date | string;
  until: Date | string | null;
  endedAt: Date | string | null;
  inferred: boolean;
}

export interface Plazo {
  id: number;
  // Primer y último día, en Colombia (to null: sin fecha límite y abierto)
  from: string;
  to: string | null;
  open: boolean;
  inferred: boolean;
}

// Cada plazo con sus días: termina en la fecha límite o cuando lo apagaron, lo que pase primero
export function plazoList(periods: PeriodRow[], now = new Date()): Plazo[] {
  return periods
    .map((p) => {
      const ends = [p.until, p.endedAt].filter(Boolean).map((v) => new Date(v as string).getTime());
      const end = ends.length ? Math.min(...ends) : null;
      const open = end === null || end > now.getTime();
      return {
        id: p.id,
        from: colombiaDay(new Date(p.startedAt)),
        to: end === null ? null : colombiaDay(new Date(Math.max(end - 1, new Date(p.startedAt).getTime()))),
        open,
        inferred: !!p.inferred,
      };
    })
    .sort((a, b) => a.from.localeCompare(b.from) || a.id - b.id);
}

// ---- Lo que se le entrega a la pantalla ----

export interface ActivityDbRow {
  day: string;
  role: string;
  username: string;
  name: string | null;
  typed: number;
  corrected: number;
  approved: number;
  notIn: number;
  returned: number;
  integrated: number;
  login: boolean;
  firstAt: Date | string | null;
  lastAt: Date | string | null;
}

export interface ActivityDay {
  day: string;
  typed: number;
  corrected: number;
  login: boolean;
  firstAt: string | null;
  lastAt: string | null;
  approved: number;
  notIn: number;
  returned: number;
  integrated: number;
  verifiers: Array<{ name: string; approved: number; notIn: number; returned: number }>;
  admins: Array<{ name: string; integrated: number }>;
  // Lo de cada ayudante (ya va sumado en typed y corrected)
  helpers: Array<{ name: string; typed: number; corrected: number }>;
  // Lo de cada líder que digitó su propia gente (punto 91; también va sumado en typed y corrected)
  leaders: Array<{ name: string; typed: number; corrected: number }>;
}

const iso = (v: Date | string | null) => (v ? new Date(v).toISOString() : null);
const pos = (v: unknown) => Math.max(0, Number(v) || 0);

// Un día por fecha, con lo del coordinador, lo de cada verificador y lo de
// cada admin (los verificadores se juntan por nombre: lo de antes del
// calendario a veces solo sabe el nombre)
export function assembleDays(rows: ActivityDbRow[]): ActivityDay[] {
  const days = new Map<string, ActivityDay>();
  for (const r of rows) {
    const d = days.get(r.day) ?? {
      day: r.day,
      typed: 0,
      corrected: 0,
      login: false,
      firstAt: null,
      lastAt: null,
      approved: 0,
      notIn: 0,
      returned: 0,
      integrated: 0,
      verifiers: [],
      admins: [],
      helpers: [],
      leaders: [],
    };
    const name = (r.name ?? '').trim() || (r.username.startsWith('~') ? r.username.slice(1) : r.username);
    if (r.role === 'helper' || r.role === 'leader') {
      const list = r.role === 'leader' ? d.leaders : d.helpers;
      const h = list.find((x) => x.name === name) ?? (list.push({ name, typed: 0, corrected: 0 }), list[list.length - 1]);
      h.typed += pos(r.typed);
      h.corrected += pos(r.corrected);
      d.typed += pos(r.typed);
      d.corrected += pos(r.corrected);
      const first = iso(r.firstAt);
      const last = iso(r.lastAt);
      if (first && (!d.firstAt || first < d.firstAt)) d.firstAt = first;
      if (last && (!d.lastAt || last > d.lastAt)) d.lastAt = last;
    } else if (r.role === 'coordinator') {
      d.typed += pos(r.typed);
      d.corrected += pos(r.corrected);
      d.login = d.login || !!r.login || pos(r.typed) > 0 || pos(r.corrected) > 0;
      const first = iso(r.firstAt);
      const last = iso(r.lastAt);
      if (first && (!d.firstAt || first < d.firstAt)) d.firstAt = first;
      if (last && (!d.lastAt || last > d.lastAt)) d.lastAt = last;
    } else if (r.role === 'verifier') {
      const v = d.verifiers.find((x) => x.name === name) ?? (d.verifiers.push({ name, approved: 0, notIn: 0, returned: 0 }), d.verifiers[d.verifiers.length - 1]);
      v.approved += pos(r.approved);
      v.notIn += pos(r.notIn);
      v.returned += pos(r.returned);
      d.approved += pos(r.approved);
      d.notIn += pos(r.notIn);
      d.returned += pos(r.returned);
    } else if (r.role === 'admin') {
      const a = d.admins.find((x) => x.name === name) ?? (d.admins.push({ name, integrated: 0 }), d.admins[d.admins.length - 1]);
      a.integrated += pos(r.integrated);
      d.integrated += pos(r.integrated);
    }
    days.set(r.day, d);
  }
  return [...days.values()]
    .map((d) => ({
      ...d,
      verifiers: d.verifiers.filter((v) => v.approved || v.notIn || v.returned),
      admins: d.admins.filter((a) => a.integrated),
      helpers: d.helpers.filter((h) => h.typed || h.corrected),
      leaders: d.leaders.filter((h) => h.typed || h.corrected),
    }))
    .filter((d) => d.typed || d.corrected || d.login || d.approved || d.notIn || d.returned || d.integrated)
    .sort((a, b) => a.day.localeCompare(b.day));
}

// Los verificadores que ha tenido, el más reciente primero (para «antes Ana»).
// El admin no cuenta: él verifica cuando quiere, no es «su verificador».
export function verifierHistory(days: ActivityDay[]): string[] {
  const last = new Map<string, string>();
  for (const d of days) {
    for (const v of d.verifiers) {
      if (v.name === ADMIN_VERIFIER_NAME) continue;
      if (!last.has(v.name) || d.day > last.get(v.name)!) last.set(v.name, d.day);
    }
  }
  return [...last.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([name]) => name);
}
