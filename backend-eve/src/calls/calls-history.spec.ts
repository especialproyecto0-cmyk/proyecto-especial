import { describe, it, expect } from 'vitest';
import { callsHistoryWhere, hasHistoryFilters, parseCallsHistoryQuery, toHistoryCall, toHistoryExcelRow, type HistoryRow } from './calls-history.js';

const row = (over: Partial<HistoryRow> = {}): HistoryRow => ({
  id: 9,
  personCedula: '3001',
  result: 'confirmado',
  note: 'Vota en la 12',
  callbackAt: null,
  calledAt: new Date('2026-11-18T23:30:00Z'),
  callerCedula: '7001',
  firstName: 'ANA',
  lastName: 'PÉREZ',
  phone: '3001234567',
  callerFirstName: 'LUIS',
  callerLastName: 'GÓMEZ',
  isAffiliate: true,
  leaderCedula: '2001',
  leaderFirstName: 'DIEGO',
  leaderLastName: 'RUIZ',
  coordinatorCedula: '1001',
  coordinatorFirstName: 'CARLOS',
  coordinatorLastName: 'MARTÍNEZ',
  ...over,
});

describe('parseCallsHistoryQuery', () => {
  it('limpia lo que llega: «todos» es sin filtro, resultados y fechas válidos, página con tope', () => {
    const q = parseCallsHistoryQuery({
      search: '  ana ',
      result: 'confirmado',
      callerCedula: 'todos',
      coordinatorCedula: '1001',
      dateFrom: '2026-11-01',
      dateTo: '2026-13-45',
      limit: '5000',
      offset: '-3',
    });
    expect(q).toMatchObject({ search: 'ana', result: 'confirmado', callerCedula: null, coordinatorCedula: '1001', dateFrom: '2026-11-01', dateTo: null, limit: 200, offset: 0 });
    expect(parseCallsHistoryQuery({ result: 'cualquier cosa' }).result).toBeNull();
    expect(parseCallsHistoryQuery({}).limit).toBe(50);
    expect(hasHistoryFilters(parseCallsHistoryQuery({}))).toBe(false);
    expect(hasHistoryFilters(q)).toBe(true);
  });
});

describe('callsHistoryWhere', () => {
  it('sin filtros, nada', () => {
    expect(callsHistoryWhere(parseCallsHistoryQuery({}), false)).toEqual({ sql: '', params: [] });
  });

  it('cada filtro con su parámetro; coordinador y líder por las personas de cada uno', () => {
    const { sql, params } = callsHistoryWhere(
      parseCallsHistoryQuery({ result: 'buzon', callerCedula: '7001', coordinatorCedula: '1001', leaderCedula: '2001' }),
      false,
    );
    expect(sql).toBe(
      'WHERE c.result = $1 AND c."callerCedula" = $2' +
        ' AND c."personCedula" IN (SELECT sa."personCedula" FROM affiliates sa JOIN leaders sl ON sl."personCedula" = sa."leaderCedula" WHERE sl."coordinatorCedula" = $3)' +
        ' AND c."personCedula" IN (SELECT sa2."personCedula" FROM affiliates sa2 WHERE sa2."leaderCedula" = $4)',
    );
    expect(params).toEqual(['buzon', '7001', '1001', '2001']);
  });

  it('lo buscado: palabra por palabra, con el índice o sin él; % y _ cuentan como letras', () => {
    const indexed = callsHistoryWhere(parseCallsHistoryQuery({ search: 'Pérez ana' }), true);
    expect(indexed.sql).toContain('sp.cedula = ANY(ARRAY(SELECT ps.cedula FROM persons ps WHERE (public.eve_search_text(ps.');
    expect(indexed.params).toEqual(['%perez%', '%ana%']);
    const plain = callsHistoryWhere(parseCallsHistoryQuery({ search: '10_0' }), false);
    expect(plain.sql).toContain(`concat_ws(' ', sp."cedula", sp."firstName", sp."lastName"`);
    expect(plain.sql).toContain('ILIKE $1');
    expect(plain.params).toEqual(['%10\\_0%']);
  });

  it('las fechas son días de Colombia, hasta el final del día «hasta»', () => {
    const { sql, params } = callsHistoryWhere(parseCallsHistoryQuery({ dateFrom: '2026-11-01', dateTo: '2026-11-18' }), false);
    expect(sql).toContain(`c."calledAt" >= (($1::date)::timestamp AT TIME ZONE 'America/Bogota') AT TIME ZONE current_setting('TimeZone')`);
    expect(sql).toContain(`c."calledAt" < (($2::date + 1)::timestamp AT TIME ZONE 'America/Bogota') AT TIME ZONE current_setting('TimeZone')`);
    expect(params).toEqual(['2026-11-01', '2026-11-18']);
  });

  it('los parámetros pueden empezar después de otros', () => {
    expect(callsHistoryWhere(parseCallsHistoryQuery({ result: 'buzon' }), false, 3).sql).toBe('WHERE c.result = $3');
  });
});

describe('toHistoryCall y toHistoryExcelRow', () => {
  it('la misma forma que tenía cada llamada', () => {
    expect(toHistoryCall(row())).toEqual({
      id: 9,
      personCedula: '3001',
      affiliateName: 'ANA PÉREZ',
      affiliatePhone: '3001234567',
      result: 'confirmado',
      note: 'Vota en la 12',
      callbackAt: null,
      calledAt: new Date('2026-11-18T23:30:00Z'),
      callerName: 'LUIS GÓMEZ',
      callerCedula: '7001',
      leaderCedula: '2001',
      leaderName: 'DIEGO RUIZ',
      coordinatorCedula: '1001',
      coordinatorName: 'CARLOS MARTÍNEZ',
    });
  });

  it('si ya no es afiliado: sin líder ni coordinador; sin coordinador: «Sin asignar»', () => {
    expect(toHistoryCall(row({ isAffiliate: false })).leaderName).toBeNull();
    expect(toHistoryCall(row({ coordinatorCedula: null, coordinatorFirstName: null, coordinatorLastName: null })).coordinatorName).toBe('Sin asignar');
  });

  it('el Excel: el resultado en palabras y la hora de Colombia', () => {
    const excel = toHistoryExcelRow(row());
    expect(excel).toMatchObject({ CEDULA: '3001', NOMBRE: 'ANA PÉREZ', RESULTADO: 'Confirmado — sí apoya', LLAMADO_POR: 'LUIS GÓMEZ', COORDINADOR: 'CARLOS MARTÍNEZ' });
    // 23:30 en Londres son las 6:30 p. m. del mismo día en Colombia
    expect(excel.FECHA).toMatch(/18\/11\/2026/);
    expect(excel.FECHA).toMatch(/6:30/);
  });
});
