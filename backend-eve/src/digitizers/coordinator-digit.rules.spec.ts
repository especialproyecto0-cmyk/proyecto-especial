import { describe, it, expect } from 'vitest';
import {
  cleanAccessChange,
  cleanDecision,
  coordinatorRouteAllowed,
  digitState,
  rejectText,
  cleanReturn,
  returnText,
  ADMIN_VERIFIER_NAME,
  alreadyDecidedText,
  titleCase,
  verifierScope,
  helperPhotoProblem,
  cleanIds,
  mergeFixes,
} from './coordinator-digit.rules.js';

describe('Coordinadores que digitan: el plazo', () => {
  const now = new Date('2026-11-10T12:00:00Z');
  it('apagado, abierto, o cerrado al pasar la fecha límite', () => {
    expect(digitState(null, now)).toBe('off');
    expect(digitState({ digitEnabled: false, digitUntil: null }, now)).toBe(
      'off',
    );
    expect(digitState({ digitEnabled: true, digitUntil: null }, now)).toBe(
      'open',
    );
    expect(
      digitState(
        { digitEnabled: true, digitUntil: '2026-11-15T04:59:59Z' },
        now,
      ),
    ).toBe('open');
    expect(
      digitState(
        { digitEnabled: true, digitUntil: '2026-11-10T04:59:59Z' },
        now,
      ),
    ).toBe('closed');
  });
});

describe('Con «Mis Líderes» apagado, el servidor no le entrega nada más', () => {
  const hidden = { showLeaders: false };
  it('lo de digitar, el pulso de la sesión y las listas para escribir, sí', () => {
    expect(
      coordinatorRouteAllowed('GET', '/coordinator-digit/me', hidden),
    ).toBe(true);
    expect(
      coordinatorRouteAllowed('POST', '/coordinator-digit/affiliates', hidden),
    ).toBe(true);
    expect(coordinatorRouteAllowed('PATCH', '/users/heartbeat', hidden)).toBe(
      true,
    );
    expect(coordinatorRouteAllowed('GET', '/system/cities', hidden)).toBe(true);
    expect(coordinatorRouteAllowed('GET', '/neighborhoods', hidden)).toBe(true);
    expect(coordinatorRouteAllowed('POST', '/auth/switch-role', hidden)).toBe(
      true,
    );
  });
  it('sus líderes, sus afiliados, el mapa…: no', () => {
    expect(
      coordinatorRouteAllowed('GET', '/leaders/by-coordinator/9', hidden),
    ).toBe(false);
    expect(
      coordinatorRouteAllowed(
        'GET',
        '/affiliates/progress/by-coordinator/9',
        hidden,
      ),
    ).toBe(false);
    expect(coordinatorRouteAllowed('GET', '/map/points', hidden)).toBe(false);
    expect(coordinatorRouteAllowed('GET', '/coordinator-digitx', hidden)).toBe(
      false,
    );
  });
  it('prendido: todo lo de su rol, como siempre', () => {
    expect(
      coordinatorRouteAllowed('GET', '/leaders/by-coordinator/9', {
        showLeaders: true,
      }),
    ).toBe(true);
  });
});

