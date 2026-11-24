import { describe, it, expect } from 'vitest';
import {
  compactReport,
  isReportSet,
  MAX_SCOPE_COORDINATORS,
  parseReportScope,
  REPORT_COLUMNS,
  REPORT_DATA_SQL,
  REPORT_SETS,
  reportSetSql,
  reportSql,
  toReportRow,
} from './affiliate-report-data.js';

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

// Punto 68: Cumpleaños y edades, sin la dirección ni el puesto
describe('«cumpleanos»', () => {
  it('trae nombre, celular, barrio, sexo y fecha de nacimiento; no la dirección, el correo ni el puesto', () => {
    const cols: readonly string[] = REPORT_SETS.cumpleanos;
    expect(cols).toEqual(expect.arrayContaining(['personCedula', 'leaderCedula', 'person.phone', 'person.neighborhood', 'person.sex', 'person.birthDate']));
    for (const no of ['person.address', 'person.email', 'person.phone2', 'votingPlace', 'votingAddress', 'votingTable']) expect(cols).not.toContain(no);
  });

  it('la consulta lee la persona y la fecha de nacimiento como texto, en el mismo orden', () => {
    const sql = reportSetSql('cumpleanos');
    expect(sql).toContain('JOIN persons p ON p.cedula = a."personCedula"');
    expect(sql).toContain('p."birthDate"::text AS "birthDate"');
    expect(sql).not.toContain('address');
    expect(sql.endsWith('ORDER BY a."registeredAt", a.ctid')).toBe(true);
  });
});

// Punto 68: los listados piden solo lo que van a ver
describe('parseReportScope', () => {
  it('sin coordinadores ni estado: toda la campaña (null)', () => {
    expect(parseReportScope({})).toBeNull();
    expect(parseReportScope(undefined)).toBeNull();
    expect(parseReportScope({ set: 'resumen', fresh: '1' })).toBeNull();
  });

  it('los coordinadores, sin repetir ni espacios; y el estado «no encontrado»', () => {
    expect(parseReportScope({ coordinators: ' 101, 102,101,,' })).toEqual({ coordinators: ['101', '102'] });
    expect(parseReportScope({ status: 'not_found' })).toEqual({ status: 'not_found' });
    expect(parseReportScope({ coordinators: '7', status: 'not_found' })).toEqual({ coordinators: ['7'], status: 'not_found' });
  });

  it('dice qué está mal con palabras de la pantalla', () => {
    expect(() => parseReportScope({ coordinators: '' })).toThrow('Elige al menos un coordinador.');
    expect(() => parseReportScope({ coordinators: '12,abc' })).toThrow('Hay una cédula de coordinador que no es válida.');
    expect(() => parseReportScope({ coordinators: "1' OR '1'='1" })).toThrow('no es válida');
    expect(() => parseReportScope({ coordinators: ['1', '2'] })).toThrow('no es válida');
    const many = Array.from({ length: MAX_SCOPE_COORDINATORS + 1 }, (_, i) => String(1000 + i)).join(',');
    expect(() => parseReportScope({ coordinators: many })).toThrow(`máximo ${MAX_SCOPE_COORDINATORS}`);
    expect(() => parseReportScope({ status: 'found' })).toThrow('Ese estado del censo no se puede pedir aquí.');
    expect(() => parseReportScope({ status: ['not_found'] })).toThrow('no se puede pedir');
  });
});

describe('reportSql', () => {
  it('sin recorte y con todas las columnas, lee lo mismo que REPORT_DATA_SQL', () => {
    const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
    const { sql, params } = reportSql(REPORT_COLUMNS);
    expect(params).toEqual([]);
    // Las mismas columnas y en el mismo orden (la de siempre escribe algunas sin comillas)
    const cols = (s: string) =>
      squash(s)
        .replace(/^SELECT (.*) FROM .*$/, '$1')
        .split(', ')
        .map((c) => c.replace(/"/g, ''));
    expect(cols(sql)).toEqual(cols(REPORT_DATA_SQL));
    expect(sql).toContain('FROM affiliates a JOIN persons p ON p.cedula = a."personCedula" ORDER BY a."registeredAt", a.ctid');
  });

  it('los coordinadores y el estado van como parámetros, nunca dentro del texto', () => {
    const { sql, params } = reportSql(REPORT_COLUMNS, { coordinators: ['101', '102'], status: 'not_found' });
    expect(params).toEqual([['101', '102'], 'not_found']);
    expect(sql).toContain('JOIN leaders l ON l."personCedula" = a."leaderCedula"');
    expect(sql).toContain('WHERE l."coordinatorCedula" = ANY($1) AND a."crossStatus" = $2');
    expect(sql).not.toContain('101');
    expect(sql.endsWith('ORDER BY a."registeredAt", a.ctid')).toBe(true);
  });

  it('con solo el estado, sin la tabla de líderes', () => {
    const { sql, params } = reportSql(REPORT_SETS.resumen, { status: 'not_found' });
    expect(params).toEqual(['not_found']);
    expect(sql).not.toContain('leaders');
    expect(sql).not.toContain('persons');
    expect(sql).toContain('WHERE a."crossStatus" = $1');
  });
});

// Punto 71: No encontrados, solo lo que muestra, descarga y ordena
describe('«noencontrados»', () => {
  it('trae cédula, nombre, celular, barrio, líder y registro; no la dirección, el correo, el sexo ni la fecha de nacimiento', () => {
    const cols: readonly string[] = REPORT_SETS.noencontrados;
    expect(cols).toEqual(
      expect.arrayContaining(['personCedula', 'leaderCedula', 'crossStatus', 'registeredAt', 'person.firstName', 'person.lastName', 'person.phone', 'person.neighborhood']),
    );
    for (const no of ['person.address', 'person.email', 'person.phone2', 'person.sex', 'person.birthDate', 'person.municipality']) expect(cols).not.toContain(no);
    expect(isReportSet('noencontrados')).toBe(true);
  });

  it('con ?status=not_found: solo los no encontrados y esas columnas', () => {
    const { sql, params } = reportSql(REPORT_SETS.noencontrados, { status: 'not_found' });
    expect(params).toEqual(['not_found']);
    expect(sql).toContain('JOIN persons p ON p.cedula = a."personCedula"');
    expect(sql).toContain('WHERE a."crossStatus" = $1');
    expect(sql).not.toMatch(/address|email|"birthDate"/);
  });
});
