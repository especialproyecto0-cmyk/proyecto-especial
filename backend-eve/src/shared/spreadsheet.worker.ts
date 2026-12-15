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
import { createInflateRaw } from 'node:zlib';

interface Job {
  sheetName?: string;
  preferSheet?: string;
  header: 'object' | 'array';
  defval?: unknown;
  // Nombres de columna sin espacios de más (las cargas masivas), sin __rowNum__
  trimKeys?: boolean;
  // Cuánto puede ocupar un .xlsx ya descomprimido (ver zipTooBig)
  inflateMb?: number;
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
// - Cuántas filas: hasta 2 millones (una carga grande tiene 300 mil). Una fila vacía vale 0 letras y no contaba:
//   un CSV de 10 MB con 10 millones de saltos de línea le mandaba al servidor 10 millones de filas (hallazgo n.º 121).
const MAX_ROWS = 2_000_000;

// Un .xlsx es un .zip. SheetJS lo descomprime en JavaScript, a Buffers que el tope de memoria de este proceso no
// cuenta, y lee cada entrada del índice aunque varias apunten al mismo pedazo: un archivo de 75 KB llevaba este
// proceso a 1,6 GB con un tope de 256 MB (hallazgo n.º 120). Antes de dárselo, se revisa el índice y se cuenta lo
// que de verdad se descomprime (por partes, sin guardarlo): con más entradas de las normales, dos entradas en el
// mismo lugar o más de lo que cabe en el tope, el archivo es «demasiado pesado». Uno normal tiene unas decenas de
// entradas y pesa descomprimido unas pocas veces lo que pesa el archivo.
const ZIP_MAX_ENTRIES = 1000;

function inflatedSize(data: Buffer, budget: number): Promise<number | 'heavy' | 'bad'> {
  return new Promise((resolve) => {
    const stream = createInflateRaw();
    let size = 0;
    let done = false;
    const end = (value: number | 'heavy' | 'bad') => {
      if (done) return;
      done = true;
      stream.destroy();
      resolve(value);
    };
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > budget) end('heavy');
    });
    stream.on('end', () => end(size));
    stream.on('error', () => end('bad'));
    stream.end(data);
  });
}

// null: sigue a SheetJS (no es un .zip, o está bien); 'heavy' o 'unreadable': no se lee
async function zipTooBig(file: Buffer, budget: number): Promise<null | 'heavy' | 'unreadable'> {
  if (file.length < 22 || file.readUInt32LE(0) !== 0x04034b50) return null;
  // El final del índice: en los últimos 64 KB (lo que puede medir el comentario del .zip)
  let eocd = -1;
  for (let i = file.length - 22; i >= Math.max(0, file.length - 22 - 0xffff); i--) {
    if (file.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return 'unreadable';
  const entries = file.readUInt16LE(eocd + 10);
  let at = file.readUInt32LE(eocd + 16);
  // Un .zip de más de 65 mil entradas o de 4 GB (ZIP64) no es un Excel de los que se suben aquí
  if (entries === 0xffff || at === 0xffffffff || entries > ZIP_MAX_ENTRIES) return 'heavy';
  const seen = new Set<number>();
  let total = 0;
  for (let i = 0; i < entries; i++) {
    if (at + 46 > file.length || file.readUInt32LE(at) !== 0x02014b50) return 'unreadable';
    const method = file.readUInt16LE(at + 10);
    const compressed = file.readUInt32LE(at + 20);
    const local = file.readUInt32LE(at + 42);
    at += 46 + file.readUInt16LE(at + 28) + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
    if (seen.has(local)) return 'heavy';
    seen.add(local);
    if (local + 30 > file.length || file.readUInt32LE(local) !== 0x04034b50) return 'unreadable';
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    // Con el tamaño en 0 (hay archivos así), hasta el final: el descompresor para donde termina el pedazo
    const data = file.subarray(start, compressed > 0 ? Math.min(start + compressed, file.length) : file.length);
    if (method === 0) total += data.length;
    else if (method === 8) {
      const size = await inflatedSize(data, budget - total);
      if (size === 'heavy') return 'heavy';
      if (size === 'bad') return 'unreadable';
      total += size;
    } else return 'unreadable';
    if (total > budget) return 'heavy';
  }
  return null;
}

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
  if (rows.length > MAX_ROWS) return 'heavy';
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
  // En modo arreglo (el cruce externo, que solo usa la primera columna) sin las filas vacías: en un CSV cada línea
  // vacía era una fila (hallazgo n.º 121). En modo objeto SheetJS ya las salta.
  const options: XLSX.Sheet2JSONOpts = job.header === 'array' ? { header: 1, blankrows: false } : {};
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
  void file.then(async (buffer) => {
    const zip = await zipTooBig(buffer, (job.inflateMb ?? 1024) * 1024 * 1024);
    if (zip) {
      process.send?.({ error: zip }, () => process.exit(0));
      return;
    }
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