describe('Cambiar a uno o a varios coordinadores a la vez', () => {
  it('solo lo que se manda, validado', () => {
    expect(
      cleanAccessChange({
        cedulas: ['1', '1', ' 2 '],
        set: { digitEnabled: true, digitUntil: '2026-11-15T04:59:59.999Z' },
      }),
    ).toEqual({
      cedulas: ['1', '2'],
      set: {
        digitEnabled: true,
        digitUntil: new Date('2026-11-15T04:59:59.999Z'),
      },
      extendAccount: false,
    });
    expect(
      cleanAccessChange({
        cedulas: ['1'],
        set: { digitUntil: null, verifier: null },
      }),
    ).toEqual({
      cedulas: ['1'],
      set: { digitUntil: null, verifier: null },
      extendAccount: false,
    });
    // «Alargar también su cuenta» solo con un sí claro
    expect(
      cleanAccessChange({
        cedulas: ['1'],
        set: { digitEnabled: true },
        extendAccount: true,
      }),
    ).toMatchObject({ extendAccount: true });
    expect(
      cleanAccessChange({
        cedulas: ['1'],
        set: { digitEnabled: true },
        extendAccount: 'si',
      }),
    ).toMatchObject({ extendAccount: false });
    expect(
      cleanAccessChange({ cedulas: ['1'], set: { showRejected: 'si' } }),
    ).toEqual({ error: 'Falta decir si se prende o se apaga' });
    expect(
      cleanAccessChange({ cedulas: [], set: { showLeaders: true } }),
    ).toEqual({ error: 'No hay coordinadores marcados' });
    expect(cleanAccessChange({ cedulas: ['1'], set: {} })).toEqual({
      error: 'No hay nada que cambiar',
    });
    expect(
      cleanAccessChange({ cedulas: ['1'], set: { digitUntil: 'mañana' } }),
    ).toEqual({ error: 'La fecha límite no es válida' });
  });
});

describe('La decisión del verificador', () => {
  it('entra, entra para verificar después, o no entra con su motivo', () => {
    expect(cleanDecision({ decision: 'ok' })).toEqual({
      decision: 'ok',
      reason: null,
      note: null,
    });
    expect(cleanDecision({ decision: 'unlisted', reason: 'other' })).toEqual({
      decision: 'unlisted',
      reason: null,
      note: null,
    });
    expect(
      cleanDecision({ decision: 'rejected', reason: 'name_mismatch' }),
    ).toEqual({ decision: 'rejected', reason: 'name_mismatch', note: null });
    expect(cleanDecision({ decision: 'rejected' })).toEqual({
      error: 'Escoge el motivo',
    });
    expect(
      cleanDecision({ decision: 'rejected', reason: 'other', note: '  ' }),
    ).toEqual({ error: 'Escribe el motivo' });
    expect(
      cleanDecision({
        decision: 'rejected',
        reason: 'other',
        note: 'Menor de edad',
      }),
    ).toEqual({ decision: 'rejected', reason: 'other', note: 'Menor de edad' });
    expect(cleanDecision({ decision: 'quizas' })).toEqual({
      error: 'Escoge si entra o no',
    });
  });
  it('el motivo en palabras', () => {
    expect(rejectText('name_mismatch')).toBe(
      'La cédula no coincide con el nombre',
    );
    expect(rejectText('other', 'Menor de edad')).toBe('Menor de edad');
    expect(rejectText(null)).toBe('No entró');
  });
});

describe('Devolver para corregir', () => {
  it('marca qué datos están mal (en orden y sin repetir); «otro dato» pide la nota', () => {
    expect(cleanReturn({ fields: ['address', 'phone', 'phone', 'x'] })).toEqual(
      { fields: ['phone', 'address'], note: null },
    );
    expect(cleanReturn({ fields: [] })).toEqual({
      error: 'Marca qué dato está mal',
    });
    expect(cleanReturn({ fields: ['other'] })).toEqual({
      error: 'Escribe qué otro dato está mal',
    });
    expect(cleanReturn({ fields: ['other'], note: '  el barrio  ' })).toEqual({
      fields: ['other'],
      note: 'el barrio',
    });
  });

  it('lo que ve el coordinador: «Revisa el celular y la dirección.»', () => {
    expect(returnText('phone,address')).toBe(
      'Revisa el celular y la dirección.',
    );
    expect(returnText('phone,address,photo', 'Está repetido en 20.')).toBe(
      'Revisa el celular, la dirección y la foto. Está repetido en 20.',
    );
    expect(returnText('name')).toBe('Revisa el nombre.');
    expect(returnText(null)).toBe('Revisa los datos.');
  });
});

