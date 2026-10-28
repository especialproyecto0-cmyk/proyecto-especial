// Digitar sin internet (ver DigitizersService.excelCheck / excelImport): la
// plantilla de Excel que baja el digitador cuando hay internet, la llena sin
// internet y la sube cuando vuelve. Aquí, sin tocar la base: cómo se lee cada
// fila y qué pasa con cada una (entra, ya estaba, cruce o error), con las
// mismas reglas de cuando se digita en la app.

// La hoja que se lee (si no está, la primera) y sus columnas, con los nombres
// de la carga masiva
export const EXCEL_SHEET = 'Digitar';
export const EXCEL_COLUMNS = ['LIDER', 'CEDULA', 'NOMBRES', 'APELLIDOS', 'TELCELU', 'DIRECCION', 'BARRIO', 'CIUDAD'] as const;

// Filas por archivo, y por cada envío al subir (la pantalla manda de a tantas)
export const MAX_EXCEL_ROWS = 3000;
export const IMPORT_CHUNK = 100;

// Una fila del Excel ya leída (line: el número de fila en Excel, para decir «fila 12»)
export interface ExcelRow {
  line: number;
  leader: string;
  cedula: string;
  firstName: string;
  lastName: string;
  phone?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
}

// Lo que se manda a subir: la fila con el líder ya resuelto a su cédula
export interface ImportRow extends Omit<ExcelRow, 'leader'> {
  leaderCedula: string;
}

export type RowKind = 'new' | 'same' | 'cross' | 'error';
export interface RowCheck {
  line: number;
  cedula: string;
  name: string;
  kind: RowKind;
  message: string;
}

