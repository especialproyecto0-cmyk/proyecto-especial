import { describe, it, expect } from 'vitest';
import { parseScope, scopeText, colombiaDayStart, cleanRequest, quotaAfterApproval } from './digitizer-rules.js';

describe('qué puede digitar', () => {
  it('sin nada guardado: solo afiliados', () => {
    expect(parseScope(null)).toEqual({ affiliates: true, leaders: false, coordinators: false });
    expect(parseScope('')).toEqual({ affiliates: true, leaders: false, coordinators: false });
  });
  it('lo guardado', () => {
    expect(parseScope('affiliates,leaders')).toEqual({ affiliates: true, leaders: true, coordinators: false });
    expect(parseScope('coordinators')).toEqual({ affiliates: false, leaders: false, coordinators: true });
  });
  it('de la pantalla al texto; sin nada marcado no se puede', () => {
    expect(scopeText({ affiliates: true, leaders: true, coordinators: false })).toBe('affiliates,leaders');
    expect(scopeText({ leaders: true })).toBe('leaders');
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
