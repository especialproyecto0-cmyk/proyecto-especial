import { describe, it, expect } from 'vitest';
import { parseCallingPageQuery, callingWhere, toCallingAffiliate, CALLING_PAGE_SIZE } from './calling-page.js';

describe('parseCallingPageQuery', () => {
  it('sin parámetros: primera página de 40, sin filtros', () => {
    expect(parseCallingPageQuery({})).toEqual({ search: '', status: null, coordinatorCedula: null, leaderCedula: null, limit: CALLING_PAGE_SIZE, offset: 0 });
  });

  it('"todos" equivale a no filtrar; estados inválidos se ignoran; el tamaño se acota', () => {
    const q = parseCallingPageQuery({ status: 'hackeo', coordinatorCedula: 'todos', leaderCedula: ' 2001 ', limit: '100000' });
    expect(q.status).toBeNull();
    expect(q.coordinatorCedula).toBeNull();
    expect(q.leaderCedula).toBe('2001');
    expect(q.limit).toBe(200);
    expect(parseCallingPageQuery({ status: 'sin_llamar' }).status).toBe('sin_llamar');
    expect(parseCallingPageQuery({ status: 'confirmado' }).status).toBe('confirmado');
  });
});

describe('callingWhere', () => {
  const base = parseCallingPageQuery({});
  it('sin filtros, sin WHERE', () => {
    expect(callingWhere(base)).toEqual({ sql: '', params: [] });
  });

  it('sin el índice: palabra por palabra en nombre, cédula, celular y barrio, un parámetro por palabra (sin texto pegado al SQL)', () => {
    const w = callingWhere({ ...base, search: "o'neil 50%" });
    expect(w.params).toEqual(["%o'neil%", '%50\\%%']);
    for (const field of ['p."firstName"', 'p."cedula"', 'p."phone"', 'p."neighborhood"']) expect(w.sql).toContain(field);
    expect(w.sql).toContain('ILIKE $1 AND ');
    expect(w.sql).not.toContain("o'neil");
  });

  it('con el índice: todos los datos juntos, sin tildes, palabra por palabra (las cortas se revisan aparte)', () => {
    const w = callingWhere({ ...base, search: "Martínez o'neil 50%" }, null, true);
    expect(w.params).toEqual(['%martinez%', "%o'neil%", '%50\\%%']);
    expect(w.sql).toBe(`WHERE p.cedula = ANY(ARRAY(SELECT ps.cedula FROM persons ps WHERE (public.eve_search_text(ps."cedula", ps."firstName", ps."lastName", ps."phone", ps."phone2", ps."email", ps."address", ps."neighborhood") LIKE $1 AND public.eve_search_text(ps."cedula", ps."firstName", ps."lastName", ps."phone", ps."phone2", ps."email", ps."address", ps."neighborhood") LIKE $2 AND public.eve_search_text(ps."cedula", ps."firstName", ps."lastName", ps."phone", ps."phone2", ps."email", ps."address", ps."neighborhood") LIKE $3)))`);
    const short = callingWhere({ ...base, search: 'ana ro' }, null, true);
    expect(short.params).toEqual(['%ana%', 'ro']);
    expect(short.sql).toBe(`WHERE p.cedula = ANY(ARRAY(SELECT ps.cedula FROM persons ps WHERE (public.eve_search_text(ps."cedula", ps."firstName", ps."lastName", ps."phone", ps."phone2", ps."email", ps."address", ps."neighborhood") LIKE $1 AND strpos(public.eve_search_text(ps."cedula", ps."firstName", ps."lastName", ps."phone", ps."phone2", ps."email", ps."address", ps."neighborhood"), $2) > 0)))`);
  });

  it('"sin llamar" = sin última llamada; un resultado = la última llamada fue esa', () => {
    expect(callingWhere({ ...base, status: 'sin_llamar' })).toEqual({ sql: 'WHERE lc.result IS NULL', params: [] });
    expect(callingWhere({ ...base, status: 'confirmado', leaderCedula: '2001' })).toEqual({
      sql: 'WHERE lc.result = $1 AND a."leaderCedula" = $2',
      params: ['confirmado', '2001'],
    });
  });

  it('un Llamador solo ve los afiliados de lo que le asignaron (coordinadores completos o líderes sueltos)', () => {
    const w = callingWhere({ ...base, status: 'confirmado' }, 'LLA-1');
    expect(w.params).toEqual(['confirmado', 'LLA-1']);
    expect(w.sql).toContain('a."leaderCedula" IN (');
    expect(w.sql).toContain('call_assignments');
    // La misma cédula del Llamador ($2) para las dos partes, sin texto pegado al SQL
    expect(w.sql.match(/"callerCedula" = \$2/g)).toHaveLength(2);
    expect(w.sql).not.toContain('LLA-1');
  });

  it('el Admin (sin llamador) no tiene ese límite', () => {
    expect(callingWhere(base, null)).toEqual({ sql: '', params: [] });
  });
});

describe('toCallingAffiliate', () => {
  it('misma forma que la lista completa de antes (la pantalla no cambia)', () => {
    const row = {
      personCedula: '3001', firstName: 'ANA', lastName: 'RUIZ', phone: '300', address: 'CL 1', neighborhood: 'CENTRO',
      leaderCedula: '2001', leaderFirstName: 'LUIS', leaderLastName: 'GOMEZ', coordinatorCedula: '1001', coordinatorFirstName: 'CARLOS', coordinatorLastName: 'MENDOZA',
      result: 'confirmado', calledAt: new Date('2026-10-01T10:00:00Z'), callerFirstName: 'PEPA', callerLastName: 'LOPEZ',
    };
    expect(toCallingAffiliate(row)).toEqual({
      personCedula: '3001',
      person: { cedula: '3001', firstName: 'ANA', lastName: 'RUIZ', phone: '300', address: 'CL 1', neighborhood: 'CENTRO' },
      leaderCedula: '2001',
      leaderName: 'LUIS GOMEZ',
      coordinatorCedula: '1001',
      coordinatorName: 'CARLOS MENDOZA',
      lastCall: { result: 'confirmado', calledAt: row.calledAt, callerName: 'PEPA LOPEZ' },
    });
    expect(toCallingAffiliate({ ...row, result: null }).lastCall).toBeNull();
  });
});
