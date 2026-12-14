import { describe, expect, it } from 'vitest';
import { ActivityDbRow, assembleDays, mergeEntries, plazoList, verifierHistory } from './coordinator-activity.js';

// 14 oct 2026, 10:00 a. m. en Colombia
const at = (iso: string) => new Date(iso);

describe('anotar la actividad', () => {
  it('junta lo del mismo día, coordinador y persona, con la hora del primero y del último que digitó', () => {
    const rows = mergeEntries([
      { coordinator: '1040000001', username: 'carlos', name: 'CARLOS RUIZ', role: 'coordinator', at: at('2026-10-14T13:10:00Z'), counts: { typed: 1 } },
      { coordinator: '1040000001', username: 'carlos', role: 'coordinator', at: at('2026-10-14T21:45:00Z'), counts: { typed: 1 } },
      { coordinator: '1040000001', username: 'carlos', role: 'coordinator', at: at('2026-10-14T15:00:00Z'), counts: { corrected: 1 } },
      { coordinator: '1040000001', username: 'carlos', role: 'coordinator', at: at('2026-10-14T12:00:00Z'), login: true },
      { coordinator: '1040000001', username: 'ana', name: 'ANA GÓMEZ', role: 'verifier', at: at('2026-10-14T16:00:00Z'), counts: { returned: 12 } },
    ]);
    expect(rows).toHaveLength(2);
    const carlos = rows.find((r) => r.username === 'carlos')!;
    expect(carlos.day).toBe('2026-10-14');
    expect(carlos.name).toBe('CARLOS RUIZ');
    expect(carlos.counts).toMatchObject({ typed: 2, corrected: 1 });
    expect(carlos.login).toBe(true);
    // La hora es solo de lo que digitó (entrar o corregir no la mueven)
    expect(carlos.firstAt?.toISOString()).toBe('2026-10-14T13:10:00.000Z');
    expect(carlos.lastAt?.toISOString()).toBe('2026-10-14T21:45:00.000Z');
    expect(rows.find((r) => r.username === 'ana')!.counts.returned).toBe(12);
  });

  it('el día es el de Colombia; deshacer resta del día de la decisión', () => {
    // 11 p. m. del 14 en Colombia es el 15 en UTC
    expect(mergeEntries([{ coordinator: 'c', username: 'u', role: 'coordinator', at: at('2026-10-15T04:00:00Z'), counts: { typed: 1 } }])[0].day).toBe(
      '2026-10-14',
    );
    const undo = mergeEntries([{ coordinator: 'c', username: 'ana', role: 'verifier', at: at('2026-10-06T15:00:00Z'), counts: { approved: -1 } }]);
    expect(undo[0]).toMatchObject({ day: '2026-10-06', counts: { approved: -1 } });
    // Sin coordinador o sin usuario no se anota
    expect(mergeEntries([{ coordinator: '', username: 'u', role: 'admin', at: new Date(), counts: { integrated: 3 } }])).toEqual([]);
  });
});

describe('los plazos', () => {
  const now = at('2026-10-31T15:00:00Z');
  it('termina en la fecha límite o cuando lo apagaron, lo que pase primero', () => {
    const list = plazoList(
      [
        { id: 3, startedAt: '2026-08-01T13:00:00Z', until: '2026-09-01T04:59:59Z', endedAt: null, inferred: false },
        { id: 1, startedAt: '2026-01-05T14:00:00Z', until: '2026-02-01T04:59:59Z', endedAt: null, inferred: true },
        // Lo apagó el 20 de marzo antes de la fecha límite
        { id: 2, startedAt: '2026-03-01T13:00:00Z', until: '2026-04-01T04:59:59Z', endedAt: '2026-03-20T22:00:00Z', inferred: false },
      ],
      now,
    );
    expect(list).toEqual([
      { id: 1, from: '2026-01-05', to: '2026-01-31', open: false, inferred: true },
      { id: 2, from: '2026-03-01', to: '2026-03-20', open: false, inferred: false },
      { id: 3, from: '2026-08-01', to: '2026-08-31', open: false, inferred: false },
    ]);
  });

  it('abierto: con fecha límite más adelante o sin fecha límite', () => {
    expect(plazoList([{ id: 1, startedAt: '2026-10-01T13:00:00Z', until: '2026-11-16T04:59:59Z', endedAt: null, inferred: false }], now)[0]).toMatchObject({
      to: '2026-11-15',
      open: true,
    });
    expect(plazoList([{ id: 1, startedAt: '2026-10-01T13:00:00Z', until: null, endedAt: null, inferred: false }], now)[0]).toMatchObject({ to: null, open: true });
    // Una fecha límite a la medianoche termina el día anterior
    expect(plazoList([{ id: 1, startedAt: '2026-10-01T13:00:00Z', until: '2026-10-15T05:00:00Z', endedAt: null, inferred: false }], now)[0].to).toBe('2026-10-14');
  });
});

