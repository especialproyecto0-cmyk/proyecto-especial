import { describe, it, expect } from 'vitest';
import { REPORT_COLUMNS, toReportRow } from './affiliate-report-data.js';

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
