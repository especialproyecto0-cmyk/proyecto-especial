import { Logger } from '@nestjs/common';
import { colombiaDay } from './digitizer-sheets.rules.js';
import type { Db } from './coordinator-activity.js';

// El calendario de actividad de un digitador (Cargas › Digitadores › Equipo ›
// 📅): lo que digitó cada día (afiliados, líderes, coordinadores), lo que
// quedó en la base y los cruces, lo que verificó de sus coordinadores, los
// días que lo frenó el límite de velocidad, los días que entró a EVE y los
// plazos de su cuenta.
//
// Lo que digita ya queda guardado con su fecha en cada registro (planillas,
// afiliados, líderes, coordinadores), así que se cuenta de ahí al pedirlo, y
// sirve también para lo de antes. Lo que verificó viene del calendario de
// los coordinadores (coordinator_activity). Solo se anotan aparte los días que
// entra (login_days) y los plazos (digitizer_periods).

// La hora en que se registró (registeredAt se guarda sin zona)
export const REGISTERED_INSTANT = (alias: string) => `(${alias}."registeredAt" AT TIME ZONE current_setting('TimeZone'))`;

// Un afiliado que entró al integrar una planilla suya (modo planilla): para
// contar lo que digitó se usa la fila de la planilla (con la hora en que lo
// digitó), no la del afiliado (que tiene la hora en que se integró).
export const FROM_SHEET = (alias: string, schema = '') =>
  `EXISTS (SELECT 1 FROM ${schema}digitizer_drafts d WHERE d."personCedula" = ${alias}."personCedula" AND d."enteredBy" = ${alias}."enteredBy" AND d.result = 'new')`;

const DAY = (col: string) => `to_char(${col} AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD')`;

const logger = new Logger('Calendario de actividad');

// ---- Los días que entra ----

