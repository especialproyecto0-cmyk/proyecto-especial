import { describe, it, expect } from 'vitest';
import { DEFAULT_COLUMNS, UPLOAD_COLUMNS, cleanExcelColumns, colombiaDay, digitizerMode, savedColumns } from './digitizer-sheets.rules.js';

describe('columnas del Excel de las planillas', () => {
  it('por defecto: cada cédula con su nombre al lado y lo que se digita del afiliado', () => {
    expect(DEFAULT_COLUMNS).toEqual([
      'COORDINA',
      'NOMBRE COORDINADOR',
      'LIDER',
      'NOMBRE LIDER',
      'CEDULA',
      'NOMBRES',
      'APELLIDOS',
      'TELCELU',
      'DIRECCION',
      'BARRIO',
      'CIUDAD',
    ]);
    expect(cleanExcelColumns(null)).toEqual({ columns: null });
    expect(cleanExcelColumns([...DEFAULT_COLUMNS])).toEqual({ columns: null });
    expect(savedColumns(null)).toEqual(DEFAULT_COLUMNS);
  });
  it('las que escoja, en su orden y sin repetir; las de la carga masiva siguen disponibles', () => {
    expect(cleanExcelColumns(['CEDULA', 'NOMBRE COORDINADOR', 'CEDULA', 'FECNAC'])).toEqual({
      columns: ['CEDULA', 'NOMBRE COORDINADOR', 'FECNAC'],
    });
    expect(UPLOAD_COLUMNS).toContain('SEXO');
  });
  it('lo guardado con los nombres de antes sigue sirviendo', () => {
    expect(savedColumns(['COORDINA', 'Nombre del coordinador', 'LIDER', 'Nombre del líder', 'CEDULA'])).toEqual([
      'COORDINA',
      'NOMBRE COORDINADOR',
      'LIDER',
      'NOMBRE LIDER',
      'CEDULA',
    ]);
    expect(cleanExcelColumns(['CEDULA', 'Nombre del líder'])).toEqual({ columns: ['CEDULA', 'NOMBRE LIDER'] });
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
