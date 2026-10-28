import { describe, it, expect } from 'vitest';
import {
  applyFileOrder,
  cellphoneError,
  cleanImportRows,
  excelRows,
  headerKey,
  leaderCedulaOf,
  placeAffiliate,
  IMPORT_CHUNK,
  type RowCheck,
} from './digitizer-excel.rules.js';

describe('digitar sin internet: leer el Excel', () => {
  it('encabezados sin tildes ni mayúsculas', () => {
    expect(headerKey(' Cédula ')).toBe('CEDULA');
    expect(headerKey('Líder')).toBe('LIDER');
  });

  it('cada fila con su número de Excel; se saltan las vacías', () => {
    const raw = [
      Object.assign({ LIDER: 'ANA RUIZ — 1045', CEDULA: 1_234_567, NOMBRES: 'Luz', APELLIDOS: 'Paz', TELCELU: 3001234567 }, {}),
      { LIDER: '', CEDULA: '', NOMBRES: '' },
      { 'Líder ': '1045', 'Cédula': '9.876.543', NOMBRES: 'Juan', APELLIDOS: 'Rua', BARRIO: 'El Prado' },
    ];
    Object.defineProperty(raw[0], '__rowNum__', { value: 1 });
    Object.defineProperty(raw[2], '__rowNum__', { value: 3 });
    const rows = excelRows(raw);
    expect(rows.map((r) => [r.line, r.cedula, r.phone])).toEqual([
      [2, '1234567', '3001234567'],
      [4, '9876543', undefined],
    ]);
    expect(rows[1]).toMatchObject({ leader: '1045', firstName: 'Juan', neighborhood: 'El Prado' });
  });

  it('el líder: de la lista desplegable, solo el número o el nombre exacto', () => {
    const leaders = [
      { cedula: '7800000001', name: 'LIDER 1 ESCALA' },
      { cedula: '1045', name: 'ANA RUIZ' },
    ];
    expect(leaderCedulaOf('LIDER 1 ESCALA — 7800000001', leaders)).toBe('7800000001');
    expect(leaderCedulaOf('1.045', leaders)).toBe('1045');
    expect(leaderCedulaOf('ana ruiz', leaders)).toBe('1045');
    expect(leaderCedulaOf('LIDER 1 ESCALA', leaders)).toBe('7800000001');
    expect(leaderCedulaOf('Pedro', leaders)).toBeNull();
    expect(leaderCedulaOf('', leaders)).toBeNull();
  });

  it('el celular, como en la app', () => {
    expect(cellphoneError('300 123 4567')).toBeNull();
    expect(cellphoneError('+57 3001234567')).toBeNull();
    expect(cellphoneError('')).toBeNull();
    expect(cellphoneError('6012345')).toMatch(/10 números/);
  });
});

describe('digitar sin internet: qué pasa con cada fila', () => {
  const base = { leaderCedula: 'L1', username: 'ana', inSheets: false, existing: null, pending: null };

  it('nueva, ya estaba con este líder o de otro líder (cruce)', () => {
    expect(placeAffiliate(base)).toEqual({ kind: 'new' });
    expect(placeAffiliate({ ...base, existing: { leaderCedula: 'L1', enteredBy: 'ana', ownerName: 'X' } })).toEqual({
      kind: 'same',
      message: 'Ya la digitaste en esta planilla',
    });
    expect(placeAffiliate({ ...base, existing: { leaderCedula: 'L2', enteredBy: null, ownerName: 'PEDRO' } })).toEqual({
      kind: 'cross',
      message: 'Ya es afiliado de otro líder: PEDRO',
    });
  });

  it('modo planilla: en la planilla de este líder o de otro', () => {
    const pending = { leaderCedula: 'L1', enteredBy: 'luis', by: 'LUIS', leaderName: 'ANA RUIZ' };
    expect(placeAffiliate({ ...base, inSheets: true, pending }).kind).toBe('same');
    expect(placeAffiliate({ ...base, inSheets: true, pending: { ...pending, leaderCedula: 'L2' } })).toEqual({
      kind: 'cross',
      message: 'Ya la digitó LUIS para el líder ANA RUIZ',
    });
  });

  it('en el orden del archivo: la primera entra, repetida con el mismo líder, cruce con otro', () => {
    const row = (line: number, cedula: string, leaderCedula: string, kind: RowCheck['kind'] = 'new') => ({
      line,
      cedula,
      name: 'X',
      kind,
      message: '',
      leaderCedula,
    });
    const out = applyFileOrder([row(2, '1', 'L1'), row(3, '1', 'L1'), row(4, '1', 'L2'), row(5, '2', 'L2', 'cross'), row(6, '3', 'L1')]);
    expect(out.map((r) => [r.line, r.kind, r.message])).toEqual([
      [2, 'new', ''],
      [3, 'same', 'Repetida en el archivo (fila 2)'],
      [4, 'cross', 'Ya va con otro líder en este archivo (fila 2)'],
      [5, 'cross', ''],
      [6, 'new', ''],
    ]);
  });

  it('lo que llega para subir: con su línea y su líder, de a pocas', () => {
    expect(cleanImportRows([{ line: 2, leaderCedula: 'L1', cedula: ' 123 ', firstName: 'Luz' }])).toEqual([
      { line: 2, leaderCedula: 'L1', cedula: '123', firstName: 'Luz', lastName: '', phone: undefined, address: undefined, neighborhood: undefined, municipality: undefined },
    ]);
    expect(cleanImportRows([])).toBeNull();
    expect(cleanImportRows([{ line: 0, leaderCedula: 'L1' }])).toBeNull();
    expect(cleanImportRows([{ line: 2 }])).toBeNull();
    expect(cleanImportRows(Array.from({ length: IMPORT_CHUNK + 1 }, (_, i) => ({ line: i + 2, leaderCedula: 'L1' })))).toBeNull();
  });
});