describe('Verificar: el verificador y el admin', () => {
  const laura = { username: 'laura.torres', name: 'LAURA TORRES', admin: false };
  const admin = { username: 'admin.qa', name: ADMIN_VERIFIER_NAME, admin: true };

  it('al verificador le tocan sus coordinadores; al admin, todos', () => {
    expect(verifierScope(laura, '$1')).toBe('c.verifier = $1');
    // el parámetro sigue en la consulta (lleva los mismos)
    expect(verifierScope(admin, '$6')).toBe('$6::text IS NOT NULL');
  });

  it('dice quién llegó primero', () => {
    expect(alreadyDecidedText({ verifyStatus: 'ok', verifiedBy: 'laura.torres', verifiedByName: 'LAURA TORRES' }, admin)).toBe(
      'Este ya lo verificó Laura Torres',
    );
    expect(alreadyDecidedText({ verifyStatus: 'rejected', verifiedBy: 'admin.qa', verifiedByName: ADMIN_VERIFIER_NAME }, laura)).toBe(
      'Este ya lo verificó el admin',
    );
    expect(alreadyDecidedText({ verifyStatus: 'returned', verifiedBy: 'admin.qa', verifiedByName: ADMIN_VERIFIER_NAME }, laura)).toBe(
      'El admin ya lo devolvió para corregir',
    );
    expect(alreadyDecidedText({ verifyStatus: 'ok', verifiedBy: 'laura.torres', verifiedByName: 'LAURA TORRES' }, laura)).toBe(
      'Este ya lo habías verificado tú',
    );
    expect(alreadyDecidedText({ verifyStatus: 'ok', verifiedBy: null, verifiedByName: null }, laura)).toBe('Ese registro ya se verificó');
    expect(alreadyDecidedText(undefined, laura)).toBe('Ese registro ya no está por verificar');
  });

  it('los nombres en tipo título', () => {
    expect(titleCase('MARÍA JOSÉ GÓMEZ-ARIZA')).toBe('María José Gómez-Ariza');
    expect(titleCase('ÁNGEL ÑAÑEZ')).toBe('Ángel Ñañez');
  });
});

describe('El ayudante y la foto obligatoria para digitar', () => {
  const base = { required: true, coordinatorName: 'CARLOS RUIZ ORTIZ', coordinatorHasPhoto: true, leaderHasPhoto: true };

  it('con las dos fotos, digita', () => {
    expect(helperPhotoProblem(base)).toBeNull();
  });

  it('sin la foto del coordinador, no digita (como el coordinador)', () => {
    expect(helperPhotoProblem({ ...base, coordinatorHasPhoto: false })).toBe('Carlos todavía no ha puesto su foto. Cuando la ponga, puedes digitar.');
  });

  it('a un líder sin foto, no le digita: la foto la toma el coordinador', () => {
    expect(helperPhotoProblem({ ...base, leaderHasPhoto: false })).toBe(
      'Este líder todavía no tiene foto: la toma Carlos desde su celular. Cuando la tome, puedes digitarle.',
    );
  });

  it('con la foto obligatoria apagada, digita igual', () => {
    expect(helperPhotoProblem({ ...base, required: false, coordinatorHasPhoto: false, leaderHasPhoto: false })).toBeNull();
  });
});

describe('«Tabla» del verificador: lo corregido y «Deshacer»', () => {
  it('guarda cómo estaba antes de la primera corrección; si vuelve a como estaba, ya no cuenta', () => {
    const one = mergeFixes(null, { phone: { before: '3001', after: '3002' } });
    expect(one).toEqual({ phone: '3001' });
    // Una segunda corrección no cambia lo de antes
    expect(mergeFixes(one, { phone: { before: '3002', after: '3003' } })).toEqual({ phone: '3001' });
    // Volvió a quedar igual: nada corregido
    expect(mergeFixes(one, { phone: { before: '3002', after: '3001' } })).toBeNull();
    // Lo que no cambió no cuenta; un dato que estaba vacío se recuerda vacío
    expect(mergeFixes(null, { phone: { before: '3001', after: '3001' }, address: { before: null, after: 'CALLE 1' } })).toEqual({ address: null });
  });

  it('los números de registro: sin repetir y solo los que sirven', () => {
    expect(cleanIds([3, '4', 3, 0, -1, 2.5, 'x', null])).toEqual([3, 4]);
    expect(cleanIds('3')).toEqual([]);
  });
});
