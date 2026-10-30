import { describe, it, expect } from 'vitest';
import {
  parseScope,
  scopeText,
  colombiaDayStart,
  cleanRequest,
  quotaAfterApproval,
  cleanIds,
  cleanUndo,
  looseCoveredBy,
  planMove,
  type AssignmentRow,
} from './digitizer-rules.js';

describe('qué puede digitar', () => {
  it('sin nada guardado: solo afiliados', () => {
    expect(parseScope(null)).toEqual({ affiliates: true, leaders: false, coordinators: false, verify: false });
    expect(parseScope('')).toEqual({ affiliates: true, leaders: false, coordinators: false, verify: false });
  });
  it('lo guardado', () => {
    expect(parseScope('affiliates,leaders')).toEqual({ affiliates: true, leaders: true, coordinators: false, verify: false });
    expect(parseScope('coordinators')).toEqual({ affiliates: false, leaders: false, coordinators: true, verify: false });
    // Verificar lo que digitan los coordinadores (con o sin digitar)
    expect(parseScope('affiliates,verify')).toEqual({ affiliates: true, leaders: false, coordinators: false, verify: true });
    expect(parseScope('verify')).toEqual({ affiliates: false, leaders: false, coordinators: false, verify: true });
  });
  it('de la pantalla al texto; sin nada marcado no se puede', () => {
    expect(scopeText({ affiliates: true, leaders: true, coordinators: false })).toBe('affiliates,leaders');
    expect(scopeText({ leaders: true })).toBe('leaders');
    expect(scopeText({ affiliates: true, verify: true })).toBe('affiliates,verify');
    expect(scopeText({ verify: true })).toBe('verify');
    expect(scopeText({ affiliates: false })).toBeNull();
    expect(scopeText(null)).toBeNull();
    expect(scopeText({ affiliates: 'si' })).toBeNull();
  });
});

describe('el día de hoy en Colombia', () => {
  it('a las 9 p. m. de Colombia (2 a. m. UTC del otro día) sigue siendo hoy', () => {
    expect(colombiaDayStart(new Date('2026-10-16T02:00:00Z')).toISOString()).toBe('2026-10-15T05:00:00.000Z');
    expect(colombiaDayStart(new Date('2026-10-16T05:00:00Z')).toISOString()).toBe('2026-10-16T05:00:00.000Z');
  });
});

describe('pedir digitadores', () => {
  const now = new Date('2026-10-16T15:00:00Z');
  it('cuántos', () => {
    expect(cleanRequest({ count: 3 }, now)).toEqual({ count: 3, until: null, reason: null });
    expect(cleanRequest({ count: '2' }, now)).toEqual({ count: 2, until: null, reason: null });
    expect(cleanRequest({ count: 0 }, now)).toEqual({ error: 'Escribe cuántos digitadores necesitas' });
    expect(cleanRequest({ count: 1.5 }, now)).toEqual({ error: 'Escribe cuántos digitadores necesitas' });
    expect(cleanRequest({ count: 1000 }, now)).toEqual({ error: 'Máximo 999 por solicitud' });
  });
  it('hasta cuándo y para qué', () => {
    expect(cleanRequest({ count: 3, until: '2026-11-30', reason: '  5.000 en planillas  ' }, now)).toEqual({
      count: 3,
      until: '2026-11-30',
      reason: '5.000 en planillas',
    });
    expect(cleanRequest({ count: 3, until: '2026-10-16' }, now)).toMatchObject({ until: '2026-10-16' });
    expect(cleanRequest({ count: 3, until: '2026-10-15' }, now)).toEqual({ error: 'La fecha ya pasó' });
    expect(cleanRequest({ count: 3, until: 'mañana' }, now)).toEqual({ error: 'Esa fecha no es válida' });
  });
  it('aprobar suma al cupo', () => {
    expect(quotaAfterApproval(0, 3)).toBe(3);
    expect(quotaAfterApproval(3, 2)).toBe(5);
  });
});

