import * as XLSX from 'xlsx';
import { FROM_SHEET, REGISTERED_INSTANT } from './digitizer-activity.js';

// El «Historial» de la actividad de un coordinador o de un digitador (junto al calendario, ver
// coordinator-activity.ts y digitizer-activity.ts): todo lo que digitó (y el digitador, lo que
// verificó), por páginas y con filtros, y «Descargar» en Excel (armado aquí, por partes). El PDF de
// resumen lo arma la pantalla con lo del calendario.

export const HISTORY_PAGE = 50;
// Filas por consulta al armar el Excel (un coordinador o un digitador puede tener decenas de miles)
export const HISTORY_EXPORT_PART = 10_000;

export interface HistoryFilters {
  q: string;
  state: string | null;
  by: string | null;
  kind: string | null;
  from: string | null;
  to: string | null;
  offset: number;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const day = (v: unknown) => {
  const s = str(v);
  return DAY_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) ? s : null;
};

// Lo que llega de la pantalla, limpio: fechas YYYY-MM-DD (si vienen al revés, se voltean), una
// búsqueda corta y el desde dónde de la página
export function cleanHistoryFilters(input: Record<string, unknown> = {}): HistoryFilters {
  let from = day(input.from);
  let to = day(input.to);
  if (from && to && from > to) [from, to] = [to, from];
  return {
    q: str(input.q).slice(0, 60),
    state: str(input.state) || null,
    by: str(input.by) || null,
    kind: str(input.kind) || null,
    from,
    to,
    offset: Math.max(0, Math.trunc(Number(input.offset) || 0)),
  };
}

// La búsqueda por cédula (si son números) o por nombre. Agrega su parámetro a params.
export function searchSql(q: string, params: unknown[], cedula: string, first: string, last: string): string | null {
  if (!q) return null;
  const digits = q.replace(/\D/g, '');
  if (digits && digits.length === q.replace(/[\s.]/g, '').length) {
    params.push(`${digits}%`);
    return `${cedula} LIKE $${params.length}`;
  }
  params.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  return `(coalesce(${first}, '') || ' ' || coalesce(${last}, '')) ILIKE $${params.length}`;
}

