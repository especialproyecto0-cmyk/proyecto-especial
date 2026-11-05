// Afiliados por páginas para Organización (GET /affiliates/page). Antes la
// pantalla bajaba GET /affiliates entero — con 40 mil afiliados eran ~70 MB
// (4 MB comprimidos) y 15 s en un celular — para luego mostrar 200 filas.
// Ahora la búsqueda, los filtros y el orden los hace la base de datos, y al
// teléfono solo llega la página que se ve.
//
// Funciones puras (sin base de datos) para poder probar las reglas solas.

import { personNameOrder } from '../people/person-search.js';

export type AffiliateSortField = 'name' | 'cedula' | 'leader' | 'status';

export interface AffiliatePageQuery {
  search: string;
  leaderCedula: string | null;
  photoStatus: string | null;
  sort: AffiliateSortField;
  dir: 'ASC' | 'DESC';
  limit: number;
  offset: number;
}

export const DEFAULT_PAGE_SIZE = 200;
export const MAX_PAGE_SIZE = 500;
const PHOTO_STATUSES = ['pending', 'uploaded', 'approved', 'rejected'];
const SORT_FIELDS: AffiliateSortField[] = ['name', 'cedula', 'leader', 'status'];

const toInt = (value: unknown, fallback: number) => {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
};

// Lo que llega por la URL es texto libre: todo se valida y se acota aquí
// (un limit=999999 no puede volver a bajar la base entera).
export function parseAffiliatePageQuery(raw: Record<string, unknown>): AffiliatePageQuery {
  const search = typeof raw.search === 'string' ? raw.search.trim() : '';
  const leader = typeof raw.leaderCedula === 'string' && raw.leaderCedula.trim() && raw.leaderCedula !== 'todos' ? raw.leaderCedula.trim() : null;
  const status = typeof raw.photoStatus === 'string' && PHOTO_STATUSES.includes(raw.photoStatus) ? raw.photoStatus : null;
  const sort = SORT_FIELDS.includes(raw.sort as AffiliateSortField) ? (raw.sort as AffiliateSortField) : 'name';
  const dir = String(raw.dir ?? '').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const limit = Math.min(Math.max(toInt(raw.limit, DEFAULT_PAGE_SIZE), 1), MAX_PAGE_SIZE);
  const offset = Math.max(toInt(raw.offset, 0), 0);
  return { search, leaderCedula: leader, photoStatus: status, sort, dir, limit, offset };
}

// Mismo orden que hacía la pantalla en el navegador: nombre completo en
// minúsculas comparado letra por letra (COLLATE "C" = el orden de JavaScript),
// así la tabla se ve igual que antes. La cédula desempata para que una página
// nunca repita ni salte a nadie.
export function orderByFor(sort: AffiliateSortField): string[] {
  switch (sort) {
    // Como número: primero el largo y después la cédula («1, 2, 10» y no «1, 10, 2»).
    // Los dos van en la dirección escogida (ver findPage).
    case 'cedula':
      return ['length(a."personCedula")', 'a."personCedula"'];
    case 'leader':
      return [`lower(coalesce(lp."firstName", '') || ' ' || coalesce(lp."lastName", '')) COLLATE "C"`, 'a."personCedula"'];
    case 'status':
      return ['a."photoStatus"', 'a."personCedula"'];
    default:
      return [personNameOrder('p'), 'a."personCedula"'];
  }
}

export interface LeaderAffiliateCounts {
  leaderCedula: string;
  total: number;
  found: number;
  notFound: number;
  notCrossed: number;
  pending: number;
  uploaded: number;
  approved: number;
  rejected: number;
}

export function toLeaderCounts(row: Record<string, string | number>): LeaderAffiliateCounts {
  const n = (v: string | number | undefined) => Number(v ?? 0) || 0;
  return {
    leaderCedula: String(row.leaderCedula),
    total: n(row.total),
    found: n(row.found),
    notFound: n(row.notFound),
    notCrossed: n(row.notCrossed),
    pending: n(row.pending),
    uploaded: n(row.uploaded),
    approved: n(row.approved),
    rejected: n(row.rejected),
  };
}

export const COUNTS_BY_LEADER_SQL = `
  SELECT a."leaderCedula" AS "leaderCedula",
         COUNT(*) AS total,
         COUNT(*) FILTER (WHERE a."crossStatus" = 'found') AS found,
         COUNT(*) FILTER (WHERE a."crossStatus" = 'not_found') AS "notFound",
         COUNT(*) FILTER (WHERE a."crossStatus" = 'not_crossed') AS "notCrossed",
         COUNT(*) FILTER (WHERE a."photoStatus" = 'pending') AS pending,
         COUNT(*) FILTER (WHERE a."photoStatus" = 'uploaded') AS uploaded,
         COUNT(*) FILTER (WHERE a."photoStatus" = 'approved') AS approved,
         COUNT(*) FILTER (WHERE a."photoStatus" = 'rejected') AS rejected
    FROM affiliates a
   GROUP BY a."leaderCedula"
`;
