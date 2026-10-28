import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parseExcelSheet, UNREADABLE_FILE } from './parse-excel-sheet.util.js';
import { HEAVY_FILE, readSheet } from './spreadsheet-reader.js';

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
    expect((await readSheet<unknown[]>(book, { header: 'array' })).rows).toEqual([['A'], ['x'], [], ['y']]);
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
