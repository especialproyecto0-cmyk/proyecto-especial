import { describe, expect, it } from 'vitest';
import {
  cleanLeaderDigitChange,
  cleanTrustChange,
  isLeaderSheet,
  leaderDigitAccess,
  leaderDigitState,
  leaderSheetName,
  ownSetting,
  untilParam,
  untilSql,
} from './leader-digit.rules.js';

// El líder que digita su propia gente (punto 91)

const now = new Date('2026-12-12T15:00:00Z');
const later = new Date('2026-12-30T23:00:00Z');
const before = new Date('2026-12-01T23:00:00Z');
const leader = (
  over: Partial<Parameters<typeof leaderDigitAccess>[0]> = {},
) => ({
  coordinatorCedula: '100',
  digitSetting: null,
  digitUntil: null,
  digitFor: null,
  ...over,
});
const plain = { leadersDigit: false, leadersDigitUntil: null };
const trusted = { leadersDigit: true, leadersDigitUntil: later };

describe('si el líder puede digitar', () => {
  it('sin nada propio ni coordinador de confianza, no puede', () => {
    expect(leaderDigitAccess(leader(), plain)).toEqual({
      digitEnabled: false,
      digitUntil: null,
      source: null,
    });
    expect(leaderDigitState(leader(), plain, now).state).toBe('off');
  });

  it('prendido por el Admin, con su plazo', () => {
    const l = leader({
      digitSetting: 'on',
      digitFor: '100',
      digitUntil: later,
    });
    expect(leaderDigitAccess(l, plain)).toEqual({
      digitEnabled: true,
      digitUntil: later,
      source: 'own',
    });
    expect(leaderDigitState(l, plain, now).state).toBe('open');
    expect(
      leaderDigitState({ ...l, digitUntil: before }, plain, now).state,
    ).toBe('closed');
    expect(leaderDigitState({ ...l, digitUntil: null }, plain, now).state).toBe(
      'open',
    );
  });

  it('coordinador de confianza: todos sus líderes, con el plazo del coordinador', () => {
    expect(leaderDigitAccess(leader(), trusted)).toEqual({
      digitEnabled: true,
      digitUntil: later,
      source: 'trusted',
    });
    // Lo propio manda sobre lo del coordinador
    const own = leader({
      digitSetting: 'on',
      digitFor: '100',
      digitUntil: before,
    });
    expect(leaderDigitState(own, trusted, now)).toMatchObject({
      state: 'closed',
      source: 'own',
    });
  });

  it('apagado a mano, aunque su coordinador sea de confianza', () => {
    const off = leader({ digitSetting: 'off', digitFor: '100' });
    expect(leaderDigitAccess(off, trusted)).toEqual({
      digitEnabled: false,
      digitUntil: null,
      source: 'manualOff',
    });
    // Si después le quitan la confianza, sigue apagado, pero ya no es «apagado a mano»
    expect(leaderDigitAccess(off, plain)).toEqual({
      digitEnabled: false,
      digitUntil: null,
      source: null,
    });
  });

  it('si pasa a otro coordinador, lo propio deja de valer', () => {
    const moved = leader({
      coordinatorCedula: '200',
      digitSetting: 'on',
      digitFor: '100',
      digitUntil: later,
    });
    expect(ownSetting(moved)).toBeNull();
    expect(leaderDigitAccess(moved, plain).digitEnabled).toBe(false);
    // …y vale lo del nuevo, si es de confianza (también se le quita el «apagado a mano» del anterior)
    expect(leaderDigitAccess(moved, trusted).source).toBe('trusted');
    expect(
      leaderDigitAccess({ ...moved, digitSetting: 'off' }, trusted).source,
    ).toBe('trusted');
  });

  it('un valor raro no cuenta', () => {
    expect(
      ownSetting(leader({ digitSetting: 'tal vez', digitFor: '100' })),
    ).toBeNull();
  });
});

describe('la planilla del líder', () => {
  it('se llama con su nombre y «LÍDER», y se reconoce', () => {
    expect(leaderSheetName('  Pedro   Gómez ')).toBe('PEDRO GÓMEZ, LÍDER');
    expect(isLeaderSheet('PEDRO GÓMEZ, LÍDER')).toBe(true);
    expect(isLeaderSheet('pedro gómez, líder')).toBe(true);
    expect(isLeaderSheet('MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ')).toBe(false);
    expect(isLeaderSheet('LÍDERES UNIDOS')).toBe(false);
    expect(isLeaderSheet(null)).toBe(false);
  });
});

