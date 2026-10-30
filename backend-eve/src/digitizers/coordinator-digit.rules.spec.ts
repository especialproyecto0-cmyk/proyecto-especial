import { describe, it, expect } from 'vitest';
import { cleanAccessChange, cleanDecision, coordinatorRouteAllowed, digitState, rejectText } from './coordinator-digit.rules.js';

describe('Coordinadores que digitan: el plazo', () => {
  const now = new Date('2026-11-10T12:00:00Z');
  it('apagado, abierto, o cerrado al pasar la fecha límite', () => {
    expect(digitState(null, now)).toBe('off');
    expect(digitState({ digitEnabled: false, digitUntil: null }, now)).toBe('off');
    expect(digitState({ digitEnabled: true, digitUntil: null }, now)).toBe('open');
    expect(digitState({ digitEnabled: true, digitUntil: '2026-11-15T04:59:59Z' }, now)).toBe('open');
    expect(digitState({ digitEnabled: true, digitUntil: '2026-11-10T04:59:59Z' }, now)).toBe('closed');
  });
});

describe('Con «Mis Líderes» apagado, el servidor no le entrega nada más', () => {
  const hidden = { showLeaders: false };
  it('lo de digitar, el pulso de la sesión y las listas para escribir, sí', () => {
    expect(coordinatorRouteAllowed('GET', '/coordinator-digit/me', hidden)).toBe(true);
    expect(coordinatorRouteAllowed('POST', '/coordinator-digit/affiliates', hidden)).toBe(true);
    expect(coordinatorRouteAllowed('PATCH', '/users/heartbeat', hidden)).toBe(true);
    expect(coordinatorRouteAllowed('GET', '/system/cities', hidden)).toBe(true);
    expect(coordinatorRouteAllowed('GET', '/neighborhoods', hidden)).toBe(true);
    expect(coordinatorRouteAllowed('POST', '/auth/switch-role', hidden)).toBe(true);
  });
  it('sus líderes, sus afiliados, el mapa…: no', () => {
    expect(coordinatorRouteAllowed('GET', '/leaders/by-coordinator/9', hidden)).toBe(false);
    expect(coordinatorRouteAllowed('GET', '/affiliates/progress/by-coordinator/9', hidden)).toBe(false);
    expect(coordinatorRouteAllowed('GET', '/map/points', hidden)).toBe(false);
    expect(coordinatorRouteAllowed('GET', '/coordinator-digitx', hidden)).toBe(false);
  });
  it('prendido: todo lo de su rol, como siempre', () => {
    expect(coordinatorRouteAllowed('GET', '/leaders/by-coordinator/9', { showLeaders: true })).toBe(true);
  });
});

describe('Cambiar a uno o a varios coordinadores a la vez', () => {
  it('solo lo que se manda, validado', () => {
    expect(cleanAccessChange({ cedulas: ['1', '1', ' 2 '], set: { digitEnabled: true, digitUntil: '2026-11-15T04:59:59.999Z' } })).toEqual({
      cedulas: ['1', '2'],
      set: { digitEnabled: true, digitUntil: new Date('2026-11-15T04:59:59.999Z') },
      extendAccount: false,
    });
    expect(cleanAccessChange({ cedulas: ['1'], set: { digitUntil: null, verifier: null } })).toEqual({
      cedulas: ['1'],
      set: { digitUntil: null, verifier: null },
      extendAccount: false,
    });
    // «Alargar también su cuenta» solo con un sí claro
    expect(cleanAccessChange({ cedulas: ['1'], set: { digitEnabled: true }, extendAccount: true })).toMatchObject({ extendAccount: true });
    expect(cleanAccessChange({ cedulas: ['1'], set: { digitEnabled: true }, extendAccount: 'si' })).toMatchObject({ extendAccount: false });
    expect(cleanAccessChange({ cedulas: ['1'], set: { showRejected: 'si' } })).toEqual({ error: 'Falta decir si se prende o se apaga' });
    expect(cleanAccessChange({ cedulas: [], set: { showLeaders: true } })).toEqual({ error: 'No hay coordinadores marcados' });
    expect(cleanAccessChange({ cedulas: ['1'], set: {} })).toEqual({ error: 'No hay nada que cambiar' });
    expect(cleanAccessChange({ cedulas: ['1'], set: { digitUntil: 'mañana' } })).toEqual({ error: 'La fecha límite no es válida' });
  });
});

describe('La decisión del verificador', () => {
  it('entra, entra para verificar después, o no entra con su motivo', () => {
    expect(cleanDecision({ decision: 'ok' })).toEqual({ decision: 'ok', reason: null, note: null });
    expect(cleanDecision({ decision: 'unlisted', reason: 'other' })).toEqual({ decision: 'unlisted', reason: null, note: null });
    expect(cleanDecision({ decision: 'rejected', reason: 'name_mismatch' })).toEqual({ decision: 'rejected', reason: 'name_mismatch', note: null });
    expect(cleanDecision({ decision: 'rejected' })).toEqual({ error: 'Escoge el motivo' });
    expect(cleanDecision({ decision: 'rejected', reason: 'other', note: '  ' })).toEqual({ error: 'Escribe el motivo' });
    expect(cleanDecision({ decision: 'rejected', reason: 'other', note: 'Menor de edad' })).toEqual({ decision: 'rejected', reason: 'other', note: 'Menor de edad' });
    expect(cleanDecision({ decision: 'quizas' })).toEqual({ error: 'Escoge si entra o no' });
  });
  it('el motivo en palabras', () => {
    expect(rejectText('name_mismatch')).toBe('La cédula no coincide con el nombre');
    expect(rejectText('other', 'Menor de edad')).toBe('Menor de edad');
    expect(rejectText(null)).toBe('No entró');
  });
});
