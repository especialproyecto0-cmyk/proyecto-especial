import { readSheet, type ReadLimits } from './spreadsheet-reader.js';

export { UNREADABLE_FILE } from './spreadsheet-reader.js';

// Lee un Excel subido y devuelve sus filas con los nombres de columna sin espacios
// extra (ej. "CEDULA " -> "CEDULA") — comparten este mismo formato de Elector los
// 3 cargues masivos (coordinadores, líderes, afiliados). Se lee en un proceso
// aparte (ver spreadsheet-reader.ts); si no se puede leer, 400 con un mensaje claro.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- las filas del Excel
// llegan sin tipar (mismo `any` que ya usaba cada controlador antes de este helper)
export async function parseExcelSheet(buffer: Buffer, sheetName?: string, limits?: ReadLimits): Promise<any[]> {
  const { rows } = await readSheet(buffer, { sheetName: sheetName || undefined, limits });
  return rows.map((row) => {
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(row)) {
      if (key === '__rowNum__' || key === '__proto__') continue;
      clean[key.trim()] = row[key];
    }
    return clean;
  });
}
