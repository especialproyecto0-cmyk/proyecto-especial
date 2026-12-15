import { describe, it, expect, vi, afterEach } from 'vitest';
import type { DataSource } from 'typeorm';
import { tenantStorage } from '../tenancy/tenant-context.js';
import {
  allWords,
  canUseSearchIndex,
  ensureSearchIndex,
  likePattern,
  markSearchIndexReady,
  namedParams,
  normText,
  numberedParams,
  personFieldCondition,
  personSearchCondition,
  searchWords,
  wordPatterns,
  wordsCondition,
} from './person-search.js';

// Corre fn como si fuera una petición de esa campaña
const inCampaign = <T>(campaignId: number, fn: () => T) =>
  tenantStorage.run({ campaignId, dataSource: {} as DataSource }, fn);

// Una base de mentiras: anota cada consulta y contesta según lo que se pida
function fakeDb(state: {
  functions?: boolean;
  index?: 'valid' | 'invalid' | null;
  lockBusy?: number;
  failOn?: RegExp;
}) {
  const queries: string[] = [];
  let busy = state.lockBusy ?? 0;
  const runner = {
    connect: vi.fn(),
    release: vi.fn(),
    query: vi.fn((sql: string) => {
      queries.push(sql.replace(/\s+/g, ' ').trim());
      if (state.failOn?.test(sql))
        return Promise.reject(new Error('deadlock detected'));
      if (sql.includes('pg_try_advisory_lock'))
        return Promise.resolve([{ ok: busy-- <= 0 }]);
      if (sql.includes('to_regprocedure'))
        return Promise.resolve([{ exists: !!state.functions }]);
      if (sql.includes('indisvalid'))
        return Promise.resolve(
          state.index ? [{ valid: state.index === 'valid' }] : [],
        );
      return Promise.resolve([]);
    }),
  };
  const main = { createQueryRunner: () => runner } as unknown as DataSource;
  return { main, queries, runner };
}

afterEach(() => {
  vi.useRealTimers();
  markSearchIndexReady(91, false);
  markSearchIndexReady(92, false);
});

