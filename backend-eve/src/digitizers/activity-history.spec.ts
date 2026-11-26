import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { cleanHistoryFilters, digitizerHistorySql, historyFileName, inRange, isoDayText, rangeSql, searchSql, workbook } from './activity-history.js';

describe('el historial de la actividad', () => {
  it('limpia los filtros: fechas válidas (al revés, se voltean), búsqueda corta y página', () => {
    expect(cleanHistoryFilters({ from: '2026-11-05', to: '2026-10-01', q: '  ana  ', offset: '50', state: 'not-in' })).toEqual({
      q: 'ana',
      state: 'not-in',
      by: null,
      kind: null,
      from: '2026-10-01',
      to: '2026-11-05',
      offset: 50,
    });
    expect(cleanHistoryFilters({ from: 'ayer', to: '2026-13-45', offset: '-3' })).toMatchObject({ from: null, to: null, offset: 0 });
    expect(cleanHistoryFilters({ q: 'x'.repeat(100) }).q).toHaveLength(60);
  });

  it('busca por nombre o cédula, palabra por palabra y sin tildes (sin que % o _ cuenten como comodín)', () => {
    const params: unknown[] = ['u'];
    expect(searchSql('1.032.457', params, 'c', 'f', 'l')).toBe(`(public.eve_norm(concat_ws(' ', f, l, c)) LIKE $2)`);
    expect(params[1]).toBe('%1032457%');
    const p2: unknown[] = [];
    expect(searchSql('Robles ana_50%', p2, 'c', 'f', 'l')).toBe(
      `(public.eve_norm(concat_ws(' ', f, l, c)) LIKE $1 AND public.eve_norm(concat_ws(' ', f, l, c)) LIKE $2)`,
    );
    expect(p2).toEqual(['%robles%', '%ana\\_50\\%%']);
    expect(searchSql('', [], 'c', 'f', 'l')).toBeNull();
  });

  it('desde y hasta en días de Colombia, incluidos los dos', () => {
    const params: unknown[] = ['x'];
    expect(rangeSql('d.at', params, '2026-10-01', '2026-10-31')).toEqual([
      `(d.at AT TIME ZONE 'America/Bogota')::date >= $2::date`,
      `(d.at AT TIME ZONE 'America/Bogota')::date <= $3::date`,
    ]);
    expect(rangeSql('d.at', [], null, null)).toEqual([]);
    expect(inRange('2026-10-15', '2026-10-01', '2026-10-15')).toBe(true);
    expect(inRange('2026-09-30', '2026-10-01', null)).toBe(false);
  });

  it('el digitador: lo de otras campañas va con su nombre como parámetro, y solo lo decidido para esta (n.º 10)', () => {
    const params: unknown[] = ['verif1'];
    const sql = digitizerHistorySql([{ id: 7, name: "Edil D'Juan" }], params, 3);
    expect(sql).toContain('"campaign_7".campaign_verify_records');
    expect(sql).toContain('$3::text');
    expect(sql).toContain('v."destinationId" = $2::int');
    expect(params).toEqual(['verif1', 3, "Edil D'Juan"]);
    expect(sql.match(/UNION ALL/g)).toHaveLength(5);
  });

  it('sin campañas que se verifiquen para esta, no lee ninguna otra', () => {
    const params: unknown[] = ['verif1'];
    const sql = digitizerHistorySql([], params, 3);
    expect(sql).not.toContain('campaign_verify_records');
    expect(params).toEqual(['verif1']);
  });

  it('el Excel: una hoja por parte, y el nombre del archivo con las fechas', () => {
    const buffer = workbook([
      { name: 'Por día', rows: [{ Día: isoDayText('2026-10-14'), Digitó: 86 }] },
      { name: 'Plazos', rows: [] },
    ]);
    const book = XLSX.read(buffer);
    expect(book.SheetNames).toEqual(['Por día', 'Plazos']);
    expect(XLSX.utils.sheet_to_json(book.Sheets['Por día'])).toEqual([{ Día: '14/10/2026', Digitó: 86 }]);
    expect(historyFileName('CARLOS RUÍZ Peña', '2026-10-01', null)).toBe('actividad-carlos-ruiz-pena-2026-10-01-a-hoy.xlsx');
    expect(historyFileName('', null, null)).toBe('actividad-actividad.xlsx');
  });
});