describe('lo que se le entrega a la pantalla', () => {
  const row = (r: Partial<ActivityDbRow>): ActivityDbRow => ({
    day: '2026-10-14',
    role: 'coordinator',
    username: 'carlos',
    name: null,
    typed: 0,
    corrected: 0,
    approved: 0,
    notIn: 0,
    returned: 0,
    integrated: 0,
    login: false,
    firstAt: null,
    lastAt: null,
    ...r,
  });

  it('un día con lo del coordinador, de cada verificador y de cada admin', () => {
    const days = assembleDays([
      row({ typed: 32, firstAt: '2026-10-14T13:10:00Z', lastAt: '2026-10-14T21:45:00Z' }),
      row({ role: 'verifier', username: 'ana', name: 'ANA GÓMEZ', approved: 18, notIn: 2 }),
      // Lo de antes del calendario solo sabe el nombre: se junta con el mismo
      row({ role: 'verifier', username: '~ANA GÓMEZ', name: 'ANA GÓMEZ', returned: 12 }),
      row({ day: '2026-10-16', role: 'admin', username: 'admin1', name: 'ADMIN PRUEBA', integrated: 81 }),
      row({ day: '2026-10-22', login: true }),
      // Un día que quedó en ceros (deshizo lo único que hizo) no sale
      row({ day: '2026-10-23', role: 'verifier', username: 'ana', approved: 0 }),
    ]);
    expect(days.map((d) => d.day)).toEqual(['2026-10-14', '2026-10-16', '2026-10-22']);
    expect(days[0]).toMatchObject({
      typed: 32,
      login: true,
      firstAt: '2026-10-14T13:10:00.000Z',
      lastAt: '2026-10-14T21:45:00.000Z',
      approved: 18,
      notIn: 2,
      returned: 12,
      verifiers: [{ name: 'ANA GÓMEZ', approved: 18, notIn: 2, returned: 12 }],
    });
    expect(days[1]).toMatchObject({ integrated: 81, admins: [{ name: 'ADMIN PRUEBA', integrated: 81 }] });
    expect(days[2]).toMatchObject({ typed: 0, login: true });
  });

  it('lo de sus ayudantes suma en lo digitado del día y se ve aparte; no cuenta como que el coordinador entró', () => {
    const [d] = assembleDays([
      row({ typed: 40, firstAt: '2026-11-10T14:00:00Z', lastAt: '2026-11-10T20:00:00Z' }),
      row({ role: 'helper', username: 'carlos.ruiz.ay1', name: 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ', typed: 24, corrected: 2, lastAt: '2026-11-10T22:30:00Z' }),
      row({ role: 'helper', username: 'carlos.ruiz.ay2', name: 'AYUDANTE 2 DE CARLOS RUIZ', typed: 12 }),
      // Un ayudante que ese día no hizo nada no sale
      row({ role: 'helper', username: 'carlos.ruiz.ay3', name: 'AYUDANTE 3 DE CARLOS RUIZ', typed: 0 }),
    ]);
    expect(d).toMatchObject({ typed: 76, corrected: 2, login: true, lastAt: '2026-11-10T22:30:00.000Z' });
    expect(d.helpers).toEqual([
      { name: 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ', typed: 24, corrected: 2 },
      { name: 'AYUDANTE 2 DE CARLOS RUIZ', typed: 12, corrected: 0 },
    ]);
    // Solo un ayudante digitó: el día sale, pero el coordinador no entró
    const [only] = assembleDays([row({ role: 'helper', username: 'carlos.ruiz.ay1', name: 'MARÍA PÉREZ', typed: 5 })]);
    expect(only).toMatchObject({ typed: 5, login: false });
  });

  it('lo del líder que digitó su propia gente (punto 91) suma en el día y se ve aparte de los ayudantes', () => {
    const [d] = assembleDays([
      row({ typed: 8 }),
      row({ role: 'helper', username: 'carlos.ruiz.ay1', name: 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ', typed: 3 }),
      row({ role: 'leader', username: 'pedro.gomez', name: 'PEDRO GÓMEZ, LÍDER', typed: 4, corrected: 1 }),
      row({ role: 'leader', username: 'luisa.mora', name: 'LUISA MORA, LÍDER', typed: 0 }),
    ]);
    expect(d).toMatchObject({ typed: 15, corrected: 1 });
    expect(d.helpers).toEqual([{ name: 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ', typed: 3, corrected: 0 }]);
    expect(d.leaders).toEqual([{ name: 'PEDRO GÓMEZ, LÍDER', typed: 4, corrected: 1 }]);
    // Solo digitó el líder: el coordinador no entró
    const [only] = assembleDays([row({ role: 'leader', username: 'pedro.gomez', name: 'PEDRO GÓMEZ, LÍDER', typed: 2 })]);
    expect(only).toMatchObject({ typed: 2, login: false });
  });

  it('nunca da negativo, y sin nombre usa el usuario', () => {
    const [d] = assembleDays([row({ role: 'verifier', username: 'pedro', approved: -1, notIn: 1 })]);
    expect(d.approved).toBe(0);
    expect(d.verifiers).toEqual([{ name: 'pedro', approved: 0, notIn: 1, returned: 0 }]);
  });

  it('los verificadores que ha tenido, el más reciente primero', () => {
    const days = assembleDays([
      row({ day: '2026-01-15', role: 'verifier', username: 'ana', name: 'Ana Gómez', approved: 5 }),
      row({ day: '2026-08-20', role: 'verifier', username: 'pedro', name: 'Pedro Mora', approved: 14 }),
      row({ day: '2026-03-21', role: 'verifier', username: 'ana', name: 'Ana Gómez', returned: 3 }),
      // El admin también verificó: sale en su día, pero no es «su verificador de antes»
      row({ day: '2026-09-01', role: 'verifier', username: 'admin.qa', name: 'EL ADMIN', approved: 2 }),
    ]);
    expect(verifierHistory(days)).toEqual(['Pedro Mora', 'Ana Gómez']);
    expect(days.find((d) => d.day === '2026-09-01')?.verifiers).toEqual([{ name: 'EL ADMIN', approved: 2, notIn: 0, returned: 0 }]);
  });
});
