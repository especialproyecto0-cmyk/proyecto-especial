import { describe, it, expect } from 'vitest';
import { toReviewSummaryRow, toReviewRow } from './affiliate-review.js';
import type { Affiliate } from './affiliate.entity.js';

describe('toReviewSummaryRow', () => {
  it('nombres de líder y coordinador + conteos como números', () => {
    expect(
      toReviewSummaryRow({
        leaderCedula: '2001', leaderFirstName: 'LUIS', leaderLastName: 'GOMEZ', coordinatorCedula: '1001',
        coordinatorFirstName: 'CARLOS', coordinatorLastName: 'MENDOZA', total: '10', approved: '4', rejected: '1', uploaded: '2', noPhoto: '3',
      }),
    ).toEqual({ leaderCedula: '2001', leaderName: 'LUIS GOMEZ', coordinatorCedula: '1001', coordinatorName: 'CARLOS MENDOZA', total: 10, approved: 4, rejected: 1, uploaded: 2, noPhoto: 3 });
  });

  it('sin coordinador o sin líder: los mismos textos que mostraba la pantalla', () => {
    const r = toReviewSummaryRow({ leaderCedula: '2001', leaderFirstName: null, coordinatorCedula: '1001', coordinatorFirstName: null, total: '1' });
    expect(r.leaderName).toBe('Sin líder');
    expect(r.coordinatorName).toBe('Sin coordinador');
    expect(r.coordinatorCedula).toBeNull();
  });
});

describe('toReviewRow', () => {
  it('nunca incluye teléfono, dirección ni email del líder o coordinador (el Revisor no debe verlos)', () => {
    const a = {
      personCedula: '3001',
      person: { firstName: 'ANA', lastName: 'RUIZ', phone: '300', address: 'CL 1', email: 'x@y.z' },
      photoPath: 'p.jpg', photoStatus: 'uploaded', votingPlace: 'COLEGIO', votingTable: '3', reviewedAt: null, reviewedByPerson: null,
      leader: {
        personCedula: '2001', person: { firstName: 'LUIS', lastName: 'GOMEZ', phone: '311', address: 'SECRETA', email: 'l@x.co' },
        coordinator: { personCedula: '1001', person: { firstName: 'CARLOS', lastName: 'MENDOZA', phone: '322', address: 'SECRETA' } },
      },
    } as unknown as Affiliate;
    const row = toReviewRow(a);
    expect(JSON.stringify(row.leader)).not.toMatch(/311|322|SECRETA|@/);
    expect(row.person).toEqual({ firstName: 'ANA', lastName: 'RUIZ', phone: '300', address: 'CL 1' });
  });
});
