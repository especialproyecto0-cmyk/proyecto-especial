// Historial de llamadas del Admin y del Supervisor, por páginas (docs/contexto.md, punto 58).
// Antes GET /calls traía todas las llamadas con su afiliado, líder y coordinador (71 mil en la
// base de carga: 13 s y 28 MB al abrirse) y el navegador filtraba. Con 30 llamadores durante
// 8 meses serían cientos de miles. Ahora la base filtra, ordena y cuenta, y llega una página.
//
// Funciones puras (sin base de datos) para poder probar las reglas solas.
import { CALL_RESULTS, CALL_RESULT_LABELS, type CallResult } from './call-log.entity.js';
import { likePattern, personSearchCondition } from '../people/person-search.js';

export interface CallsHistoryQuery {
  search: string;
  result: CallResult | null;
  callerCedula: string | null;
  coordinatorCedula: string | null;
  leaderCedula: string | null;
  // AAAA-MM-DD, días de Colombia
  dateFrom: string | null;
  dateTo: string | null;
  limit: number;
  offset: number;
}

export const HISTORY_PAGE = 50;
const MAX_LIMIT = 200;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const clean = (v: unknown) => (typeof v === 'string' && v.trim() && v.trim() !== 'todos' ? v.trim().slice(0, 40) : null);
const toInt = (v: unknown, fallback: number) => {
  const n = typeof v === 'number' ? Math.trunc(v) : Number.parseInt(typeof v === 'string' ? v : '', 10);
  return Number.isFinite(n) ? n : fallback;
};
const day = (v: unknown) => {
  const text = clean(v);
  return text && DAY.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) ? text : null;
};

export function parseCallsHistoryQuery(raw: Record<string, unknown>): CallsHistoryQuery {
  const result = clean(raw.result);
  return {
    search: typeof raw.search === 'string' ? raw.search.trim().slice(0, 100) : '',
    result: result && (CALL_RESULTS as string[]).includes(result) ? (result as CallResult) : null,
    callerCedula: clean(raw.callerCedula),
    coordinatorCedula: clean(raw.coordinatorCedula),
    leaderCedula: clean(raw.leaderCedula),
    dateFrom: day(raw.dateFrom),
    dateTo: day(raw.dateTo),
    limit: Math.min(Math.max(toInt(raw.limit, HISTORY_PAGE), 1), MAX_LIMIT),
    offset: Math.max(toInt(raw.offset, 0), 0),
  };
}

export function hasHistoryFilters(q: CallsHistoryQuery): boolean {
  return !!(q.search || q.result || q.callerCedula || q.coordinatorCedula || q.leaderCedula || q.dateFrom || q.dateTo);
}