// Lo que trae una celda, como texto (números y fechas también)
const text = (v: unknown): string => {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return '';
};
const fold = (s: unknown) =>
  text(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

// Encabezado sin tildes, mayúsculas ni espacios de más: «Cédula » → «CEDULA»
export const headerKey = (header: unknown) => fold(header).replace(/\s+/g, ' ');

// Las filas de la hoja (sheet_to_json, con __rowNum__ desde 0) → ExcelRow. Se
// saltan las que no traen nada en las columnas de la plantilla.
export function excelRows(raw: Array<Record<string, unknown>>): ExcelRow[] {
  const rows: ExcelRow[] = [];
  raw.forEach((source, i) => {
    const row: Record<string, string> = {};
    for (const [key, value] of Object.entries(source)) row[headerKey(key)] = text(value);
    const pick = (...keys: string[]) => keys.map((k) => row[k]).find((v) => v) ?? '';
    const values = {
      leader: pick('LIDER', 'CC LIDER'),
      cedula: pick('CEDULA', 'CC AFILIADO').replace(/[.\s]/g, ''),
      firstName: pick('NOMBRES'),
      lastName: pick('APELLIDOS'),
      phone: pick('TELCELU', 'CELULAR', 'TELEFONO') || undefined,
      address: pick('DIRECCION') || undefined,
      neighborhood: pick('BARRIO') || undefined,
      municipality: pick('CIUDAD', 'MUNICIPIO') || undefined,
    };
    if (!Object.values(values).some(Boolean)) return;
    const rowNum = (source as { __rowNum__?: number }).__rowNum__;
    rows.push({ line: (typeof rowNum === 'number' ? rowNum : i + 1) + 1, ...values });
  });
  return rows;
}

// La cédula del líder en la celda LIDER: la lista desplegable trae
// «ADRIANA RAMOS — 1045678»; también sirve solo el número, o el nombre exacto
// si es de un solo líder suyo. null = no se sabe cuál es.
export function leaderCedulaOf(cell: string, leaders: Array<{ cedula: string; name: string }>): string | null {
  const value = text(cell);
  if (!value) return null;
  const digits = /(\d{3,})\s*$/.exec(value.replace(/[.]/g, ''));
  if (digits) return digits[1];
  const byName = leaders.filter((l) => fold(l.name) === fold(value));
  return byName.length === 1 ? byName[0].cedula : null;
}

// El celular, como en la planilla de la app: 10 números empezando por 3
export function cellphoneError(value?: string): string | null {
  const s = text(value);
  if (!s) return null;
  let digits = s.replace(/[\s.\-()+]/g, '');
  if (digits.length === 12 && digits.startsWith('57')) digits = digits.slice(2);
  return /^3\d{9}$/.test(digits) ? null : 'El celular debe tener 10 números y empezar por 3';
}

// Qué pasa con una cédula en la planilla de un líder, con lo que ya hay
// (existing: ya es afiliada; pending: está en una planilla sin revisar). Las
// mismas reglas y mensajes de cuando se digita en la app.
export type Placement = { kind: 'new' } | { kind: 'same'; message: string } | { kind: 'cross'; message: string };
export function placeAffiliate(input: {
  leaderCedula: string;
  username: string;
  inSheets: boolean;
  existing: { leaderCedula: string; enteredBy: string | null; ownerName: string } | null;
  pending: { leaderCedula: string; enteredBy: string; by: string; leaderName: string } | null;
}): Placement {
  const { leaderCedula, username, inSheets, existing, pending } = input;
  if (existing) {
    if (existing.leaderCedula === leaderCedula) {
      if (inSheets) return { kind: 'same', message: 'Ya está en la base con este líder' };
      return { kind: 'same', message: existing.enteredBy === username ? 'Ya la digitaste en esta planilla' : 'Ya está en esta planilla' };
    }
    return { kind: 'cross', message: `Ya es afiliado de otro líder: ${existing.ownerName}` };
  }
  if (pending) {
    const mine = pending.enteredBy === username;
    if (pending.leaderCedula === leaderCedula) {
      return { kind: 'same', message: mine ? 'Ya la digitaste en esta planilla' : `${pending.by} ya la digitó en su planilla de este líder` };
    }
    return { kind: 'cross', message: `${mine ? 'Ya la digitaste' : `Ya la digitó ${pending.by}`} para el líder ${pending.leaderName || pending.leaderCedula}` };
  }
  return { kind: 'new' };
}

// En el orden del archivo, como la carga masiva: la primera vez que sale una
// cédula nueva, entra; después, con el mismo líder es repetida y con otro
// líder es un cruce (gana la que va primero).
export function applyFileOrder(rows: Array<RowCheck & { leaderCedula?: string }>): RowCheck[] {
  const first = new Map<string, { leaderCedula?: string; line: number }>();
  return rows.map(({ leaderCedula, ...row }) => {
    if (row.kind !== 'new') return row;
    const earlier = first.get(row.cedula);
    if (!earlier) {
      first.set(row.cedula, { leaderCedula, line: row.line });
      return row;
    }
    return earlier.leaderCedula === leaderCedula
      ? { ...row, kind: 'same', message: `Repetida en el archivo (fila ${earlier.line})` }
      : { ...row, kind: 'cross', message: `Ya va con otro líder en este archivo (fila ${earlier.line})` };
  });
}

// Lo que llega para subir (de la revisión): filas con su líder, de a IMPORT_CHUNK.
// null = no es válido.
export function cleanImportRows(input: unknown): ImportRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > IMPORT_CHUNK) return null;
  const rows: ImportRow[] = [];
  for (const raw of input) {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const line = Number(r.line);
    const leaderCedula = text(r.leaderCedula);
    if (!Number.isInteger(line) || line < 1 || !leaderCedula) return null;
    const optional = (v: unknown) => text(v) || undefined;
    rows.push({
      line,
      leaderCedula,
      cedula: text(r.cedula),
      firstName: text(r.firstName),
      lastName: text(r.lastName),
      phone: optional(r.phone),
      address: optional(r.address),
      neighborhood: optional(r.neighborhood),
      municipality: optional(r.municipality),
    });
  }
  return rows;
}
