import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parseExcelSheet, UNREADABLE_FILE } from './parse-excel-sheet.util.js';
import { deflateRawSync } from 'node:zlib';
import { HEAVY_FILE, readSheet, SMALL_LIMITS } from './spreadsheet-reader.js';

function excel(rows: unknown[][], sheet = 'Hoja1'): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Leer un Excel subido (en un proceso aparte)', () => {
  it('lee las filas, con los nombres de columna sin espacios', async () => {
    const rows = await parseExcelSheet(
      excel([
        ['CEDULA ', 'NOMBRES'],
        ['123', 'ANA'],
      ]),
    );
    expect(rows).toEqual([{ CEDULA: '123', NOMBRES: 'ANA' }]);
  });

  it('también lee un CSV', async () => {
    expect(await parseExcelSheet(Buffer.from('CEDULA,NOMBRES\n123,ANA\n'))).toEqual([{ CEDULA: 123, NOMBRES: 'ANA' }]);
  });

  it('un archivo que no es Excel ni CSV responde un mensaje claro (400), no un error 500', async () => {
    const notExcel = Buffer.from('<html><body>no soy excel</body></html>');
    await expect(parseExcelSheet(notExcel)).rejects.toThrow(UNREADABLE_FILE);
    await expect(parseExcelSheet(Buffer.alloc(0))).rejects.toThrow(UNREADABLE_FILE);
  });

  it('una hoja que no existe lo dice', async () => {
    await expect(parseExcelSheet(excel([['CEDULA'], ['1']]), 'Otra')).rejects.toThrow('La hoja "Otra" no existe en este archivo');
  });

  it('la hoja preferida si está, si no la primera; con __rowNum__; o en arreglos', async () => {
    const book = excel([['A'], ['x'], [], ['y']], 'Digitar');
    const read = await readSheet(book, { preferSheet: 'Digitar', defval: '' });
    expect(read.sheetName).toBe('Digitar');
    expect(read.rows.map((r) => [r.A, r.__rowNum__])).toEqual([
      ['x', 1],
      ['y', 3],
    ]);
    expect((await readSheet(book, { preferSheet: 'Otra' })).sheetName).toBe('Digitar');
    // En arreglos, sin las filas vacías (el cruce externo solo usa la primera columna; hallazgo n.º 121)
    expect((await readSheet<unknown[]>(book, { header: 'array' })).rows).toEqual([['A'], ['x'], ['y']]);
  });

  it('una planilla grande vuelve por partes, completa y en orden', async () => {
    const many = excel([['CEDULA'], ...Array.from({ length: 12_345 }, (_, i) => [String(i)])]);
    const read = await readSheet(many);
    expect(read.rows).toHaveLength(12_345);
    expect(read.rows.every((row, i) => row.CEDULA === String(i) && row.__rowNum__ === i + 1)).toBe(true);
    expect(await parseExcelSheet(many)).toHaveLength(12_345);
  }, 60_000);

  it('un archivo que se pasa de memoria o de tiempo no tumba el servidor: «demasiado pesado»', async () => {
    const big = excel(Array.from({ length: 60000 }, (_, i) => [i, 'una fila con texto para que pese', i * 2, 'más texto']));
    await expect(readSheet(big, { limits: { maxMb: 2, timeoutMs: 30_000 } })).rejects.toThrow(HEAVY_FILE);
    await expect(readSheet(big, { limits: { maxMb: 256, timeoutMs: 1 } })).rejects.toThrow(HEAVY_FILE);
    // Y el servidor sigue leyendo bien después
    expect((await readSheet(excel([['A'], ['ok']]))).rows[0].A).toBe('ok');
  }, 60_000);

  it('cada tipo de lectura tiene su fila: de a uno donde toca, y lo pequeño no espera detrás de lo grande', async () => {
    const oneAtATime = { maxMb: 512, timeoutMs: 30_000, parallel: 1 };
    const other = { maxMb: 256, timeoutMs: 30_000, parallel: 2 };
    const big = excel(Array.from({ length: 60000 }, (_, i) => [i, 'una fila con texto para que pese', i * 2, 'más texto']));
    const small = excel([['A'], ['ok']]);
    const done: string[] = [];
    const track = (name: string, read: Promise<unknown>) => read.then(() => done.push(name));
    await Promise.all([
      track('grande', readSheet(big, { limits: oneAtATime })),
      track('detrás de la grande', readSheet(small, { limits: oneAtATime })),
      track('en otra fila', readSheet(small, { limits: other })),
    ]);
    expect(done).toEqual(['en otra fila', 'grande', 'detrás de la grande']);
  }, 60_000);

  it('columnas tramposas (__proto__, constructor) no alteran nada', async () => {
    const rows = await parseExcelSheet(excel([['__proto__', 'constructor', 'CEDULA'], ['{"x":1}', 'y', '1']]));
    expect(rows[0].CEDULA).toBe('1');
    expect(Object.getPrototypeOf(rows[0])).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

// Un .zip a mano: entradas con sus datos ya comprimidos (deflate) y, si se pide, más entradas del índice que apuntan
// a la primera (como el archivo de los hallazgos)
function zipOf(entries: Array<{ name: string; data: Buffer; size: number }>, repeatFirst = 0): Buffer {
  const locals: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  const central = (e: { name: string; data: Buffer; size: number }, at: number) => {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(20, 6);
    h.writeUInt16LE(8, 10);
    h.writeUInt32LE(e.data.length, 20);
    h.writeUInt32LE(e.size, 24);
    h.writeUInt16LE(Buffer.byteLength(e.name), 28);
    h.writeUInt32LE(at, 42);
    return Buffer.concat([h, Buffer.from(e.name)]);
  };
  for (const e of entries) {
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(8, 8);
    h.writeUInt32LE(e.data.length, 18);
    h.writeUInt32LE(e.size, 22);
    h.writeUInt16LE(Buffer.byteLength(e.name), 26);
    const local = Buffer.concat([h, Buffer.from(e.name), e.data]);
    index.push(central(e, offset));
    locals.push(local);
    offset += local.length;
  }
  for (let i = 0; i < repeatFirst; i++) index.push(central({ ...entries[0], name: `copia${i}.xml` }, 0));
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(index.length, 8);
  end.writeUInt16LE(index.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

// Hallazgo n.º 120: SheetJS descomprime el .xlsx a Buffers que el tope de memoria del proceso no cuenta (un archivo
// de 75 KB llevaba el proceso del digitador a 1,6 GB). Antes de dárselo se revisa el índice y lo que pesa descomprimido.
describe('Leer un Excel: lo que pesa descomprimido', () => {
  const mib = deflateRawSync(Buffer.alloc(1024 * 1024, 0x41));

  it('muchas entradas que apuntan al mismo pedazo: «demasiado pesado», sin descomprimirlas', async () => {
    const bomb = zipOf([{ name: 'xl/worksheets/sheet1.xml', data: mib, size: 1024 * 1024 }], 1499);
    expect(bomb.length).toBeLessThan(120 * 1024);
    await expect(readSheet(bomb, { limits: SMALL_LIMITS })).rejects.toThrow(HEAVY_FILE);
  });

  it('más entradas de las que tiene un Excel: «demasiado pesado»', async () => {
    const tiny = deflateRawSync(Buffer.from('x'));
    const many = zipOf(Array.from({ length: 1001 }, (_, i) => ({ name: `e${i}.xml`, data: tiny, size: 1 })));
    await expect(readSheet(many, { limits: SMALL_LIMITS })).rejects.toThrow(HEAVY_FILE);
  });

  it('una entrada que descomprimida pasa el tope (aunque diga que pesa poco): «demasiado pesado»', async () => {
    const parts = Array.from({ length: 140 }, () => Buffer.alloc(1024 * 1024, 0x41));
    const big = deflateRawSync(Buffer.concat(parts));
    const lying = zipOf([{ name: 'xl/worksheets/sheet1.xml', data: big, size: 0 }]);
    await expect(readSheet(lying, { limits: SMALL_LIMITS })).rejects.toThrow(HEAVY_FILE);
  }, 30_000);

  it('un Excel normal, comprimido, se lee igual con el tope del digitador', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['CEDULA'], ...Array.from({ length: 3000 }, (_, i) => [String(i)])]), 'Digitar');
    const book = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer;
    expect((await readSheet(book, { limits: SMALL_LIMITS })).rows).toHaveLength(3000);
  });
});

// Hallazgo n.º 121: en arreglos (el cruce externo) cada línea vacía de un CSV volvía como una fila al servidor
describe('Leer en arreglos: sin filas vacías', () => {
  it('un CSV con un millón de líneas vacías vuelve con sus dos filas', async () => {
    const csv = Buffer.from(`1001\n${'\n'.repeat(1_000_000)}1002\n`);
    const read = await readSheet<unknown[]>(csv, { header: 'array' });
    expect(read.rows).toHaveLength(2);
  }, 60_000);
});
