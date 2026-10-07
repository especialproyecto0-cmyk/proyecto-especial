import { describe, it, expect } from 'vitest';
import { parseExcelDate } from './parse-excel-date.util.js';

// La fecha de nacimiento de las cargas por Excel (columna FECNAC): de aquí
// salen los cumpleaños y las edades de los informes.

describe('parseExcelDate', () => {
  it('texto DD/MM/AAAA, como lo trae Elector (no MM/DD de Estados Unidos)', () => {
    expect(parseExcelDate('15/03/1985')).toBe('1985-03-15');
    expect(parseExcelDate('5-7-1990')).toBe('1990-07-05');
    expect(parseExcelDate(' 01/12/2000 ')).toBe('2000-12-01');
  });

  it('el número de días de Excel', () => {
    expect(parseExcelDate(31121)).toBe('1985-03-15');
    expect(parseExcelDate(36526)).toBe('2000-01-01');
  });

  it('un Date ya armado', () => {
    expect(parseExcelDate(new Date(Date.UTC(1979, 10, 3)))).toBe('1979-11-03');
  });

  it('fechas que no existen se ignoran en vez de correrse a otra', () => {
    expect(parseExcelDate('31/04/1990')).toBeUndefined(); // abril tiene 30
    expect(parseExcelDate('29/02/1991')).toBeUndefined(); // 1991 no es bisiesto
    expect(parseExcelDate('29/02/1992')).toBe('1992-02-29');
    expect(parseExcelDate('15/13/1990')).toBeUndefined();
    expect(parseExcelDate('00/05/1990')).toBeUndefined();
  });

  it('años absurdos se ignoran (no se guardan como nacimiento)', () => {
    expect(parseExcelDate('01/01/1850')).toBeUndefined();
    expect(
      parseExcelDate(`01/01/${new Date().getUTCFullYear() + 1}`),
    ).toBeUndefined();
    expect(parseExcelDate(-500000)).toBeUndefined();
    expect(parseExcelDate(9999999)).toBeUndefined();
  });

  it('vacíos y basura no tumban la carga', () => {
    for (const v of [
      undefined,
      null,
      '',
      '   ',
      'sin dato',
      'N/A',
      {},
      '1985',
    ]) {
      expect(() => parseExcelDate(v)).not.toThrow();
    }
    expect(parseExcelDate('')).toBeUndefined();
    expect(parseExcelDate('sin dato')).toBeUndefined();
  });
});