describe('Búsqueda rápida de personas', () => {
  it('el patrón toma %, _ y \\ como letras', () => {
    expect(likePattern('50%_x\\')).toBe('%50\\%\\_x\\\\%');
  });

  it('las palabras: sin tildes, en cualquier orden, la cédula con puntos junta, sin «de», «la»…', () => {
    expect(searchWords('  Ana  ROBLES ')).toEqual(['ana', 'robles']);
    expect(searchWords('Gómez Peña')).toEqual(['gomez', 'pena']);
    expect(searchWords('1.045.685')).toEqual(['1045685']);
    expect(searchWords('300 123 4567')).toEqual(['3001234567']);
    expect(searchWords('ana 1.045')).toEqual(['ana', '1045']);
    expect(searchWords('Punto QA 49-1')).toEqual(['punto', 'qa', '49-1']);
    expect(searchWords('maria de la cruz')).toEqual(['maria', 'cruz']);
    expect(searchWords('de la')).toEqual(['de', 'la']);
    expect(searchWords('  ')).toEqual([]);
    // Como mucho 8: un texto pegado no se vuelve cientos de condiciones
    expect(searchWords(Array.from({ length: 300 }, (_, i) => `palabra${i}`).join(' '))).toHaveLength(8);
  });

  it('con el índice: todos los datos juntos, sin tildes, palabra por palabra; las cortas solo se revisan', () => {
    const T = (a: string) =>
      `public.eve_search_text(${a}."cedula", ${a}."firstName", ${a}."lastName", ${a}."phone", ${a}."phone2", ${a}."email", ${a}."address", ${a}."neighborhood")`;
    // Una palabra: directo
    const one: unknown[] = ['x'];
    expect(personSearchCondition('p', 'Robles', numberedParams(one), true)).toBe(`(${T('p')} LIKE $2)`);
    expect(one).toEqual(['x', '%robles%']);
    // Varias: primero la lista de las que las tienen todas (la base no se equivoca de camino)
    const params: unknown[] = ['x'];
    expect(personSearchCondition('p', 'Ana Robles', numberedParams(params), true)).toBe(
      `p.cedula = ANY(ARRAY(SELECT ps.cedula FROM persons ps WHERE (${T('ps')} LIKE $2 AND ${T('ps')} LIKE $3)))`,
    );
    expect(params).toEqual(['x', '%ana%', '%robles%']);
    const named = namedParams();
    expect(personSearchCondition('p', 'ana ro', named.add, true, '"campaign_9".persons')).toBe(
      `p.cedula = ANY(ARRAY(SELECT ps.cedula FROM "campaign_9".persons ps WHERE (${T('ps')} LIKE :w0 AND strpos(${T('ps')}, :w1) > 0)))`,
    );
    expect(named.params).toEqual({ w0: '%ana%', w1: 'ro' });
    expect(personSearchCondition('p', '  ', named.add, true)).toBeNull();
  });

  it('sin el índice (o solo palabras cortas): como siempre en las columnas, palabra por palabra', () => {
    const plain = `concat_ws(' ', p."cedula", p."firstName", p."lastName", p."phone", p."phone2", p."email", p."address", p."neighborhood")`;
    const params: unknown[] = [];
    expect(personSearchCondition('p', 'ana robles', numberedParams(params), false)).toBe(`(${plain} ILIKE $1 AND ${plain} ILIKE $2)`);
    const short: unknown[] = [];
    expect(personSearchCondition('p', 'jo', numberedParams(short), true)).toBe(`(${plain} ILIKE $1)`);
    expect(short).toEqual(['%jo%']);
  });

  it('un dato de la persona (el barrio): el índice trae y después se revisa ese dato', () => {
    const params: unknown[] = [];
    const sql = personFieldCondition('p', 'p.neighborhood', 'las delicias', numberedParams(params), true);
    expect(sql).toContain('public.eve_search_text(p.');
    expect(sql).toContain(`public.eve_norm(concat_ws(' ', p.neighborhood)) LIKE $2`);
    expect(params).toEqual(['%delicias%', '%delicias%']);
    const plain: unknown[] = [];
    expect(personFieldCondition('p', 'p.neighborhood', 'delicias', numberedParams(plain), false)).toBe('(p.neighborhood ILIKE $1)');
  });

  it('otros textos: palabra por palabra sin tildes, con un parámetro por palabra o todas en uno', () => {
    const params: unknown[] = [];
    expect(wordsCondition(normText('n.text', 'n."personName"'), 'reunión robles', numberedParams(params))).toBe(
      `(public.eve_norm(concat_ws(' ', n.text, n."personName")) LIKE $1 AND public.eve_norm(concat_ws(' ', n.text, n."personName")) LIKE $2)`,
    );
    expect(params).toEqual(['%reunion%', '%robles%']);
    expect(wordsCondition('t', '', numberedParams([]))).toBeNull();
    expect(wordPatterns('Ana  50%')).toEqual(['%ana%', '%50\\%%']);
    expect(allWords('t', '$1')).toBe('NOT EXISTS (SELECT 1 FROM unnest($1::text[]) AS w(pattern) WHERE t NOT LIKE w.pattern)');
  });

  it('usa el índice solo con 3 letras o más y con el índice de esa campaña listo', () => {
    markSearchIndexReady(91);
    expect(canUseSearchIndex('mar')).toBe(false); // sin campaña
    expect(inCampaign(91, () => canUseSearchIndex('mar'))).toBe(true);
    expect(inCampaign(91, () => canUseSearchIndex(' ma '))).toBe(false);
    expect(inCampaign(91, () => canUseSearchIndex('ma ro'))).toBe(false); // solo palabras cortas
    expect(inCampaign(91, () => canUseSearchIndex('ana ro'))).toBe(true);
    expect(inCampaign(92, () => canUseSearchIndex('martinez'))).toBe(false);
  });
});

