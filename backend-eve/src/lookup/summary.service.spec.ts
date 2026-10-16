import { describe, it, expect, vi } from 'vitest';
import { SummaryService, toSummary, birthdayDaysFor, toBirthdaysToday } from './summary.service.js';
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
      birthdaysToday: [],
    });
  });

  it('una base vacía (o un campo que no vino) da ceros, nunca NaN', () => {
    const summary = toSummary({ affiliates: null, groups: 'abc' });
    expect(summary.structure).toEqual({ groups: 0, coordinators: 0, leaders: 0, affiliates: 0 });
    expect(summary.calls.total).toBe(0);
  });
});

describe('cumpleaños de hoy (hora de Colombia)', () => {
  it('el día de Colombia, aunque en UTC ya sea mañana', () => {
    expect(birthdayDaysFor(new Date('2026-10-16T15:00:00Z'))).toEqual({ month: 10, days: [16] });
    expect(birthdayDaysFor(new Date('2026-10-17T03:00:00Z'))).toEqual({ month: 10, days: [16] }); // 10 p. m. del 16 en Colombia
  });

  it('el 29 de febrero se celebra el 28 en años no bisiestos', () => {
    expect(birthdayDaysFor(new Date('2027-02-28T15:00:00Z'))).toEqual({ month: 2, days: [28, 29] });
    expect(birthdayDaysFor(new Date('2028-02-28T15:00:00Z'))).toEqual({ month: 2, days: [28] });
    expect(birthdayDaysFor(new Date('2028-02-29T15:00:00Z'))).toEqual({ month: 2, days: [29] });
  });

  it('nombre y rol (la misma persona puede ser Coordinador y Líder)', () => {
    expect(
      toBirthdaysToday([
        { cedula: '1', firstName: 'ANA', lastName: 'RUIZ', is_coordinator: true, is_leader: true },
        { cedula: '2', firstName: 'LUIS', lastName: null, is_coordinator: false, is_leader: true },
      ]),
    ).toEqual([
      { cedula: '1', name: 'ANA RUIZ', roles: ['Coordinador', 'Líder'] },
      { cedula: '2', name: 'LUIS', roles: ['Líder'] },
    ]);
  });
});

describe('SummaryService', () => {
  it('una consulta de conteos (no baja filas) y una de quién cumple hoy', async () => {
    const repo = mockRepository<Affiliate>();
    vi.mocked(repo.manager.query).mockImplementation(async (sql: string) =>
      sql.includes('birthDate')
        ? [{ cedula: '9', firstName: 'ANA', lastName: 'RUIZ', is_coordinator: false, is_leader: true }]
        : [{ affiliates: '8', photo_uploaded: '2' }],
    );
    const summary = await new SummaryService(repo).getSummary(new Date('2026-10-16T15:00:00Z'));
    expect(repo.manager.query).toHaveBeenCalledTimes(2);
    expect(repo.manager.query).toHaveBeenCalledWith(expect.stringContaining('birthDate'), [10, [16]]);
    expect(summary.structure.affiliates).toBe(8);
    expect(summary.photos.uploaded).toBe(2);
    expect(summary.birthdaysToday).toEqual([{ cedula: '9', name: 'ANA RUIZ', roles: ['Líder'] }]);
  });
});
