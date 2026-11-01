import { describe, it, expect } from 'vitest';
import { compactReport, REPORT_COLUMNS, toReportRow } from './affiliate-report-data.js';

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
