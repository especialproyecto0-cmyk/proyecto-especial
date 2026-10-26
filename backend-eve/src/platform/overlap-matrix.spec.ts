import { describe, it, expect, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { CampaignOpsService } from './campaign-ops.service.js';
import type { TenancyService } from '../tenancy/tenancy.service.js';
import type { AutoCrossService } from '../census/auto-cross.service.js';
import type { BackupsService } from '../backups/backups.service.js';

// La base de mentira: lo que respondería la consulta de una sola pasada
function setup(rows: Array<{ a: number; b: number | null; n: number }>) {
  const campaigns = [1, 2, 5].map((id) => ({
    id,
    name: `Campaña ${id}`,
    type: 'edil',
  }));
  const query = vi.fn((sql: string) =>
    Promise.resolve(
      sql.includes('WITH p AS')
        ? rows
        : sql.includes('GROUP BY cid')
          ? rows
              .filter((r) => r.b === null)
              .map((r) => ({ id: r.a, total: r.n }))
          : [],
    ),
  );
  const ops = new CampaignOpsService(
    {
      refreshCampaigns: () => Promise.resolve(campaigns),
    } as unknown as TenancyService,
    { query } as unknown as DataSource,
    {} as AutoCrossService,
    {} as BackupsService,
  );
  return { ops, query };
}

describe('Cruzar › tabla de traslape', () => {
  it('de una sola consulta, con todas las parejas (también las que no comparten a nadie)', async () => {
    const { ops, query } = setup([
      { a: 1, b: null, n: 360 },
      { a: 2, b: null, n: 40 },
      { a: 5, b: null, n: 30000 },
      { a: 1, b: 5, n: 12 },
    ]);
    expect(await ops.overlapMatrix()).toEqual({
      campaigns: [
        {
          id: 1,
          name: 'Campaña 1',
          type: 'edil',
          responsible: null,
          total: 360,
        },
        {
          id: 2,
          name: 'Campaña 2',
          type: 'edil',
          responsible: null,
          total: 40,
        },
        {
          id: 5,
          name: 'Campaña 5',
          type: 'edil',
          responsible: null,
          total: 30000,
        },
      ],
      pairs: [
        { a: 1, b: 2, shared: 0 },
        { a: 1, b: 5, shared: 12 },
        { a: 2, b: 5, shared: 0 },
      ],
    });
    // Una sola consulta para todo (más la de los responsables), no una por pareja
    const overlap = query.mock.calls.filter(([sql]) =>
      sql.includes('campaign_1'),
    );
    expect(overlap.filter(([sql]) => sql.includes('WITH p AS'))).toHaveLength(
      1,
    );
    expect(
      overlap.filter(
        ([sql]) => sql.includes('JOIN (') && sql.includes('USING (c)'),
      ),
    ).toHaveLength(0);
  });

  it('«Con una lista» recibe las campañas con sus totales, sin calcular el traslape', async () => {
    const { ops, query } = setup([
      { a: 1, b: null, n: 360 },
      { a: 2, b: null, n: 40 },
      { a: 5, b: null, n: 30000 },
    ]);
    expect(
      (await ops.campaignsWithTotals()).map((c) => [c.id, c.total]),
    ).toEqual([
      [1, 360],
      [2, 40],
      [5, 30000],
    ]);
    expect(query.mock.calls.some(([sql]) => sql.includes('unnest(cids)'))).toBe(
      false,
    );
  });
});