describe('Armar el índice de búsqueda', () => {
  it('la primera vez: extensiones, funciones e índice, con candado; queda listo', async () => {
    const { main, queries, runner } = fakeDb({ functions: false, index: null });
    await ensureSearchIndex(main, 91, 'campaign_91');
    expect(queries[0]).toContain('pg_try_advisory_lock');
    expect(
      queries.some((q) =>
        q.startsWith('CREATE EXTENSION IF NOT EXISTS pg_trgm'),
      ),
    ).toBe(true);
    expect(
      queries.some((q) => q.startsWith('CREATE FUNCTION public.eve_norm')),
    ).toBe(true);
    expect(
      queries.some((q) =>
        q.startsWith('CREATE FUNCTION public.eve_search_text'),
      ),
    ).toBe(true);
    expect(queries).toContain(
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS "persons_search_trgm" ON "campaign_91".persons USING gin (public.eve_search_text(persons."cedula", persons."firstName", persons."lastName", persons."phone", persons."phone2", persons."email", persons."address", persons."neighborhood") public.gin_trgm_ops)',
    );
    // El de «Actividad en vivo» del mapa: solo los que ya tienen foto (punto 56)
    expect(queries).toContain(
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS "affiliates_uploaded_at" ON "campaign_91".affiliates ("uploadedAt") WHERE "uploadedAt" IS NOT NULL',
    );
    // El del historial de llamadas, las más nuevas primero (punto 58)
    expect(queries).toContain('CREATE INDEX CONCURRENTLY IF NOT EXISTS "call_logs_called_at" ON "campaign_91".call_logs ("calledAt", id)');
    expect(queries.at(-1)).toContain('pg_advisory_unlock');
    expect(runner.release).toHaveBeenCalled();
    expect(inCampaign(91, () => canUseSearchIndex('martinez'))).toBe(true);
  });

  it('si ya está, no rehace nada (ni las funciones)', async () => {
    const { main, queries } = fakeDb({ functions: true, index: 'valid' });
    await ensureSearchIndex(main, 91, 'campaign_91');
    expect(queries.some((q) => /CREATE (FUNCTION|INDEX)|DROP/.test(q))).toBe(
      false,
    );
    expect(inCampaign(91, () => canUseSearchIndex('martinez'))).toBe(true);
  });

  it('si quedó a medio armar, lo borra y lo rehace', async () => {
    const { main, queries } = fakeDb({ functions: true, index: 'invalid' });
    await ensureSearchIndex(main, 91, 'campaign_91');
    const drop = queries.findIndex((q) =>
      q.startsWith(
        'DROP INDEX CONCURRENTLY IF EXISTS "campaign_91"."persons_search_trgm"',
      ),
    );
    const create = queries.findIndex((q) =>
      q.startsWith('CREATE INDEX CONCURRENTLY'),
    );
    expect(drop).toBeGreaterThan(-1);
    expect(create).toBeGreaterThan(drop);
  });

  it('con otro servidor armándolo, espera su turno sin quedarse esperando en la base', async () => {
    vi.useFakeTimers();
    const { main, queries } = fakeDb({
      functions: true,
      index: 'valid',
      lockBusy: 2,
    });
    const done = ensureSearchIndex(main, 91, 'campaign_91');
    await vi.advanceTimersByTimeAsync(2_000);
    await done;
    expect(
      queries.filter((q) => q.includes('pg_try_advisory_lock')),
    ).toHaveLength(3);
    expect(queries.some((q) => q.includes('SELECT pg_advisory_lock'))).toBe(
      false,
    );
    expect(inCampaign(91, () => canUseSearchIndex('martinez'))).toBe(true);
  });

  it('si falla: se busca como siempre, suelta el candado y lo vuelve a intentar en un minuto', async () => {
    vi.useFakeTimers();
    const db = fakeDb({ functions: true, index: null, failOn: /CREATE INDEX/ });
    await ensureSearchIndex(db.main, 92, 'campaign_92');
    expect(inCampaign(92, () => canUseSearchIndex('martinez'))).toBe(false);
    expect(db.queries.at(-1)).toContain('pg_advisory_unlock');
    expect(db.runner.release).toHaveBeenCalled();

    // Al minuto, otra vez (ahora sí sale)
    db.queries.length = 0;
    db.runner.query.mockImplementation((sql: string) => {
      db.queries.push(sql);
      if (sql.includes('pg_try_advisory_lock'))
        return Promise.resolve([{ ok: true }]);
      if (sql.includes('to_regprocedure'))
        return Promise.resolve([{ exists: true }]);
      return Promise.resolve([]);
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(
      db.queries.some((q) => q.includes('CREATE INDEX CONCURRENTLY')),
    ).toBe(true);
    expect(inCampaign(92, () => canUseSearchIndex('martinez'))).toBe(true);
  });
});

// Tanda A4, hallazgos n.º 176 y 178 de la sesión A
describe('Armar el índice de búsqueda: sin tomar conexiones mientras espera, y sin esperar sin fin', () => {
  it('mientras otro tiene el candado, suelta la conexión entre intento e intento', async () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const { main, runner } = fakeDb({ functions: true, index: 'valid', lockBusy: 2 });
    runner.connect.mockImplementation(() => void events.push('conecta'));
    runner.release.mockImplementation(() => void events.push('suelta'));
    const query = runner.query.getMockImplementation()!;
    runner.query.mockImplementation((sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) events.push('candado?');
      return query(sql);
    });
    const done = ensureSearchIndex(main, 91, 'campaign_91');
    await vi.advanceTimersByTimeAsync(2_000);
    await done;
    expect(events.slice(0, 8)).toEqual(['conecta', 'candado?', 'suelta', 'conecta', 'candado?', 'suelta', 'conecta', 'candado?']);
    expect(events.at(-1)).toBe('suelta');
  });
  it('al armarlo, espera a las consultas de antes como mucho 2 minutos', async () => {
    const { main, queries } = fakeDb({ functions: true, index: null });
    await ensureSearchIndex(main, 91, 'campaign_91');
    const limit = queries.indexOf("SET lock_timeout = '2min'");
    expect(limit).toBeGreaterThan(-1);
    expect(limit).toBeLessThan(queries.findIndex((q) => q.startsWith('CREATE INDEX CONCURRENTLY')));
    expect(queries).toContain('RESET lock_timeout');
  });
});
