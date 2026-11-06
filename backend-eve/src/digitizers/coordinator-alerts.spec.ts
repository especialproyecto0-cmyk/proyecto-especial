import { describe, expect, it } from 'vitest';
import {
  addressKey,
  AlertRow,
  alertSummary,
  analyzeCoordinatorRows,
  cleanAlertSettings,
  DEFAULT_ALERT_SETTINGS,
  fakePhone,
  GROUP_KINDS,
  phoneKey,
  publicAlert,
} from './coordinator-alerts.js';

let next = 0;
const row = (over: Partial<AlertRow> = {}): AlertRow => {
  next += 1;
  return {
    id: next,
    coordinator: 'C1',
    leader: 'L1',
    cedula: String(1045000000 + next * 7),
    name: `PERSONA ${next}`,
    phone: `30${String(10000000 + next * 13).slice(0, 8)}`,
    address: `CALLE ${next} #${next}-${next}`,
    toVerify: true,
    ...over,
  };
};
const people = {
  phone: new Map([
    ['L1', '3100000001'],
    ['C1', '3200000002'],
  ]),
  address: new Map([
    ['L1', 'CALLE 1 #1-1'],
    ['C1', null],
  ]),
};
const kinds = (out: ReturnType<typeof analyzeCoordinatorRows>, r: AlertRow) =>
  (out.byRecord.get(r.id) ?? []).map((a) => a.kind);

describe('Alertas: cómo se comparan', () => {
  it('el celular: sin +57, espacios ni puntos; si trae dos, el primero', () => {
    expect(phoneKey('+57 300 111 2233')).toBe('3001112233');
    expect(phoneKey('300.111.2233 / 3014445566')).toBe('3001112233');
    expect(phoneKey('12')).toBeNull();
  });
  it('la dirección: igual aunque cambien los espacios; el apartamento aparte', () => {
    expect(addressKey('calle 15 # 5 - 5, apto 301')).toEqual({
      full: 'CALLE 15 #5-5, APTO 301',
      base: 'CALLE 15 #5-5',
      hasComplement: true,
    });
    expect(addressKey('Calle 15 #5-5.')).toEqual({
      full: 'CALLE 15 #5-5',
      base: 'CALLE 15 #5-5',
      hasComplement: false,
    });
    expect(addressKey('  ')).toBeNull();
  });
  it('celulares que parecen inventados', () => {
    for (const p of [
      '3000000000',
      '3111111111',
      '3001234567',
      '3209876543',
      '3155555555',
    ])
      expect(fakePhone(p)).toBe(true);
    for (const p of ['3014785236', '3157094821', null])
      expect(fakePhone(p)).toBe(false);
  });
  it('los números de las alertas: con su rango', () => {
    expect(cleanAlertSettings({ phoneMin: 4 })).toEqual({
      ...DEFAULT_ALERT_SETTINGS,
      phoneMin: 4,
    });
    expect(cleanAlertSettings({ addressMin: 1 })).toEqual({
      error: 'Escribe un número entre 2 y 100',
    });
    expect(cleanAlertSettings({ ownMin: 'x' })).toEqual({
      error: 'Escribe un número entre 1 y 50',
    });
  });
});

