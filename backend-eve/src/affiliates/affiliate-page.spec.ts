import { describe, it, expect } from 'vitest';
import { parseAffiliatePageQuery, orderByFor, toLeaderCounts, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './affiliate-page.js';

describe('parseAffiliatePageQuery', () => {
  it('sin parámetros: primera página de 200, por nombre ascendente, sin filtros', () => {
    expect(parseAffiliatePageQuery({})).toEqual({
      search: '',
      leaderCedula: null,
      photoStatus: null,
      sort: 'name',
      dir: 'ASC',
      limit: DEFAULT_PAGE_SIZE,
      offset: 0,
    });
  });

  it('respeta filtros válidos y recorta el texto de búsqueda', () => {
    const q = parseAffiliatePageQuery({ search: '  ana ', leaderCedula: '2001', photoStatus: 'uploaded', sort: 'leader', dir: 'desc', limit: '50', offset: '100' });
    expect(q).toEqual({ search: 'ana', leaderCedula: '2001', photoStatus: 'uploaded', sort: 'leader', dir: 'DESC', limit: 50, offset: 100 });
  });

  it('"todos" en el filtro de líder es lo mismo que no filtrar (así lo manda la pantalla)', () => {
    expect(parseAffiliatePageQuery({ leaderCedula: 'todos' }).leaderCedula).toBeNull();
  });

  it('valores raros no rompen nada ni permiten bajar la base entera', () => {
    const q = parseAffiliatePageQuery({ photoStatus: 'DROP TABLE', sort: 'password', limit: '999999', offset: '-5' });
    expect(q.photoStatus).toBeNull();
    expect(q.sort).toBe('name');
    expect(q.limit).toBe(MAX_PAGE_SIZE);
    expect(q.offset).toBe(0);
    expect(parseAffiliatePageQuery({ limit: 'abc' }).limit).toBe(DEFAULT_PAGE_SIZE);
  });
});

describe('orderByFor', () => {
  it('ordena como lo hacía el navegador (minúsculas, letra por letra) y desempata por cédula', () => {
    expect(orderByFor('name')[0]).toContain('COLLATE "C"');
    expect(orderByFor('name').at(-1)).toBe('a."personCedula"');
    expect(orderByFor('leader').at(-1)).toBe('a."personCedula"');
    expect(orderByFor('status')).toEqual(['a."photoStatus"', 'a."personCedula"']);
    // La cédula como número: primero el largo y después la cédula
    expect(orderByFor('cedula')).toEqual(['length(a."personCedula")', 'a."personCedula"']);
  });
});

describe('toLeaderCounts', () => {
  it('pasa los COUNT de Postgres (texto) a números', () => {
    expect(toLeaderCounts({ leaderCedula: '2001', total: '50', found: '30', notFound: '5', notCrossed: '15', pending: '10', uploaded: '5', approved: '30', rejected: '5' })).toEqual({
      leaderCedula: '2001', total: 50, found: 30, notFound: 5, notCrossed: 15, pending: 10, uploaded: 5, approved: 30, rejected: 5,
    });
  });
});
