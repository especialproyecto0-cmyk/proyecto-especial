import { describe, expect, it } from 'vitest';
import { correctedByOf, isHelperSheet, teamScope, typedByOf, typistRows } from './coordinator-team.rules.js';

describe('lo que ve cada uno', () => {
  it('el coordinador: todo lo de sus planillas (también lo de sus ayudantes); el ayudante: lo suyo', () => {
    expect(teamScope({ username: 'carlos', role: 'coordinator' }, '79111222', 2)).toEqual({ sql: 's."fromCoordinator" = $2', value: '79111222' });
    expect(teamScope({ username: 'carlos.ruiz.ay1', role: 'ayudante' }, '79111222', 1)).toEqual({ sql: 'd."enteredBy" = $1', value: 'carlos.ruiz.ay1' });
  });
});

describe('quién lo digitó', () => {
  const current = new Set(['carlos.ruiz.ay1']);
  it('lo suyo no dice nombre', () => {
    expect(typedByOf('carlos', 'CARLOS RUIZ ORTIZ', 'carlos', current)).toBeNull();
    // Otra cuenta suya (no es planilla de ayudante): también es suyo
    expect(typedByOf('carlos.viejo', 'CARLOS RUIZ ORTIZ', 'carlos', current)).toBeNull();
  });
  it('el ayudante, corto, y si ya no está', () => {
    expect(typedByOf('carlos.ruiz.ay1', 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ ORTIZ', 'carlos', current)).toEqual({
      username: 'carlos.ruiz.ay1',
      name: 'MARÍA PÉREZ',
      gone: false,
    });
    expect(typedByOf('carlos.ruiz.ay3', 'AYUDANTE 3 DE CARLOS RUIZ', 'carlos', current)).toEqual({ username: 'carlos.ruiz.ay3', name: 'AYUDANTE 3', gone: true });
  });
  it('se reconoce la planilla de un ayudante', () => {
    expect(isHelperSheet('AYUDANTE 2 DE CARLOS RUIZ')).toBe(true);
    expect(isHelperSheet('Ana, ayudante de Carlos')).toBe(true);
    expect(isHelperSheet('AYUDANTES S.A.S.')).toBe(false);
    expect(isHelperSheet(null)).toBe(false);
  });
});

describe('quién corrigió lo devuelto', () => {
  const at = new Date('2026-11-11T16:20:00Z');
  it('el coordinador o su ayudante', () => {
    expect(correctedByOf({ correctedAt: at, correctedBy: 'carlos', correctedByName: 'CARLOS RUIZ ORTIZ', correctedByRole: 'coordinator' })).toEqual({
      username: 'carlos',
      name: 'CARLOS RUIZ ORTIZ',
      role: 'coordinator',
      at,
    });
    expect(
      correctedByOf({ correctedAt: at, correctedBy: 'carlos.ruiz.ay1', correctedByName: 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ ORTIZ', correctedByRole: 'helper' }),
    ).toMatchObject({ name: 'MARÍA PÉREZ', role: 'helper' });
  });
  it('lo corregido antes de guardar quién: no se sabe', () => {
    expect(correctedByOf({ correctedAt: at, correctedByName: null })).toBeNull();
    expect(correctedByOf({ correctedAt: null, correctedByName: 'CARLOS' })).toBeNull();
  });
});

describe('lo de cada uno con un líder', () => {
  it('junta por persona: él primero, después sus ayudantes y al final los que ya no están', () => {
    const rows = typistRows(
      [
        { username: 'carlos.ruiz.ay3', sheetName: 'AYUDANTE 3 DE CARLOS RUIZ', sent: 2, notIn: 1 },
        { username: 'carlos.ruiz.ay2', sheetName: 'PEDRO GÓMEZ, AYUDANTE DE CARLOS RUIZ', sent: 4, toVerify: 2 },
        { username: 'carlos', sheetName: 'CARLOS RUIZ', sent: 10, returned: 1 },
        { username: 'carlos', sheetName: 'CARLOS RUIZ', inBase: 8 },
        { username: 'carlos.ruiz.ay1', sheetName: 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ', sent: 6, inBase: 0 },
        { username: 'carlos.ruiz.ay1', sheetName: 'MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ', inBase: 5 },
      ],
      'carlos',
      new Set(['carlos.ruiz.ay1', 'carlos.ruiz.ay2']),
    );
    expect(rows.map((r) => [r.username, r.name, r.gone])).toEqual([
      [null, null, false],
      ['carlos.ruiz.ay1', 'MARÍA PÉREZ', false],
      ['carlos.ruiz.ay2', 'PEDRO GÓMEZ', false],
      ['carlos.ruiz.ay3', 'AYUDANTE 3', true],
    ]);
    expect(rows[0]).toMatchObject({ sent: 10, returned: 1, inBase: 8 });
    expect(rows[1]).toMatchObject({ sent: 6, inBase: 5 });
    expect(rows[3]).toMatchObject({ sent: 2, notIn: 1 });
  });
  it('sin nada, vacío', () => {
    expect(typistRows([], 'carlos', new Set())).toEqual([]);
  });
});
