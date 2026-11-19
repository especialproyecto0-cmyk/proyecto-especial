import { describe, it, expect, vi, afterEach } from 'vitest';
import type { DataSource } from 'typeorm';
import { tenantStorage } from '../tenancy/tenant-context.js';
import {
  canUseSearchIndex,
  ensureSearchIndex,
  likePattern,
  markSearchIndexReady,
  personSearchCondition,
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
    expect(likePattern('  50%_x\\ ')).toBe('%50\\%\\_x\\\\%');
  });

  it('la condición busca en todos los datos juntos, sin tildes ni mayúsculas', () => {
    expect(personSearchCondition('p', ':like')).toBe(
      'public.eve_search_text(p."cedula", p."firstName", p."lastName", p."phone", p."phone2", p."email", p."address", p."neighborhood") LIKE public.eve_norm(:like)',
    );
  });

  it('usa el índice solo con 3 letras o más y con el índice de esa campaña listo', () => {
    markSearchIndexReady(91);
    expect(canUseSearchIndex('mar')).toBe(false); // sin campaña
    expect(inCampaign(91, () => canUseSearchIndex('mar'))).toBe(true);
    expect(inCampaign(91, () => canUseSearchIndex(' ma '))).toBe(false);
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
