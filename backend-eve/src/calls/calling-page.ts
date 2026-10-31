// Panel del Llamador por páginas (GET /calls/affiliates/page). Antes bajaba
// GET /calls/affiliates entero — 40 mil afiliados ≈ 20 MB — para buscar en el
// teléfono. Ahora la base de datos busca y filtra, y llega una página.
//
// Funciones puras (sin base de datos) para poder probar las reglas solas.
import { CALL_RESULTS } from './call-log.entity.js';
import { canUseSearchIndex, likePattern, personSearchCondition } from '../people/person-search.js';

export interface CallingPageQuery {
  search: string;
  status: string | null; // 'sin_llamar' o un resultado de llamada
  coordinatorCedula: string | null;
  leaderCedula: string | null;
  limit: number;
  offset: number;
}

export const CALLING_PAGE_SIZE = 40;
const MAX_LIMIT = 200;

const clean = (v: unknown) => (typeof v === 'string' && v.trim() && v.trim() !== 'todos' ? v.trim() : null);
const toInt = (v: unknown, fallback: number) => {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
};

export function parseCallingPageQuery(raw: Record<string, unknown>): CallingPageQuery {
  const status = clean(raw.status);
  return {
    search: typeof raw.search === 'string' ? raw.search.trim() : '',
    status: status === 'sin_llamar' || (status && (CALL_RESULTS as string[]).includes(status)) ? status : null,
    coordinatorCedula: clean(raw.coordinatorCedula),
    leaderCedula: clean(raw.leaderCedula),
    limit: Math.min(Math.max(toInt(raw.limit, CALLING_PAGE_SIZE), 1), MAX_LIMIT),
    offset: Math.max(toInt(raw.offset, 0), 0),
  };
}

// Afiliados que le tocan a un Llamador (ver call-assignment.entity.ts): los de
// los líderes de sus Coordinadores asignados, más los de sus líderes sueltos.
// Sin asignaciones no queda ninguno. param es el $n con la cédula del Llamador.
export function callerScopeSql(param: string): string {
  return `a."leaderCedula" IN (
    SELECT sl."personCedula" FROM leaders sl
      JOIN call_assignments sca ON sca."coordinatorCedula" = sl."coordinatorCedula"
     WHERE sca."callerCedula" = ${param}
    UNION
    SELECT sca2."leaderCedula" FROM call_assignments sca2
     WHERE sca2."callerCedula" = ${param} AND sca2."leaderCedula" IS NOT NULL)`;
}

// El WHERE con sus parámetros ($1, $2...) — mismas reglas que tenía el filtro
// del navegador: nombre, cédula, celular o barrio; estado de la última
// llamada ("sin llamar" = nunca lo han llamado); coordinador; líder. Con
// callerCedula (un Llamador), solo lo que le asignaron.
// indexed: con el índice de búsqueda (ver person-search.ts).
export function callingWhere(
  q: CallingPageQuery,
  callerCedula: string | null = null,
  indexed = canUseSearchIndex(q.search),
): { sql: string; params: string[] } {
  const conditions: string[] = [];
  const params: string[] = [];
  const add = (value: string) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (q.search) {
    const like = add(likePattern(q.search));
    conditions.push(
      indexed
        ? personSearchCondition('p', like)
        : `((p."firstName" || ' ' || p."lastName") ILIKE ${like} OR a."personCedula" ILIKE ${like} OR coalesce(p.phone, '') ILIKE ${like} OR coalesce(p.neighborhood, '') ILIKE ${like})`,
    );
  }
  if (q.status === 'sin_llamar') conditions.push('lc.result IS NULL');
  else if (q.status) conditions.push(`lc.result = ${add(q.status)}`);
  if (q.coordinatorCedula) conditions.push(`l."coordinatorCedula" = ${add(q.coordinatorCedula)}`);
  if (q.leaderCedula) conditions.push(`a."leaderCedula" = ${add(q.leaderCedula)}`);
  if (callerCedula) conditions.push(callerScopeSql(add(callerCedula)));
  return { sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

// Última llamada de cada afiliado (si tiene), por afiliado — un índice en
// call_logs.personCedula la hace barata.
export const CALLING_FROM = `
  FROM affiliates a
  JOIN persons p ON p.cedula = a."personCedula"
  LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
  LEFT JOIN persons lp ON lp.cedula = l."personCedula"
  LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
  LEFT JOIN LATERAL (
    SELECT cl.result, cl."calledAt", cr."firstName" AS "callerFirstName", cr."lastName" AS "callerLastName"
      FROM call_logs cl
      JOIN persons cr ON cr.cedula = cl."callerCedula"
     WHERE cl."personCedula" = a."personCedula"
     ORDER BY cl."calledAt" DESC
     LIMIT 1
  ) lc ON true
`;

// Lo mismo sin la última llamada (para contar cuando no se filtra por ella)
export const CALLING_COUNT_FROM = `
  FROM affiliates a
  JOIN persons p ON p.cedula = a."personCedula"
  LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
`;

export interface CallingRow {
  personCedula: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  address: string | null;
  neighborhood: string | null;
  leaderCedula: string;
  leaderFirstName: string | null;
  leaderLastName: string | null;
  coordinatorCedula: string | null;
  coordinatorFirstName: string | null;
  coordinatorLastName: string | null;
  result: string | null;
  calledAt: Date | null;
  callerFirstName: string | null;
  callerLastName: string | null;
}

const name = (first: string | null, last: string | null) => (first ? `${first} ${last ?? ''}`.trim() : 'Sin asignar');

// Misma forma que GET /calls/affiliates, para que la pantalla no cambie.
export function toCallingAffiliate(r: CallingRow) {
  return {
    personCedula: r.personCedula,
    person: { cedula: r.personCedula, firstName: r.firstName, lastName: r.lastName, phone: r.phone, address: r.address, neighborhood: r.neighborhood },
    leaderCedula: r.leaderCedula,
    leaderName: name(r.leaderFirstName, r.leaderLastName),
    coordinatorCedula: r.coordinatorCedula,
    coordinatorName: name(r.coordinatorFirstName, r.coordinatorLastName),
    lastCall: r.result ? { result: r.result, calledAt: r.calledAt, callerName: `${r.callerFirstName ?? ''} ${r.callerLastName ?? ''}`.trim() } : null,
  };
}
