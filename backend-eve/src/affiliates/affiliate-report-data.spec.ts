import { describe, it, expect } from 'vitest';
import { compactReport, isReportSet, REPORT_COLUMNS, REPORT_SETS, reportSetSql, toReportRow } from './affiliate-report-data.js';

describe('toReportRow', () => {
  it('una fila = los valores en el orden de REPORT_COLUMNS (sin repetir nombres de campo)', () => {
    const row = toReportRow({ personCedula: '3001', leaderCedula: '2001', crossStatus: 'found', firstName: 'ANA', birthDate: '1990-05-01' });
    expect(row).toHaveLength(REPORT_COLUMNS.length);
    expect(row[REPORT_COLUMNS.indexOf('personCedula')]).toBe('3001');
    expect(row[REPORT_COLUMNS.indexOf('person.firstName')]).toBe('ANA');
    expect(row[REPORT_COLUMNS.indexOf('person.birthDate')]).toBe('1990-05-01');
    expect(row[REPORT_COLUMNS.indexOf('votingPlace')]).toBeNull();
  });
});

describe('compactReport (más liviano)', () => {
  const at = new Date('2026-10-14T13:20:05.123Z');
  const rows = [
    { personCedula: '3001', leaderCedula: '2001', crossStatus: 'found', votingPlace: 'COLEGIO SAN JOSÉ', registeredAt: at, uploadedAt: null, firstName: 'ANA', neighborhood: 'BOSTON' },
    { personCedula: '3002', leaderCedula: '2001', crossStatus: 'found', votingPlace: 'COLEGIO SAN JOSÉ', registeredAt: at, uploadedAt: at, firstName: 'LUIS', neighborhood: null },
    { personCedula: '3003', leaderCedula: '2002', crossStatus: 'not_found', votingPlace: null, registeredAt: at, firstName: 'EVA', neighborhood: 'BOSTON' },
  ];

  it('los textos repetidos van una vez en la lista y en cada fila su número; las fechas, en milisegundos', () => {
    const out = compactReport(rows);
    expect(out.v).toBe(2);
    expect(out.columns).toBe(REPORT_COLUMNS);
    expect(out.dict.leaderCedula).toEqual(['2001', '2002']);
    expect(out.dict.votingPlace).toEqual(['COLEGIO SAN JOSÉ']);
    expect(out.dict['person.neighborhood']).toEqual(['BOSTON']);
    const col = (name: string) => REPORT_COLUMNS.indexOf(name as never);
    expect(out.rows.map((r) => r[col('leaderCedula')])).toEqual([0, 0, 1]);
    expect(out.rows.map((r) => r[col('votingPlace')])).toEqual([0, 0, null]);
    expect(out.rows[0][col('registeredAt')]).toBe(at.getTime());
    expect(out.rows[0][col('uploadedAt')]).toBe(null);
    expect(out.rows[1][col('uploadedAt')]).toBe(at.getTime());
    // Lo que no se repite queda igual
    expect(out.rows.map((r) => r[col('personCedula')])).toEqual(['3001', '3002', '3003']);
    expect(out.rows[2][col('person.firstName')]).toBe('EVA');
  });

  it('volviendo cada valor a como era, queda igual que toReportRow (lo de antes)', () => {
    const out = compactReport(rows);
    const back = out.rows.map((r) =>
      r.map((v, i) => {
        const c = out.columns[i];
        if (v === null) return null;
        if (out.dict[c]) return out.dict[c][v as number];
        if (out.time.includes(c)) return new Date(v as number);
        return v;
      }),
    );
    expect(back).toEqual(rows.map(toReportRow));
  });
});

describe('REPORT_SETS — solo lo que necesita cada informe (punto 58)', () => {
  const at = new Date('2026-10-14T13:20:05.123Z');
  const rows = [
    { leaderCedula: '2001', crossStatus: 'found', photoStatus: 'approved', votingDepartment: 'ATLANTICO', votingMunicipality: 'BARRANQUILLA', votingLocality: 'RIOMAR', registeredAt: at },
    { leaderCedula: '2002', crossStatus: 'not_found', photoStatus: null, votingDepartment: null, votingMunicipality: null, votingLocality: null, registeredAt: at },
  ];

  it('«resumen»: 7 columnas, sin nombres, celulares, direcciones ni cédulas de nadie', () => {
    const out = compactReport(rows, REPORT_SETS.resumen);
    expect(out.columns).toEqual(['leaderCedula', 'crossStatus', 'photoStatus', 'votingDepartment', 'votingMunicipality', 'votingLocality', 'registeredAt']);
    expect(out.columns.some((c) => c.startsWith('person.') || c === 'personCedula' || c === 'votingAddress')).toBe(false);
    expect(out.time).toEqual(['registeredAt']);
    expect(out.dict.leaderCedula).toEqual(['2001', '2002']);
    expect(out.rows[0]).toEqual([0, 0, 0, 0, 0, 0, at.getTime()]);
    expect(out.rows[1]).toEqual([1, 1, null, null, null, null, at.getTime()]);
  });

  it('la consulta no toca la tabla de personas y va en el mismo orden', () => {
    expect(reportSetSql('resumen')).toBe(
      'SELECT a."leaderCedula", a."crossStatus", a."photoStatus", a."votingDepartment", a."votingMunicipality", a."votingLocality", a."registeredAt" FROM affiliates a ORDER BY a."registeredAt", a.ctid',
    );
    expect(isReportSet('resumen')).toBe(true);
    expect(isReportSet('constructor')).toBe(false);
    expect(isReportSet(['resumen'])).toBe(false);
  });

  // Punto 68: Consolidado, Distribución por puesto y Puestos de votación por coordinador
  it('«conteos»: zona, puesto, dirección del puesto y mesa, y tampoco nada de la persona', () => {
    expect(isReportSet('conteos')).toBe(true);
    const cols: readonly string[] = REPORT_SETS.conteos;
    expect(cols).toEqual(expect.arrayContaining([...REPORT_SETS.resumen, 'votingZone', 'votingPlace', 'votingAddress', 'votingTable']));
    expect(cols.some((c) => c.startsWith('person.') || c === 'personCedula')).toBe(false);
    expect(reportSetSql('conteos')).not.toContain('persons');
    const out = compactReport([{ ...rows[0], votingZone: '01', votingPlace: 'COLEGIO', votingAddress: 'CALLE 1', votingTable: '5' }], REPORT_SETS.conteos);
    expect(out.columns).toEqual(REPORT_SETS.conteos);
    expect(out.dict.votingPlace).toEqual(['COLEGIO']);
  });
});
