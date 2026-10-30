import { describe, it, expect } from 'vitest';
import {
  DEFAULT_COLUMNS,
  UPLOAD_COLUMNS,
  cedulaSearch,
  cleanExcelColumns,
  colombiaDay,
  digitizerMode,
  foldSearch,
  parseSheetFilter,
  savedColumns,
} from './digitizer-sheets.rules.js';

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

describe('filtros de la lista de planillas', () => {
  it('lo que sirve se usa; lo demás se ignora', () => {
    expect(parseSheetFilter({ status: 'closed', closed: 'uploaded', from: '2026-10-01', to: '2026-10-15', who: ' ana.ruiz ', q: ' Pedro ', order: 'old' })).toEqual({
      status: 'closed',
      closed: 'uploaded',
      from: '2026-10-01',
      to: '2026-10-15',
      day: undefined,
      enteredBy: 'ana.ruiz',
      q: 'Pedro',
      source: undefined,
      order: 'old',
    });
    expect(parseSheetFilter({ source: 'coordinators' }).source).toBe('coordinators');
    expect(parseSheetFilter({ source: 'otros' }).source).toBeUndefined();
    expect(parseSheetFilter({ status: 'x', closed: 'borrada', from: '19/10/2026', day: '2026-13-45', order: 'x' })).toMatchObject({
      status: 'open',
      closed: undefined,
      from: undefined,
      day: undefined,
      order: 'new',
    });
  });
  it('buscar sin tildes ni mayúsculas, y una cédula escrita con puntos', () => {
    expect(foldSearch('GÓMEZ Peña')).toBe('gomez pena');
    expect(foldSearch('50%_x')).toBe('50\\%\\_x');
    expect(cedulaSearch('1.045.778.210')).toBe('1045778210');
    expect(cedulaSearch('Pedro')).toBeNull();
    expect(cedulaSearch('12')).toBeNull();
  });
});