describe('lo que manda el Admin', () => {
  it('prender con el plazo del coordinador (si no se dice), una fecha o sin fecha', () => {
    expect(
      cleanLeaderDigitChange({ cedulas: ['1', '1', ' 2 '], action: 'on' }, now),
    ).toEqual({
      cedulas: ['1', '2'],
      action: 'on',
      until: { mode: 'coordinator' },
      extendAccount: false,
    });
    expect(
      cleanLeaderDigitChange(
        {
          cedulas: ['1'],
          action: 'on',
          until: later.toISOString(),
          extendAccount: true,
        },
        now,
      ),
    ).toMatchObject({
      until: { mode: 'date', date: later },
      extendAccount: true,
    });
    expect(
      cleanLeaderDigitChange(
        { cedulas: ['1'], action: 'until', until: null },
        now,
      ),
    ).toMatchObject({ until: { mode: 'none' } });
    expect(
      cleanLeaderDigitChange(
        { cedulas: ['1'], action: 'off', until: later.toISOString() },
        now,
      ),
    ).toEqual({
      cedulas: ['1'],
      action: 'off',
      until: null,
      extendAccount: false,
    });
  });

  it('lo que no sirve', () => {
    expect(cleanLeaderDigitChange({ cedulas: [], action: 'on' }, now)).toEqual({
      error: 'No hay líderes marcados',
    });
    expect(
      cleanLeaderDigitChange({ cedulas: ['1'], action: 'borrar' }, now),
    ).toHaveProperty('error');
    expect(
      cleanLeaderDigitChange(
        { cedulas: ['1'], action: 'on', until: before.toISOString() },
        now,
      ),
    ).toEqual({ error: 'Esa fecha ya pasó: escoge una más adelante' });
    expect(
      cleanLeaderDigitChange(
        { cedulas: ['1'], action: 'on', until: 'mañana' },
        now,
      ),
    ).toEqual({ error: 'La fecha límite no es válida' });
    expect(
      cleanLeaderDigitChange(
        { cedulas: ['1'], action: 'on', until: '2035-01-01T00:00:00Z' },
        now,
      ),
    ).toEqual({ error: 'Esa fecha está muy lejos' });
    const many = Array.from({ length: 5001 }, (_, i) => String(i));
    expect(
      cleanLeaderDigitChange({ cedulas: many, action: 'on' }, now),
    ).toHaveProperty('error');
    expect(
      cleanLeaderDigitChange({ cedulas: ['x'.repeat(41)], action: 'on' }, now),
    ).toEqual({ error: 'Hay una cédula que no es válida' });
  });

  it('hacer o quitar de confianza', () => {
    expect(cleanTrustChange({ cedulas: ['100'], trusted: true }, now)).toEqual({
      cedulas: ['100'],
      trusted: true,
      until: { mode: 'coordinator' },
    });
    expect(
      cleanTrustChange(
        { cedulas: ['100'], trusted: false, until: later.toISOString() },
        now,
      ),
    ).toEqual({ cedulas: ['100'], trusted: false, until: null });
    expect(cleanTrustChange({ cedulas: ['100'] }, now)).toHaveProperty('error');
    expect(cleanTrustChange({ cedulas: [], trusted: true }, now)).toEqual({
      error: 'No hay coordinadores marcados',
    });
  });

  it('el plazo en SQL: la columna del coordinador, el parámetro o NULL', () => {
    expect(untilSql({ mode: 'coordinator' }, 'c."digitUntil"', '$2')).toBe(
      'c."digitUntil"',
    );
    expect(
      untilSql({ mode: 'date', date: later }, 'c."digitUntil"', '$2'),
    ).toBe('$2::timestamptz');
    expect(untilSql({ mode: 'none' }, 'c."digitUntil"', '$2')).toBe('NULL');
    expect(untilSql(null, 'c."digitUntil"', '$2')).toBe('NULL');
    expect(untilParam({ mode: 'date', date: later })).toBe(later);
    expect(untilParam({ mode: 'coordinator' })).toBeNull();
  });
});
