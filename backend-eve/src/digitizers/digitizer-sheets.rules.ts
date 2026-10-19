// Modo planilla: reglas que no dependen de la base (ver digitizer-sheets.service.ts).
import { colombiaDayStart } from './digitizer-rules.js';

// Las columnas del Excel de las planillas. Primero las de la carga masiva, con
// sus nombres exactos y en el orden en que el Admin arma su Excel (así se pega
// tal cual en su Excel maestro o se sube directo); después las que son solo
// para leer, que la carga masiva ignora.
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
  'Nombre del líder',
  'Teléfono del líder',
  'Nombre del coordinador',
  'Grupo',
  'Digitado por',
  'Fecha y hora',
  'Estado',
] as const;
export const SHEET_COLUMNS: readonly string[] = [...UPLOAD_COLUMNS, ...EXTRA_COLUMNS];

// Las columnas que escogió el Admin, en su orden. null = las de la carga masiva.
export function cleanExcelColumns(input: unknown): { error: string } | { columns: string[] | null } {
  if (input === null || input === undefined) return { columns: null };
  if (!Array.isArray(input)) return { error: 'Las columnas no llegaron bien' };
  const known = new Set(SHEET_COLUMNS);
  const columns = [...new Set(input.map((c) => String(c)))];
  if (columns.some((c) => !known.has(c))) return { error: 'Hay una columna que no existe' };
  if (columns.length === 0) return { error: 'Deja al menos una columna' };
  const isDefault = columns.length === UPLOAD_COLUMNS.length && columns.every((c, i) => c === UPLOAD_COLUMNS[i]);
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