export async function recordLoginDay(db: Db, username: string, now = new Date()): Promise<void> {
  try {
    await db.query(`INSERT INTO login_days (username, day) VALUES ($1, $2) ON CONFLICT (username, day) DO NOTHING`, [username, colombiaDay(now)]);
  } catch (err) {
    logger.warn(`No se anotó el día que entró: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ---- Los plazos de su cuenta ----

// Todos los digitadores de la campaña ($1: ahora). Si su cuenta quedó abierta
// (no suspendida y sin vencer), se alarga (o acorta) el plazo abierto o
// empieza uno nuevo; si quedó cerrada, el abierto termina ahora. El que no
// tiene ninguno todavía arranca con uno aproximado desde lo primero que hizo.
export const SYNC_DIGITIZER_PERIODS_SQL = `WITH cur AS (
    SELECT u.username, (u."suspendedAt" IS NULL AND (u."accessUntil" IS NULL OR u."accessUntil" > $1)) AS open, u."accessUntil" AS until
      FROM users u WHERE u.role = 'digitador'
  ), known AS (
    SELECT DISTINCT p.username FROM digitizer_periods p JOIN cur ON cur.username = p.username
  ), active AS (
    SELECT DISTINCT ON (p.username) p.id, p.username
      FROM digitizer_periods p JOIN cur ON cur.username = p.username
     WHERE p."endedAt" IS NULL AND (p.until IS NULL OR p.until > $1)
     ORDER BY p.username, p."startedAt" DESC, p.id DESC
  ), extended AS (
    UPDATE digitizer_periods p SET until = cur.until FROM active, cur
     WHERE p.id = active.id AND cur.username = active.username AND cur.open AND p.until IS DISTINCT FROM cur.until RETURNING p.id
  ), stopped AS (
    UPDATE digitizer_periods p SET "endedAt" = $1 FROM active, cur
     WHERE p.id = active.id AND cur.username = active.username AND NOT cur.open RETURNING p.id
  ), fresh AS (
    SELECT cur.username, cur.open, cur.until, x.first, x.last
      FROM cur
      LEFT JOIN LATERAL (
        SELECT min(t.at) AS first, max(t.at) AS last FROM (
          SELECT d."createdAt" AS at FROM digitizer_drafts d WHERE d."enteredBy" = cur.username
          UNION ALL SELECT ${REGISTERED_INSTANT('a')} FROM affiliates a WHERE a."enteredBy" = cur.username
          UNION ALL SELECT ${REGISTERED_INSTANT('l')} FROM leaders l WHERE l."enteredBy" = cur.username
          UNION ALL SELECT ${REGISTERED_INSTANT('c')} FROM coordinators c WHERE c."enteredBy" = cur.username
          UNION ALL SELECT (ca.day || ' 12:00')::timestamp AT TIME ZONE 'America/Bogota' FROM coordinator_activity ca
                     WHERE ca."actorUsername" = cur.username AND ca."actorRole" = 'verifier'
          UNION ALL SELECT (cv.day || ' 12:00')::timestamp AT TIME ZONE 'America/Bogota' FROM campaign_verify_activity cv
                     WHERE cv.username = cur.username
        ) t
      ) x ON true
     WHERE NOT EXISTS (SELECT 1 FROM known WHERE known.username = cur.username)
  )
  INSERT INTO digitizer_periods (username, "startedAt", until, "endedAt", inferred)
  SELECT cur.username, $1, cur.until, NULL, false FROM cur
   WHERE cur.open AND EXISTS (SELECT 1 FROM known WHERE known.username = cur.username)
     AND NOT EXISTS (SELECT 1 FROM active WHERE active.username = cur.username)
  UNION ALL
  SELECT f.username, coalesce(f.first, $1), f.until, CASE WHEN f.open THEN NULL ELSE coalesce(f.last, $1) END, f.first IS NOT NULL
    FROM fresh f WHERE f.open OR f.first IS NOT NULL`;

export async function syncDigitizerPeriods(db: Db, now = new Date()): Promise<void> {
  try {
    await db.query(SYNC_DIGITIZER_PERIODS_SQL, [now]);
  } catch (err) {
    logger.warn(`No se anotó el plazo del digitador: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ---- Lo de cada día ($1: su usuario) ----

const OWN_SHEET = `FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId" WHERE d."enteredBy" = $1 AND s."fromCoordinator" IS NULL`;

export const DIGITIZER_DAYS_SQL = `SELECT x.day, x.kind, x.coordinator, x.a::int AS a, x.b::int AS b, x.c::int AS c, x.first, x.last FROM (
    -- Afiliados en sus planillas (con la hora en que los digitó)
    SELECT ${DAY('d."createdAt"')} AS day, 'affiliates' AS kind, NULL::text AS coordinator, count(*) AS a, 0 AS b, 0 AS c,
           min(d."createdAt") AS first, max(d."createdAt") AS last
      ${OWN_SHEET} GROUP BY 1
    UNION ALL
    -- Afiliados directo a la base (sin planilla)
    SELECT ${DAY(REGISTERED_INSTANT('a'))}, 'affiliatesDirect', NULL, count(*), 0, 0, min(${REGISTERED_INSTANT('a')}), max(${REGISTERED_INSTANT('a')})
      FROM affiliates a WHERE a."enteredBy" = $1 AND NOT ${FROM_SHEET('a')} GROUP BY 1
    UNION ALL
    SELECT ${DAY(REGISTERED_INSTANT('l'))}, 'leaders', NULL, count(*), 0, 0, min(${REGISTERED_INSTANT('l')}), max(${REGISTERED_INSTANT('l')})
      FROM leaders l WHERE l."enteredBy" = $1 GROUP BY 1
    UNION ALL
    SELECT ${DAY(REGISTERED_INSTANT('c'))}, 'coordinators', NULL, count(*), 0, 0, min(${REGISTERED_INSTANT('c')}), max(${REGISTERED_INSTANT('c')})
      FROM coordinators c WHERE c."enteredBy" = $1 GROUP BY 1
    UNION ALL
    -- Lo que el admin integró de sus planillas: a la base (a) o cruce (b)
    SELECT ${DAY('d."updatedAt"')}, 'integrated', NULL, count(*) FILTER (WHERE d.result IN ('new', 'existing')), count(*) FILTER (WHERE d.result = 'cross'), 0,
           NULL::timestamptz, NULL::timestamptz
      ${OWN_SHEET} AND NOT d.pending AND d.result IN ('new', 'existing', 'cross') GROUP BY 1
    UNION ALL
    -- Lo que verificó de cada coordinador
    SELECT ca.day, 'verified', ca."coordinatorCedula", sum(ca.approved), sum(ca."notIn"), sum(ca.returned), NULL, NULL
      FROM coordinator_activity ca WHERE ca."actorUsername" = $1 AND ca."actorRole" = 'verifier' GROUP BY 1, 3
    UNION ALL
    -- Lo que verificó de otra campaña antes de integrarla (ver campaign-verify)
    SELECT cv.day, 'verifiedCampaign', 'campaign:' || cv."sourceId", sum(cv.approved), sum(cv."notIn"), sum(cv.returned), NULL, NULL
      FROM campaign_verify_activity cv WHERE cv.username = $1 GROUP BY 1, 3
    UNION ALL
    -- Los frenos por consultar cédulas más rápido de lo normal
    SELECT ${DAY('al.at')}, 'alerts', NULL, count(*), 0, 0, NULL, NULL FROM digitizer_alerts al WHERE al.username = $1 GROUP BY 1
    UNION ALL
    SELECT ld.day, 'login', NULL, 1, 0, 0, NULL, NULL FROM login_days ld WHERE ld.username = $1
  ) x ORDER BY x.day`;

// «Ver los N»: lo que digitó un día ($2), de a 100 ($3), con en qué va cada uno
const PERSON = (alias: string) => `JOIN persons p ON p.cedula = ${alias}."personCedula"`;
export const DIGITIZER_TYPED_SQL = (count: boolean) => `SELECT ${count ? 'count(*)::int AS total' : '*'} FROM (
    SELECT d."personCedula" AS cedula, d."firstName", d."lastName", 'affiliate' AS kind, d."createdAt" AS at,
           CASE WHEN d.pending THEN 'waiting' WHEN d.result IN ('new', 'existing') THEN 'in-base' WHEN d.result = 'cross' THEN 'cross' ELSE 'not-in' END AS state
      ${OWN_SHEET} AND s.day = $2
    UNION ALL
    SELECT a."personCedula", p."firstName", p."lastName", 'affiliate', ${REGISTERED_INSTANT('a')}, 'in-base'
      FROM affiliates a ${PERSON('a')} WHERE a."enteredBy" = $1 AND NOT ${FROM_SHEET('a')} AND ${DAY(REGISTERED_INSTANT('a'))} = $2
    UNION ALL
    SELECT l."personCedula", p."firstName", p."lastName", 'leader', ${REGISTERED_INSTANT('l')}, 'in-base'
      FROM leaders l ${PERSON('l')} WHERE l."enteredBy" = $1 AND ${DAY(REGISTERED_INSTANT('l'))} = $2
    UNION ALL
    SELECT c."personCedula", p."firstName", p."lastName", 'coordinator', ${REGISTERED_INSTANT('c')}, 'in-base'
      FROM coordinators c ${PERSON('c')} WHERE c."enteredBy" = $1 AND ${DAY(REGISTERED_INSTANT('c'))} = $2
  ) x${count ? '' : ' ORDER BY x.at, x.cedula LIMIT 100 OFFSET $3'}`;

export interface DigitizerDayRow {
  day: string;
  kind: string;
  coordinator: string | null;
  a: number;
  b: number;
  c: number;
  first: Date | string | null;
  last: Date | string | null;
}

export interface DigitizerDay {
  day: string;
  // Lo que digitó (affiliates incluye los de planilla y los directos)
  typed: number;
  affiliates: number;
  leaders: number;
  coordinators: number;
  firstAt: string | null;
  lastAt: string | null;
  // Quedó en la base: lo directo el día que lo digitó, lo de planilla el día que se integró
  inBase: number;
  // De planilla: integrado y cruces (ya eran de otro líder)
  integrated: number;
  crossed: number;
  // Lo que verificó, en total y por coordinador (o por campaña: lo de otra
  // campaña antes de integrarla, con campaign y sourceId); otherCampaign: de eso, cuánto
  approved: number;
  notIn: number;
  returned: number;
  otherCampaign: number;
  byCoordinator: Array<{ cedula: string; name: string; approved: number; notIn: number; returned: number; campaign?: boolean; sourceId?: number }>;
  alerts: number;
  login: boolean;
}

const iso = (v: Date | string | null) => (v ? new Date(v).toISOString() : null);
const pos = (v: unknown) => Math.max(0, Number(v) || 0);

export function assembleDigitizerDays(rows: DigitizerDayRow[], coordinatorNames: Map<string, string> = new Map()): DigitizerDay[] {
  const days = new Map<string, DigitizerDay>();
  for (const r of rows) {
    const d = days.get(r.day) ?? {
      day: r.day,
      typed: 0,
      affiliates: 0,
      leaders: 0,
      coordinators: 0,
      firstAt: null,
      lastAt: null,
      inBase: 0,
      integrated: 0,
      crossed: 0,
      approved: 0,
      notIn: 0,
      returned: 0,
      otherCampaign: 0,
      byCoordinator: [],
      alerts: 0,
      login: false,
    };
    const n = pos(r.a);
    if (r.kind === 'affiliates' || r.kind === 'affiliatesDirect' || r.kind === 'leaders' || r.kind === 'coordinators') {
      d.typed += n;
      if (r.kind === 'leaders') d.leaders += n;
      else if (r.kind === 'coordinators') d.coordinators += n;
      else d.affiliates += n;
      // Lo que no va por planilla entra a la base de una vez
      if (r.kind !== 'affiliates') d.inBase += n;
      const first = iso(r.first);
      const last = iso(r.last);
      if (first && (!d.firstAt || first < d.firstAt)) d.firstAt = first;
      if (last && (!d.lastAt || last > d.lastAt)) d.lastAt = last;
    } else if (r.kind === 'integrated') {
      d.integrated += n;
      d.inBase += n;
      d.crossed += pos(r.b);
    } else if (r.kind === 'verified' && r.coordinator) {
      const v = { cedula: r.coordinator, name: coordinatorNames.get(r.coordinator) ?? r.coordinator, approved: n, notIn: pos(r.b), returned: pos(r.c) };
      if (v.approved || v.notIn || v.returned) {
        d.byCoordinator.push(v);
        d.approved += v.approved;
        d.notIn += v.notIn;
        d.returned += v.returned;
      }
    } else if (r.kind === 'verifiedCampaign' && r.coordinator) {
      const sourceId = Number(String(r.coordinator).replace('campaign:', ''));
      const v = { cedula: r.coordinator, name: coordinatorNames.get(r.coordinator) ?? 'otra campaña', approved: n, notIn: pos(r.b), returned: pos(r.c), campaign: true, sourceId };
      if (v.approved || v.notIn || v.returned) {
        d.byCoordinator.push(v);
        d.approved += v.approved;
        d.notIn += v.notIn;
        d.returned += v.returned;
        d.otherCampaign += v.approved + v.notIn + v.returned;
      }
    } else if (r.kind === 'alerts') d.alerts += n;
    else if (r.kind === 'login') d.login = true;
    days.set(r.day, d);
  }
  return [...days.values()]
    .map((d) => ({ ...d, login: d.login || d.typed > 0 || d.approved + d.notIn + d.returned > 0 }))
    .filter((d) => d.typed || d.inBase || d.crossed || d.login || d.alerts)
    .sort((a, b) => a.day.localeCompare(b.day));
}