describe('Alertas: qué es raro', () => {
  it('el mismo celular en 3 o más (y dice si es de este líder o de varios)', () => {
    const same = [
      row({ phone: '3001112233' }),
      row({ phone: '3001112233' }),
      row({ phone: '300 111 2233', leader: 'L2' }),
    ];
    const two = [row({ phone: '3015556677' }), row({ phone: '3015556677' })];
    const out = analyzeCoordinatorRows(
      [...same, ...two],
      people,
      DEFAULT_ALERT_SETTINGS,
    );
    const alert = out.byRecord.get(same[0].id)![0];
    expect(alert).toMatchObject({
      kind: 'phone_repeated',
      tone: 'bad',
      count: 3,
    });
    expect(alert.text).toBe(
      'El celular 300 111 2233 está en 3 afiliados que envió este coordinador (2 para este líder).',
    );
    expect(alert.others).toEqual([same[1].name, same[2].name]);
    expect(kinds(out, two[0])).toEqual([]);
  });

  it('el celular o la dirección del líder (desde 3), no se cuenta además como repetido', () => {
    const leaderPhone = [1, 2, 3].map(() => row({ phone: '3100000001' }));
    const leaderAddress = [1, 2].map(() => row({ address: 'calle 1 # 1-1' }));
    const out = analyzeCoordinatorRows(
      [...leaderPhone, ...leaderAddress],
      people,
      DEFAULT_ALERT_SETTINGS,
    );
    expect(kinds(out, leaderPhone[0])).toEqual(['phone_own']);
    expect(out.byRecord.get(leaderPhone[0].id)![0].text).toBe(
      'Es el celular del líder: lo puso en 3 afiliados.',
    );
    expect(kinds(out, leaderAddress[0])).toEqual([]); // 2: todavía no
  });

  it('dirección: con el mismo apartamento es raro; sin apartamento, dato incompleto (puede ser un edificio)', () => {
    const apto = Array.from({ length: 6 }, () =>
      row({ address: 'CARRERA 8 #20-30, APTO 301' }),
    );
    const building = Array.from({ length: 6 }, () =>
      row({ address: 'CALLE 15 #5-5' }),
    );
    const flats = Array.from({ length: 8 }, (_, i) =>
      row({ address: `CALLE 70 #10-10, APTO ${100 + i}` }),
    );
    const out = analyzeCoordinatorRows(
      [...apto, ...building, ...flats],
      people,
      DEFAULT_ALERT_SETTINGS,
    );
    expect(out.byRecord.get(apto[0].id)![0]).toMatchObject({
      kind: 'address_repeated',
      tone: 'bad',
    });
    expect(out.byRecord.get(building[0].id)![0]).toMatchObject({
      kind: 'address_incomplete',
      tone: 'warn',
    });
    expect(out.byRecord.get(building[0].id)![0].text).toContain(
      'Si es un edificio o un conjunto, falta el apartamento.',
    );
    expect(kinds(out, flats[0])).toEqual([]); // un edificio con cada apartamento: normal
  });

  it('más de la mitad de los de un líder (con 10 o más) en la misma dirección, aunque sea un conjunto', () => {
    const same = Array.from({ length: 6 }, (_, i) =>
      row({ leader: 'L3', address: `CALLE 80 #2-2, CASA ${i}` }),
    );
    const rest = Array.from({ length: 5 }, () => row({ leader: 'L3' }));
    const out = analyzeCoordinatorRows(
      [...same, ...rest],
      people,
      DEFAULT_ALERT_SETTINGS,
    );
    expect(out.byRecord.get(same[0].id)![0].text).toBe(
      'Más de la mitad de los afiliados de este líder (6 de 11) tienen la misma dirección.',
    );
    expect(kinds(out, rest[0])).toEqual([]);
  });

  it('cédulas seguidas (desde 3) y celulares inventados', () => {
    const seq = ['1080100100', '1080100101', '1080100102'].map((cedula) =>
      row({ cedula }),
    );
    const pair = ['1090000001', '1090000002'].map((cedula) => row({ cedula }));
    const fake = row({ phone: '3000000000' });
    const out = analyzeCoordinatorRows(
      [...seq, ...pair, fake],
      people,
      DEFAULT_ALERT_SETTINGS,
    );
    expect(out.byRecord.get(seq[1].id)![0].text).toBe(
      'Su cédula va seguida de otras: de 1080100100 a 1080100102 (3 seguidas).',
    );
    expect(kinds(out, pair[0])).toEqual([]);
    expect(out.byRecord.get(fake.id)![0].text).toBe(
      'El celular 300 000 0000 parece inventado.',
    );
  });

  it('a la mitad o más de los de un líder les falta el celular: solo contexto, no cuenta como alerta', () => {
    const list = [
      ...Array.from({ length: 6 }, () => row({ leader: 'L4', phone: null })),
      ...Array.from({ length: 4 }, () => row({ leader: 'L4' })),
    ];
    const out = analyzeCoordinatorRows(list, people, DEFAULT_ALERT_SETTINGS);
    expect(out.byRecord.get(list[0].id)).toEqual([
      {
        kind: 'missing_phone',
        tone: 'info',
        text: 'A 6 de los 10 afiliados de este líder les falta el celular.',
      },
    ]);
    expect(alertSummary(list, out.byRecord).get('C1')).toEqual({
      withAlerts: 0,
      toVerifyWithAlerts: 0,
      kinds: {},
    });
  });

  it('cada coordinador se revisa aparte, y el resumen cuenta registros (no alertas)', () => {
    const mine = [1, 2, 3].map(() => row({ phone: '3009998877' }));
    const other = [1, 2].map(() =>
      row({ coordinator: 'C2', phone: '3009998877' }),
    );
    const done = row({ phone: '3009998877', toVerify: false });
    const out = analyzeCoordinatorRows(
      [...mine, ...other, done],
      people,
      DEFAULT_ALERT_SETTINGS,
    );
    expect(kinds(out, other[0])).toEqual([]);
    expect(
      alertSummary([...mine, ...other, done], out.byRecord).get('C1'),
    ).toEqual({
      withAlerts: 4,
      toVerifyWithAlerts: 3,
      kinds: { phone_repeated: 4 },
    });
  });
});

describe('Alertas: «Ver los N»', () => {
  it('cada alerta de grupo trae a todos los del grupo (los mismos para todos), y a la pantalla no se le mandan', () => {
    const same = [1, 2, 3, 4].map(() => row({ phone: '3007778899' }));
    const seq = ['2045000001', '2045000002', '2045000003'].map((cedula) => row({ cedula }));
    const out = analyzeCoordinatorRows([...same, ...seq], people, DEFAULT_ALERT_SETTINGS);
    const a = out.byRecord.get(same[0].id)!.find((x) => x.kind === 'phone_repeated')!;
    const b = out.byRecord.get(same[3].id)!.find((x) => x.kind === 'phone_repeated')!;
    expect(a.ids).toEqual(same.map((r) => r.id));
    expect(b.ids).toBe(a.ids);
    const s = out.byRecord.get(seq[1].id)!.find((x) => x.kind === 'cedula_sequence')!;
    expect(s.ids).toEqual(seq.map((r) => r.id));
    expect(GROUP_KINDS).toContain('cedula_sequence');
    expect(publicAlert(a)).not.toHaveProperty('ids');
    expect(publicAlert(a)).toMatchObject({ kind: 'phone_repeated', count: 4 });
  });
});