// El WHERE con sus parámetros ($1, $2...). Las mismas reglas que tenía el filtro del
// navegador: nombre o cédula (con el índice de búsqueda, también el celular), resultado,
// quién llamó, coordinador y líder del afiliado, y desde / hasta (días de Colombia; antes
// se cortaba en el día de Londres y las llamadas de la noche caían en el día siguiente).
// Las personas de un coordinador, un líder o lo buscado se buscan aparte (IN): la base las
// encuentra con sus índices y después trae las llamadas de esas personas.
// indexed: con el índice de búsqueda (ver person-search.ts).
export function callsHistoryWhere(q: CallsHistoryQuery, indexed: boolean, firstParam = 1): { sql: string; params: string[] } {
  const conditions: string[] = [];
  const params: string[] = [];
  const add = (value: string) => {
    params.push(value);
    return `$${firstParam + params.length - 1}`;
  };
  if (q.search) {
    const like = add(likePattern(q.search));
    conditions.push(
      `c."personCedula" IN (SELECT sp.cedula FROM persons sp WHERE ${
        indexed ? personSearchCondition('sp', like) : `((sp."firstName" || ' ' || sp."lastName") ILIKE ${like} OR sp.cedula ILIKE ${like})`
      })`,
    );
  }
  if (q.result) conditions.push(`c.result = ${add(q.result)}`);
  if (q.callerCedula) conditions.push(`c."callerCedula" = ${add(q.callerCedula)}`);
  if (q.coordinatorCedula)
    conditions.push(
      `c."personCedula" IN (SELECT sa."personCedula" FROM affiliates sa JOIN leaders sl ON sl."personCedula" = sa."leaderCedula" WHERE sl."coordinatorCedula" = ${add(q.coordinatorCedula)})`,
    );
  if (q.leaderCedula) conditions.push(`c."personCedula" IN (SELECT sa2."personCedula" FROM affiliates sa2 WHERE sa2."leaderCedula" = ${add(q.leaderCedula)})`);
  // calledAt guarda la hora sin zona (la de la base): el día de Colombia se pasa a esa hora
  if (q.dateFrom) conditions.push(`c."calledAt" >= ((${add(q.dateFrom)}::date)::timestamp AT TIME ZONE 'America/Bogota') AT TIME ZONE current_setting('TimeZone')`);
  if (q.dateTo) conditions.push(`c."calledAt" < ((${add(q.dateTo)}::date + 1)::timestamp AT TIME ZONE 'America/Bogota') AT TIME ZONE current_setting('TimeZone')`);
  return { sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

// Cada llamada con su afiliado, quién llamó y el líder y coordinador de ese afiliado (hoy)
export const HISTORY_SELECT = `
  SELECT c.id, c."personCedula", c.result, c.note, c."callbackAt", c."calledAt", c."callerCedula",
         p."firstName", p."lastName", p.phone,
         cr."firstName" AS "callerFirstName", cr."lastName" AS "callerLastName",
         a."personCedula" IS NOT NULL AS "isAffiliate", a."leaderCedula",
         lp."firstName" AS "leaderFirstName", lp."lastName" AS "leaderLastName",
         l."coordinatorCedula", cp."firstName" AS "coordinatorFirstName", cp."lastName" AS "coordinatorLastName"
    FROM call_logs c
    LEFT JOIN persons p ON p.cedula = c."personCedula"
    LEFT JOIN persons cr ON cr.cedula = c."callerCedula"
    LEFT JOIN affiliates a ON a."personCedula" = c."personCedula"
    LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
    LEFT JOIN persons lp ON lp.cedula = l."personCedula"
    LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"`;

// Las más nuevas primero (el índice call_logs_called_at, ver person-search.ts)
export const HISTORY_ORDER = 'ORDER BY c."calledAt" DESC, c.id DESC';

export interface HistoryRow {
  id: number;
  personCedula: string;
  result: CallResult;
  note: string | null;
  callbackAt: Date | null;
  calledAt: Date;
  callerCedula: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  callerFirstName: string | null;
  callerLastName: string | null;
  isAffiliate: boolean;
  leaderCedula: string | null;
  leaderFirstName: string | null;
  leaderLastName: string | null;
  coordinatorCedula: string | null;
  coordinatorFirstName: string | null;
  coordinatorLastName: string | null;
}

const fullName = (first: string | null, last: string | null) => (first !== null ? `${first} ${last ?? ''}`.trim() : 'Sin asignar');

// Misma forma que tenía cada llamada de GET /calls, para que la pantalla no cambie
export function toHistoryCall(r: HistoryRow) {
  return {
    id: r.id,
    personCedula: r.personCedula,
    affiliateName: fullName(r.firstName, r.lastName),
    affiliatePhone: r.phone ?? null,
    result: r.result,
    note: r.note,
    callbackAt: r.callbackAt,
    calledAt: r.calledAt,
    callerName: fullName(r.callerFirstName, r.callerLastName),
    callerCedula: r.callerCedula,
    leaderCedula: r.isAffiliate ? r.leaderCedula : null,
    leaderName: r.isAffiliate ? fullName(r.leaderFirstName, r.leaderLastName) : null,
    coordinatorCedula: r.isAffiliate ? (r.coordinatorCedula ?? null) : null,
    coordinatorName: r.isAffiliate ? fullName(r.coordinatorFirstName, r.coordinatorLastName) : null,
  };
}

// Una fila del Excel: las mismas columnas que armaba el navegador
export const HISTORY_EXCEL_COLUMNS = [
  { title: 'CEDULA', width: 14 },
  { title: 'NOMBRE', width: 30 },
  { title: 'TELEFONO', width: 14 },
  { title: 'RESULTADO', width: 24 },
  { title: 'NOTA', width: 40 },
  { title: 'FECHA', width: 20 },
  { title: 'LLAMADO_POR', width: 26 },
  { title: 'LIDER', width: 26 },
  { title: 'COORDINADOR', width: 26 },
];

// Uno solo para todas las filas: crearlo en cada una tomaba 60 µs (con un millón de
// llamadas, un minuto del servidor); reusarlo, 2 µs
const WHEN = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const when = (d: Date) => WHEN.format(new Date(d));

export function toHistoryExcelRow(r: HistoryRow) {
  const c = toHistoryCall(r);
  return {
    CEDULA: c.personCedula,
    NOMBRE: c.affiliateName,
    TELEFONO: c.affiliatePhone ?? '',
    RESULTADO: CALL_RESULT_LABELS[c.result] ?? c.result,
    NOTA: c.note ?? '',
    FECHA: when(c.calledAt),
    LLAMADO_POR: c.callerName,
    LIDER: c.leaderName ?? '',
    COORDINADOR: c.coordinatorName ?? '',
  };
}
