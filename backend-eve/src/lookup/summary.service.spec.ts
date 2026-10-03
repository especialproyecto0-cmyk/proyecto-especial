import { describe, it, expect, vi } from 'vitest';
import { SummaryService, toSummary } from './summary.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';

describe('toSummary', () => {
  it('pasa los COUNT de Postgres (texto) a números, agrupados por tema', () => {
    const summary = toSummary({
      groups: '2', coordinators: '3', leaders: '10', affiliates: '40',
      census_found: '30', census_not_found: '6', census_not_crossed: '4',
      photo_pending: '20', photo_uploaded: '5', photo_approved: '12', photo_rejected: '3',
      ped_ok: '4', ped_revisit: '2', ped_flagged: '1', ped_none: '3',
      aff_flagged: '7',
      calls_total: '15', calls_people: '9', calls_confirmed: '4',
    });
    expect(summary).toEqual({
      structure: { groups: 2, coordinators: 3, leaders: 10, affiliates: 40 },
      census: { found: 30, notFound: 6, notCrossed: 4 },
      photos: { pending: 20, uploaded: 5, approved: 12, rejected: 3 },
      leaderPedagogy: { ok: 4, revisit: 2, flagged: 1, notVisited: 3 },
      affiliatePedagogy: { flagged: 7 },
      calls: { total: 15, affiliatesCalled: 9, confirmed: 4 },
    });
  });

  it('una base vacía (o un campo que no vino) da ceros, nunca NaN', () => {
    const summary = toSummary({ affiliates: null, groups: 'abc' });
    expect(summary.structure).toEqual({ groups: 0, coordinators: 0, leaders: 0, affiliates: 0 });
    expect(summary.calls.total).toBe(0);
  });
});

describe('SummaryService', () => {
  it('hace UNA sola consulta de conteos (no baja filas) y la convierte', async () => {
    const repo = mockRepository<Affiliate>();
    vi.mocked(repo.manager.query).mockResolvedValue([{ affiliates: '8', photo_uploaded: '2' }]);
    const summary = await new SummaryService(repo).getSummary();
    expect(repo.manager.query).toHaveBeenCalledTimes(1);
    expect(summary.structure.affiliates).toBe(8);
    expect(summary.photos.uploaded).toBe(2);
  });
});
