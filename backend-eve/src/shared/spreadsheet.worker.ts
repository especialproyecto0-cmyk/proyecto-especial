// Lee un Excel o CSV subido, en un proceso aparte del servidor (ver spreadsheet-reader.ts):
// la librería de Excel (SheetJS 0.18.5) tiene fallas conocidas con archivos
// hechos a propósito; aquí, si algo sale mal, se cae solo este proceso, con
// su propio límite de memoria y de tiempo, y el servidor sigue. Solo
// devuelve las filas, como datos (lo que se clona al servidor no lleva
// prototipos ni funciones).
//
// Sin imports del resto de la app: corre solo (también en las pruebas, como .ts).
import * as XLSX from 'xlsx';

interface Job {
  buffer: Uint8Array;
  sheetName?: string;
  preferSheet?: string;
  header: 'object' | 'array';
  defval?: unknown;
}

function run(job: Job) {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(Buffer.from(job.buffer), { type: 'buffer' });
  } catch {
    return { error: 'unreadable' as const };
  }
  const names = workbook.SheetNames;
  if (names.length === 0) return { error: 'unreadable' as const };
  if (job.sheetName && !names.includes(job.sheetName)) return { error: 'missing-sheet' as const, sheetNames: names };
  const sheetName = job.sheetName ?? (job.preferSheet && names.includes(job.preferSheet) ? job.preferSheet : names[0]);
  const sheet = workbook.Sheets[sheetName];
  const options: XLSX.Sheet2JSONOpts = job.header === 'array' ? { header: 1 } : {};
  if (job.defval !== undefined) options.defval = job.defval;
  const raw: unknown[] = XLSX.utils.sheet_to_json(sheet, options);
  // Las filas con objetos se copian con __rowNum__ (la fila en Excel, desde 0)
  const rows =
    job.header === 'array'
      ? raw
      : raw.map((row) => {
          const copy: Record<string, unknown> = { ...(row as Record<string, unknown>) };
          const rowNum = (row as { __rowNum__?: number }).__rowNum__;
          if (typeof rowNum === 'number') copy.__rowNum__ = rowNum;
          return copy;
        });
  return { sheetNames: names, sheetName, rows };
}

// Recibe el archivo, lo lee, responde y termina
process.once('message', (job: Job) => {
  process.send?.(run(job), () => process.exit(0));
});
