import { describe, it, expect } from 'vitest';
import { UPLOAD_COLUMNS, cleanExcelColumns, colombiaDay, digitizerMode } from './digitizer-sheets.rules.js';

describe('columnas del Excel de las planillas', () => {
  it('por defecto, las de la carga masiva en el orden del Excel del Admin', () => {
    expect(UPLOAD_COLUMNS.slice(0, 4)).toEqual(['COORDINA', 'LIDER', 'CEDULA', 'NOMBRES']);
    expect(cleanExcelColumns(null)).toEqual({ columns: null });
    expect(cleanExcelColumns([...UPLOAD_COLUMNS])).toEqual({ columns: null });
  });
  it('las que escoja, en su orden y sin repetir', () => {
    expect(cleanExcelColumns(['CEDULA', 'Nombre del coordinador', 'CEDULA', 'LIDER'])).toEqual({
      columns: ['CEDULA', 'Nombre del coordinador', 'LIDER'],
    });
  });
  it('ninguna, o una que no existe: no', () => {
    expect(cleanExcelColumns([])).toEqual({ error: 'Deja al menos una columna' });
    expect(cleanExcelColumns(['CEDULA', 'Clave'])).toEqual({ error: 'Hay una columna que no existe' });
    expect(cleanExcelColumns('CEDULA')).toEqual({ error: 'Las columnas no llegaron bien' });
  });
});

describe('cómo entra lo que digitan', () => {
  it('en planilla solo si el Super Admin lo habilitó y el Admin lo escogió', () => {
    expect(digitizerMode({ digitizerSheetsEnabled: true, digitizerMode: 'sheets' })).toBe('sheets');
    expect(digitizerMode({ digitizerSheetsEnabled: false, digitizerMode: 'sheets' })).toBe('direct');
    expect(digitizerMode({ digitizerSheetsEnabled: true, digitizerMode: 'direct' })).toBe('direct');
    expect(digitizerMode(undefined)).toBe('direct');
  });
});

describe('el día de la planilla', () => {
  it('es el de Colombia: a las 9 p. m. todavía es hoy', () => {
    expect(colombiaDay(new Date('2026-10-20T02:00:00Z'))).toBe('2026-10-19');
    expect(colombiaDay(new Date('2026-10-20T05:00:00Z'))).toBe('2026-10-20');
  });
});
