// Modo planilla: reglas que no dependen de la base (ver digitizer-sheets.service.ts).
import { colombiaDayStart } from './digitizer-rules.js';

// Las columnas del Excel de las planillas. Las de la carga masiva van con sus
// nombres exactos (así se pega tal cual en el Excel maestro del Admin o se
// sube directo); las demás son para leer y la carga masiva las ignora.
export const UPLOAD_COLUMNS = [
  'COORDINA',
  'LIDER',
  'CEDULA',
  'NOMBRES',
  'APELLIDOS',
  'TELCELU',
  'TELFIJO',
  'EMAIL',
  'DIRECCION',
  'BARRIO',
  'CIUDAD',
  'FECNAC',
  'SEXO',
] as const;
export const EXTRA_COLUMNS = [
  'NOMBRE COORDINADOR',
  'NOMBRE LIDER',
  'Teléfono del líder',
  'Grupo',
  'Digitado por',
  'Fecha y hora',
  'Estado',
] as const;
export const SHEET_COLUMNS: readonly string[] = [...UPLOAD_COLUMNS, ...EXTRA_COLUMNS];

// Las que salen si el Admin no escoge otras: cada cédula con su nombre al lado
// y lo que el digitador llena de un afiliado (sin teléfono fijo, email, fecha
// de nacimiento ni sexo: esos no los digita).
export const DEFAULT_COLUMNS = [
  'COORDINA',
  'NOMBRE COORDINADOR',
  'LIDER',
  'NOMBRE LIDER',
  'CEDULA',
  'NOMBRES',
  'APELLIDOS',
  'TELCELU',
  'DIRECCION',
  'BARRIO',
  'CIUDAD',
];

// Nombres de antes: así no se daña lo que un Admin ya había guardado
const RENAMED: Record<string, string> = {
  'Nombre del coordinador': 'NOMBRE COORDINADOR',
  'Nombre del líder': 'NOMBRE LIDER',
};

// Las guardadas para la campaña (null = las de siempre), con los nombres de hoy
export function savedColumns(stored: string[] | null | undefined): string[] {
  if (!stored?.length) return [...DEFAULT_COLUMNS];
  const known = new Set(SHEET_COLUMNS);
  const columns = [...new Set(stored.map((c) => RENAMED[c] ?? c))].filter((c) => known.has(c));
  return columns.length ? columns : [...DEFAULT_COLUMNS];
}

// Las columnas que escogió el Admin, en su orden. null = las de siempre.
export function cleanExcelColumns(input: unknown): { error: string } | { columns: string[] | null } {
  if (input === null || input === undefined) return { columns: null };
  if (!Array.isArray(input)) return { error: 'Las columnas no llegaron bien' };
  const known = new Set(SHEET_COLUMNS);
  const columns = [...new Set(input.map((c) => RENAMED[String(c)] ?? String(c)))];
  if (columns.some((c) => !known.has(c))) return { error: 'Hay una columna que no existe' };
  if (columns.length === 0) return { error: 'Deja al menos una columna' };
  const isDefault = columns.length === DEFAULT_COLUMNS.length && columns.every((c, i) => c === DEFAULT_COLUMNS[i]);
  return { columns: isDefault ? null : columns };
}

export type DigitizerMode = 'direct' | 'sheets';

// Cómo entra lo que digitan: en planilla solo si el Super Admin lo habilitó
// para la campaña y el Admin lo escogió.
export function digitizerMode(campaign: { digitizerSheetsEnabled?: boolean; digitizerMode?: string } | undefined): DigitizerMode {
  return campaign?.digitizerSheetsEnabled && campaign.digitizerMode === 'sheets' ? 'sheets' : 'direct';
}

// El día en Colombia, "2026-10-19" (el de la planilla)
export function colombiaDay(now: Date): string {
  return colombiaDayStart(now).toISOString().slice(0, 10);
}

// ---- Filtros de la lista de planillas (Cargas › Digitadores › Planillas) ----

export interface SheetFilter {
  status: 'open' | 'closed';
  // En «Revisadas»: solo las integradas, las subidas por Excel o las descartadas
  closed?: 'integrated' | 'uploaded' | 'discarded';
  from?: string;
  to?: string;
  day?: string;
  enteredBy?: string;
  q?: string;
  // De quién: de los digitadores o de los coordinadores que digitan (sin: de todos)
  source?: 'digitizers' | 'coordinators';
  order: 'new' | 'old';
}

const CLOSED_STATUSES = ['integrated', 'uploaded', 'discarded'] as const;

const validDay = (v: unknown): string | undefined =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : undefined;
const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

// Lo que llega en la URL → filtros limpios (lo que no sirve, se ignora)
export function parseSheetFilter(query: Record<string, unknown>): SheetFilter {
  const closed = CLOSED_STATUSES.find((s) => s === query.closed);
  return {
    status: query.status === 'closed' ? 'closed' : 'open',
    closed,
    from: validDay(query.from),
    to: validDay(query.to),
    day: validDay(query.day),
    enteredBy: text(query.who, 80),
    q: text(query.q, 80),
    source: query.source === 'coordinators' || query.source === 'digitizers' ? query.source : undefined,
    order: query.order === 'old' ? 'old' : 'new',
  };
}

// Para buscar sin importar tildes ni mayúsculas (y sin comodines del LIKE)
export function foldSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[\\%_]/g, (c) => `\\${c}`);
}

// Si lo que se busca es una cédula ("1.045.778.210"): solo los números
export function cedulaSearch(value: string): string | null {
  const digits = value.replace(/[\s.]/g, '');
  return /^\d{4,}$/.test(digits) ? digits : null;
}
