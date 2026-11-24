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

// Lo que vuelve al servidor, con topes, contado en letras (nombres de columna y valores). Un archivo
// hecho a propósito (una celda de cientos de MB, miles de columnas) llenaba la memoria del servidor
// al recibirlo y lo frenaba para todos mientras lo leía (hallazgo n.º 19). Si se pasa, no se manda
// nada: el servidor responde «demasiado pesado».
// - Una parte: hasta 5.000 filas o ~4 millones de letras, lo que llegue primero.
// - Una fila: hasta 100 mil letras (una de afiliado tiene unas 500).
// - Todo el archivo: hasta 300 millones (300 mil afiliados de 20 columnas son ~120 millones).
const PART_CHARS = 4_000_000;
const ROW_MAX_CHARS = 100_000;
const TOTAL_MAX_CHARS = 300_000_000;

function rowChars(row: unknown): number {
  let n = 0;
  const add = (value: unknown) => (n += typeof value === 'string' ? value.length : 8);
  if (Array.isArray(row)) for (const value of row) add(value);
  else if (row && typeof row === 'object')
    for (const [key, value] of Object.entries(row)) {
      n += key.length;
      add(value);
    }
  return n;
}

// Arma las partes, o 'heavy' si algo se pasa de los topes (antes de mandar nada)
function partsOf(rows: unknown[]): unknown[][] | 'heavy' {
  const parts: unknown[][] = [];
  let part: unknown[] = [];
  let partChars = 0;
  let total = 0;
  for (const row of rows) {
    const n = rowChars(row);
    total += n;
    if (n > ROW_MAX_CHARS || total > TOTAL_MAX_CHARS) return 'heavy';
    part.push(row);
    partChars += n;
    if (part.length >= PART_ROWS || partChars >= PART_CHARS) {
      parts.push(part);
      part = [];
      partChars = 0;
    }
  }
  if (part.length > 0) parts.push(part);
  return parts;
}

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
    const parts = partsOf(rows);
    if (parts === 'heavy') {
      process.send?.({ error: 'heavy' }, () => process.exit(0));
      return;
    }
    for (const part of parts) process.send?.({ part });
    process.send?.({ done: info }, () => process.exit(0));
  });
});