describe('asignaciones: quitar, pasar y deshacer', () => {
  // Juan (J) tiene los líderes L1, L2; María (M) tiene L3
  const coordinatorOf = (leader: string) => ({ L1: 'J', L2: 'J', L3: 'M' })[leader] ?? null;
  const row = (id: number, digitizerCedula: string, what: string): AssignmentRow =>
    what.startsWith('L')
      ? { id, digitizerCedula, coordinatorCedula: null, leaderCedula: what }
      : { id, digitizerCedula, coordinatorCedula: what, leaderCedula: null };

  it('los marcados: números enteros, sin repetir; vacío o raro no sirve', () => {
    expect(cleanIds([3, 3, 7])).toEqual([3, 7]);
    expect(cleanIds([])).toBeNull();
    expect(cleanIds(['3'])).toBeNull();
    expect(cleanIds([0])).toBeNull();
    expect(cleanIds('3')).toBeNull();
  });

  it('al dar un coordinador completo sobran los sueltos de ese coordinador', () => {
    const rows = [row(1, 'ANA', 'L1'), row(2, 'ANA', 'L3'), row(3, 'PEDRO', 'L2')];
    expect(looseCoveredBy(rows, 'ANA', ['J'], coordinatorOf)).toEqual([1]);
  });

  it('pasar: lo marcado se va al otro, sin repetirle lo que ya ve', () => {
    const rows = [row(1, 'ANA', 'J'), row(2, 'ANA', 'L3'), row(3, 'CAMILA', 'L1'), row(4, 'CAMILA', 'L3')];
    const plan = planMove(rows, [1, 2], 'CAMILA', coordinatorOf);
    // Juan completo para Camila (y se le borra su L1 suelto); L3 ya lo tenía
    expect(plan.add).toEqual([{ digitizerCedula: 'CAMILA', coordinatorCedula: 'J', leaderCedula: null }]);
    expect(plan.removeIds.sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(plan.moved).toBe(2);
    expect(plan.skipped).toEqual([]);
  });

  it('pasar a quien ya lo tiene: no se toca lo suyo', () => {
    const rows = [row(1, 'ANA', 'J'), row(2, 'CAMILA', 'J')];
    const plan = planMove(rows, [1, 2], 'CAMILA', coordinatorOf);
    expect(plan.add).toEqual([]);
    expect(plan.removeIds).toEqual([1]);
    expect(plan.moved).toBe(1);
  });

  it('a quien solo digita líderes no le sirven los sueltos: se quedan donde estaban', () => {
    const rows = [row(1, 'ANA', 'M'), row(2, 'ANA', 'L1')];
    const plan = planMove(rows, [1, 2], 'DIANA', coordinatorOf, false);
    expect(plan.add).toEqual([{ digitizerCedula: 'DIANA', coordinatorCedula: 'M', leaderCedula: null }]);
    expect(plan.removeIds).toEqual([1]);
    expect(plan.skipped.map((r) => r.id)).toEqual([2]);
    expect(plan.moved).toBe(1);
  });

  it('deshacer: borrar lo creado y volver a poner lo quitado; cada fila con uno de los dos', () => {
    const add = [{ digitizerCedula: 'ANA', coordinatorCedula: 'J', leaderCedula: null }];
    expect(cleanUndo({ remove: [9, 9], add })).toEqual({ remove: [9], add });
    expect(cleanUndo({ add })).toEqual({ remove: [], add });
    expect(cleanUndo({})).toBeNull();
    expect(cleanUndo({ add: [{ digitizerCedula: 'ANA', coordinatorCedula: 'J', leaderCedula: 'L1' }] })).toBeNull();
    expect(cleanUndo({ add: [{ digitizerCedula: 'ANA' }] })).toBeNull();
    expect(cleanUndo({ remove: ['1'] })).toBeNull();
  });
});
