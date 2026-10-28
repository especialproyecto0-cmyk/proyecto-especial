// Lee un Excel o CSV subido, en un proceso aparte del servidor (ver spreadsheet-reader.ts):
// la librería de Excel (SheetJS 0.18.5) tiene fallas conocidas con archivos
// hechos a propósito; aquí, si algo sale mal, se cae solo este proceso, con
// su propio límite de memoria y de tiempo, y el servidor sigue. Solo
// devuelve las filas, como datos (lo que se clona al servidor no lleva
// prototipos ni funciones).
//
// El archivo llega por la entrada estándar (sin copiarlo de una vez en el
// servidor) y las filas vuelven por partes: con una planilla gigante el
// servidor no se frena ni al mandarla ni al recibirla.
//
// Sin imports del resto de la app: corre solo (también en las pruebas, como .ts).
import * as XLSX from 'xlsx';

interface Job {
  sheetName?: string;
  preferSheet?: string;
  header: 'object' | 'array';
  defval?: unknown;
  // Nombres de columna sin espacios de más (las cargas masivas), sin __rowNum__
  trimKeys?: boolean;
}

// Filas por parte (5.000 filas de 20 columnas ≈ 35 ms del servidor al recibirlas)
const PART_ROWS = 5000;

// La fila en Excel (desde 0) va como __rowNum__, salvo con trimKeys
function copyRow(row: Record<string, unknown>, trimKeys: boolean) {
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(row)) {
    const name = trimKeys ? key.trim() : key;
    if (name === '__proto__') continue;
    copy[name] = row[key];
  }
  const rowNum = (row as { __rowNum__?: number }).__rowNum__;
  if (!trimKeys && typeof rowNum === 'number') copy.__rowNum__ = rowNum;
  return copy;
}

function run(job: Job, file: Buffer) {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(file, { type: 'buffer' });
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
  const rows = job.header === 'array' ? raw : raw.map((row) => copyRow(row as Record<string, unknown>, job.trimKeys === true));
  return { sheetNames: names, sheetName, rows };
}

const chunks: Buffer[] = [];
process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
const file = new Promise<Buffer>((resolve) => process.stdin.once('end', () => resolve(Buffer.concat(chunks))));

// Recibe qué leer y el archivo, lo lee, responde por partes y termina
process.once('message', (job: Job) => {
  void file.then((buffer) => {
    const result = run(job, buffer);
    if ('error' in result) {
      process.send?.(result, () => process.exit(0));
      return;
    }
    const { rows, ...info } = result;
    for (let i = 0; i < rows.length; i += PART_ROWS) process.send?.({ part: rows.slice(i, i + PART_ROWS) });
    process.send?.({ done: info }, () => process.exit(0));
  });
});
