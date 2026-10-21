import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  CampaignHits,
  ListCrossHit,
  LIST_CROSS_MAX,
  listCedulas,
  summarizeListCross,
} from './list-cross.js';

const hit = (over: Partial<ListCrossHit>): ListCrossHit => ({
  cedula: '1',
  name: null,
  role: 'affiliate',
  leaderCedula: null,
  leader: null,
  coordinator: null,
  group: null,
  votingPlace: null,
  votingTable: null,
  ...over,
});

describe('cruzar una lista con varias campañas', () => {
  it('la lista: solo cédulas de dígitos, sin repetidas, con tope', () => {
    expect(
      listCedulas(['123', 123, ' 456 ', '123', 'abc', '12.3', null, '']),
    ).toEqual(['123', '456']);
    expect(() => listCedulas([])).toThrow(BadRequestException);
    expect(() => listCedulas('123')).toThrow(BadRequestException);
    expect(() =>
      listCedulas(
        Array.from({ length: LIST_CROSS_MAX + 1 }, (_, i) => String(i + 1)),
      ),
    ).toThrow(/muy grande/);
  });

  it('cada cédula una vez, con su papel en cada campaña; por campaña y por líder', () => {
    const concejo: CampaignHits = {
      id: 1,
      name: 'Concejo',
      responsible: { username: 'admin.concejo', name: null },
      hits: [
        hit({
          cedula: '10',
          name: 'MARTA',
          leaderCedula: '90',
          leader: 'JORGE',
          coordinator: 'LUISA',
          votingPlace: 'IE San José',
          votingTable: '12',
        }),
        hit({
          cedula: '20',
          name: 'CARLOS',
          leaderCedula: '90',
          leader: 'JORGE',
          coordinator: 'LUISA',
        }),
        hit({ cedula: '30', name: 'ANA', role: 'coordinator' }),
      ],
      leaders: new Map([
        ['90', { name: 'JORGE', coordinator: 'LUISA', total: 8 }],
      ]),
    };
    const norte: CampaignHits = {
      id: 2,
      name: 'Edil Norte',
      responsible: null,
      hits: [
        hit({
          cedula: '10',
          name: 'MARTA E.',
          role: 'leader',
          coordinator: 'RAÚL',
        }),
      ],
      leaders: new Map(),
    };
    const r = summarizeListCross(
      ['10', '20', '30', '40', '50'],
      [norte, concejo],
    );
    expect([r.total, r.found, r.multi]).toEqual([5, 3, 1]);
    expect(r.notFound).toEqual(['40', '50']);
    expect(
      r.campaigns.map((c) => [
        c.name,
        c.found,
        c.affiliates,
        c.leaders,
        c.coordinators,
      ]),
    ).toEqual([
      ['Concejo', 3, 2, 0, 1],
      ['Edil Norte', 1, 0, 1, 0],
    ]);
    const marta = r.people.find((p) => p.cedula === '10')!;
    expect(marta.campaigns.map((c) => [c.id, c.role])).toEqual([
      [2, 'leader'],
      [1, 'affiliate'],
    ]);
    // El puesto: el primero que lo tenga
    expect([marta.votingPlace, marta.votingTable]).toEqual([
      'IE San José',
      '12',
    ]);
    expect(r.people.map((p) => p.cedula)).toEqual(['30', '20', '10']);
    expect(r.leaders).toEqual([
      {
        campaignId: 1,
        campaign: 'Concejo',
        cedula: '90',
        name: 'JORGE',
        coordinator: 'LUISA',
        matches: 2,
        total: 8,
        pct: 25,
      },
    ]);
  });
});
