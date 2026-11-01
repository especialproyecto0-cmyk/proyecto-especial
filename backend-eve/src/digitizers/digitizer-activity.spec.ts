import { describe, expect, it } from 'vitest';
import { assembleDigitizerDays, DigitizerDayRow } from './digitizer-activity.js';

const row = (r: Partial<DigitizerDayRow>): DigitizerDayRow => ({ day: '2026-10-14', kind: 'affiliates', coordinator: null, a: 0, b: 0, c: 0, first: null, last: null, ...r });

describe('el calendario de un digitador', () => {
  it('lo que digitó: afiliados (planilla y directo), líderes y coordinadores, con la hora del primero y del último', () => {
    const [d] = assembleDigitizerDays([
      row({ kind: 'affiliates', a: 81, first: '2026-10-14T13:20:00Z', last: '2026-10-14T18:45:00Z' }),
      row({ kind: 'affiliatesDirect', a: 2, first: '2026-10-14T13:05:00Z', last: '2026-10-14T14:00:00Z' }),
      row({ kind: 'leaders', a: 3, first: '2026-10-14T15:00:00Z', last: '2026-10-14T19:10:00Z' }),
      row({ kind: 'coordinators', a: 1 }),
    ]);
    expect(d).toMatchObject({ typed: 87, affiliates: 83, leaders: 3, coordinators: 1, firstAt: '2026-10-14T13:05:00.000Z', lastAt: '2026-10-14T19:10:00.000Z' });
    // Lo que no va por planilla queda en la base de una vez
    expect(d.inBase).toBe(6);
    expect(d.login).toBe(true);
  });

  it('lo que integró el admin de sus planillas, lo que verificó de cada coordinador, los frenos y los días que entró', () => {
    const names = new Map([
      ['1040000001', 'CARLOS RUIZ ORTIZ'],
      ['1040000002', 'MARTA DIAZ DIAZ'],
    ]);
    const days = assembleDigitizerDays(
      [
        row({ day: '2026-10-16', kind: 'integrated', a: 232, b: 6 }),
        row({ day: '2026-10-15', kind: 'verified', coordinator: '1040000001', a: 16, b: 0, c: 4 }),
        row({ day: '2026-10-15', kind: 'verified', coordinator: '1040000002', a: 3, b: 2, c: 4 }),
        row({ day: '2026-10-15', kind: 'alerts', a: 2 }),
        row({ day: '2026-10-22', kind: 'login', a: 1 }),
        // Un día con todo en ceros (deshizo lo único) no sale
        row({ day: '2026-10-23', kind: 'verified', coordinator: '1040000001', a: 0 }),
      ],
      names,
    );
    expect(days.map((d) => d.day)).toEqual(['2026-10-15', '2026-10-16', '2026-10-22']);
    expect(days[0]).toMatchObject({ approved: 19, notIn: 2, returned: 8, alerts: 2, login: true, typed: 0 });
    expect(days[0].byCoordinator).toEqual([
      { cedula: '1040000001', name: 'CARLOS RUIZ ORTIZ', approved: 16, notIn: 0, returned: 4 },
      { cedula: '1040000002', name: 'MARTA DIAZ DIAZ', approved: 3, notIn: 2, returned: 4 },
    ]);
    expect(days[1]).toMatchObject({ integrated: 232, inBase: 232, crossed: 6, login: false });
    expect(days[2]).toMatchObject({ login: true, typed: 0 });
  });

  it('lo que verificó de otra campaña antes de integrarla: aparte, con su nombre, y suma en lo verificado', () => {
    const names = new Map([
      ['1040000001', 'CARLOS RUIZ ORTIZ'],
      ['campaign:3', 'Edil · Localidad Norte'],
    ]);
    const [d] = assembleDigitizerDays(
      [
        row({ day: '2026-10-20', kind: 'verified', coordinator: '1040000001', a: 40, b: 2 }),
        row({ day: '2026-10-20', kind: 'verifiedCampaign', coordinator: 'campaign:3', a: 310, b: 12, c: 8 }),
      ],
      names,
    );
    expect(d).toMatchObject({ approved: 350, notIn: 14, returned: 8, otherCampaign: 330, login: true });
    expect(d.byCoordinator[1]).toEqual({ cedula: 'campaign:3', name: 'Edil · Localidad Norte', approved: 310, notIn: 12, returned: 8, campaign: true, sourceId: 3 });
  });
});