// Desde / hasta (días de Colombia, incluidos los dos)
export function rangeSql(col: string, params: unknown[], from: string | null, to: string | null): string[] {
  const out: string[] = [];
  if (from) {
    params.push(from);
    out.push(`(${col} AT TIME ZONE 'America/Bogota')::date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    out.push(`(${col} AT TIME ZONE 'America/Bogota')::date <= $${params.length}::date`);
  }
  return out;
}

export const inRange = (d: string, from: string | null, to: string | null) => (!from || d >= from) && (!to || d <= to);

// ---- El coordinador: lo de sus planillas ----

// En qué va cada registro (lo mismo que ve el admin en «Lo de un día», ver stateFor)
export const COORD_STATE_SQL = `(CASE WHEN d.pending AND d."verifyStatus" = 'pending' THEN 'to-verify'
       WHEN d.pending AND d."verifyStatus" = 'returned' THEN 'returned'
       WHEN d.pending THEN 'verified'
       WHEN d.result IN ('new', 'existing') THEN 'in-base'
       ELSE 'not-in' END)`;
export const COORD_STATES = ['to-verify', 'returned', 'verified', 'in-base', 'not-in'] as const;
export const COORD_STATE_TEXT: Record<string, string> = {
  'to-verify': 'Por verificar',
  returned: 'Devuelto para corregir',
  verified: 'Aprobado (falta integrarlo)',
  'in-base': 'Ya en la base',
  'not-in': 'No entró',
};

// ---- El digitador: lo que digitó y lo que verificó ----

export const DIGITIZER_KINDS = ['typed', 'verified'] as const;
export const DIGITIZER_STATE_TEXT: Record<string, string> = {
  waiting: 'Espera que el admin integre la planilla',
  'in-base': 'Ya en la base',
  cross: 'Ya era de otro líder',
  'not-in': 'No entró',
  approved: 'Lo aprobó',
  rejected: 'No entra',
  returned: 'Lo devolvió para corregir',
};
// Todo lo de un digitador ($1: su usuario) en una sola lista: lo que digitó (en sus planillas y
// directo: afiliados, líderes y coordinadores) y lo que verificó (lo de los coordinadores y, de cada
// campaña que se verifica para entrar a esta, sus personas). sources: esas campañas; sus nombres
// van como parámetros. Columnas: kind, what, cedula, firstName, lastName, at, state, place.
// sources: las campañas que hoy se verifican para entrar a esta; destinationId: esta (solo lo decidido para ella, n.º 10)
export function digitizerHistorySql(sources: Array<{ id: number; name: string }>, params: unknown[], destinationId?: number): string {
  const parts = [
    `SELECT 'typed' AS kind, 'affiliate' AS what, d."personCedula" AS cedula, d."firstName", d."lastName", d."createdAt" AS at,
            CASE WHEN d.pending THEN 'waiting' WHEN d.result IN ('new', 'existing') THEN 'in-base' WHEN d.result = 'cross' THEN 'cross' ELSE 'not-in' END AS state,
            NULL::text AS place
       FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId" WHERE d."enteredBy" = $1 AND s."fromCoordinator" IS NULL`,
    `SELECT 'typed', 'affiliate', a."personCedula", p."firstName", p."lastName", ${REGISTERED_INSTANT('a')}, 'in-base', NULL::text
       FROM affiliates a JOIN persons p ON p.cedula = a."personCedula" WHERE a."enteredBy" = $1 AND NOT ${FROM_SHEET('a')}`,
    `SELECT 'typed', 'leader', l."personCedula", p."firstName", p."lastName", ${REGISTERED_INSTANT('l')}, 'in-base', NULL::text
       FROM leaders l JOIN persons p ON p.cedula = l."personCedula" WHERE l."enteredBy" = $1`,
    `SELECT 'typed', 'coordinator', c."personCedula", p."firstName", p."lastName", ${REGISTERED_INSTANT('c')}, 'in-base', NULL::text
       FROM coordinators c JOIN persons p ON p.cedula = c."personCedula" WHERE c."enteredBy" = $1`,
    `SELECT 'verified', 'coordinator-draft', d."personCedula", d."firstName", d."lastName", d."verifiedAt",
            CASE d."verifyStatus" WHEN 'rejected' THEN 'rejected' WHEN 'returned' THEN 'returned' ELSE 'approved' END,
            nullif(trim(coalesce(cp."firstName", '') || ' ' || coalesce(cp."lastName", '')), '')
       FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId" LEFT JOIN persons cp ON cp.cedula = s."fromCoordinator"
      WHERE d."verifiedBy" = $1 AND d."verifiedAt" IS NOT NULL AND s."fromCoordinator" IS NOT NULL`,
  ];
  if (sources.length > 0) params.push(destinationId ?? null);
  const destParam = params.length;
  for (const src of sources) {
    const S = `"campaign_${Math.trunc(src.id)}"`;
    params.push(src.name);
    parts.push(
      `SELECT 'verified', 'campaign', v.cedula, p."firstName", p."lastName", v."decidedAt",
              CASE v.status WHEN 'rejected' THEN 'rejected' WHEN 'returned' THEN 'returned' ELSE 'approved' END, $${params.length}::text
         FROM ${S}.campaign_verify_records v JOIN ${S}.persons p ON p.cedula = v.cedula
        WHERE v."decidedBy" = $1 AND v.status <> 'pending' AND v."decidedAt" IS NOT NULL AND v."destinationId" = $${destParam}::int`,
    );
  }
  return parts.join('\n    UNION ALL\n    ');
}

export const WHAT_TEXT: Record<string, string> = {
  affiliate: 'Digitó un afiliado',
  leader: 'Digitó un líder',
  coordinator: 'Digitó un coordinador',
  'coordinator-draft': 'Verificó lo de un coordinador',
  campaign: 'Verificó de otra campaña',
};

// ---- El Excel ----

const dateFmt = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'numeric', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' });
export const dayText = (v: Date | string | null | undefined) => (v ? dateFmt.format(new Date(v)) : '');
export const hourText = (v: Date | string | null | undefined) => (v ? timeFmt.format(new Date(v)) : '');
// "2026-10-14" → "14/10/2026"
export const isoDayText = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '');

// Un libro con varias hojas (cada una, filas como { Columna: valor })
export function workbook(sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }>): Buffer {
  const book = XLSX.utils.book_new();
  for (const s of sheets) {
    const sheet = XLSX.utils.json_to_sheet(s.rows.length ? s.rows : [{ '': 'No hay nada en esas fechas' }]);
    XLSX.utils.book_append_sheet(book, sheet, s.name.slice(0, 31));
  }
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

// "actividad-carlos-ruiz-2026-10-01-a-2026-11-05.xlsx"
export function historyFileName(name: string, from: string | null, to: string | null): string {
  const slug =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'actividad';
  const when = from || to ? `-${from ?? 'inicio'}-a-${to ?? 'hoy'}` : '';
  return `actividad-${slug}${when}.xlsx`;
}
