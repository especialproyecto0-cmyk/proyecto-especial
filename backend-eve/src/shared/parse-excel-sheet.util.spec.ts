import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import {
  parseExcelSheet,
  readWorkbook,
  UNREADABLE_FILE,
} from './parse-excel-sheet.util.js';

function excel(rows: unknown[][]): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Hoja1');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Leer un Excel subido', () => {
  it('lee las filas, con los nombres de columna sin espacios', () => {
    const rows = parseExcelSheet(
      excel([
        ['CEDULA ', 'NOMBRES'],
        ['123', 'ANA'],
      ]),
    );
    expect(rows).toEqual([{ CEDULA: '123', NOMBRES: 'ANA' }]);
  });

  it('también lee un CSV', () => {
    expect(parseExcelSheet(Buffer.from('CEDULA,NOMBRES\n123,ANA\n'))).toEqual([
      { CEDULA: 123, NOMBRES: 'ANA' },
    ]);
  });

  it('un archivo que no es Excel ni CSV responde un mensaje claro (400), no un error 500', () => {
    const notExcel = Buffer.from('<html><body>no soy excel</body></html>');
    expect(() => readWorkbook(notExcel)).toThrow(BadRequestException);
    expect(() => parseExcelSheet(notExcel)).toThrow(UNREADABLE_FILE);
  });

  it('una hoja que no existe lo dice', () => {
    expect(() => parseExcelSheet(excel([['CEDULA'], ['1']]), 'Otra')).toThrow(
      'La hoja "Otra" no existe en este archivo',
    );
  });
});
