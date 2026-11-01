import { describe, expect, it } from 'vitest';
import { cleanHelperName, helperLabel, helperPassword, helperPersonName, helperShortName, helperUsernameBase } from './coordinator-helpers.rules.js';

const carlos = { firstName: 'CARLOS', lastName: 'RUIZ ORTIZ' };

describe('los ayudantes de un coordinador', () => {
  it('el nombre es opcional, en mayúsculas y solo con letras', () => {
    expect(cleanHelperName(undefined)).toBe('');
    expect(cleanHelperName('   ')).toBe('');
    expect(cleanHelperName('  maría   pérez ')).toBe('MARÍA PÉREZ');
    expect(cleanHelperName('Juan 2')).toEqual({ error: 'El nombre solo puede llevar letras' });
    expect(cleanHelperName(12)).toEqual({ error: 'El nombre no es válido' });
    expect(cleanHelperName('A'.repeat(61))).toEqual({ error: 'El nombre puede tener hasta 60 letras' });
  });

  it('su persona: con el nombre que puso el admin, o «Ayudante 2 de Carlos Ruiz»', () => {
    expect(helperPersonName('MARÍA PÉREZ GÓMEZ', 1, carlos)).toEqual({ firstName: 'MARÍA', lastName: 'PÉREZ GÓMEZ' });
    expect(helperPersonName('', 2, carlos)).toEqual({ firstName: 'AYUDANTE 2', lastName: 'DE CARLOS RUIZ' });
  });

  it('cómo sale en la planilla, el verificador y el calendario', () => {
    expect(helperLabel('MARÍA PÉREZ', 'CARLOS RUIZ ORTIZ')).toBe('MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ ORTIZ');
    expect(helperLabel('AYUDANTE 2 DE CARLOS RUIZ', 'CARLOS RUIZ ORTIZ')).toBe('AYUDANTE 2 DE CARLOS RUIZ');
    expect(helperLabel('', 'Carlos Ruiz')).toBe('AYUDANTE DE CARLOS RUIZ');
    expect(helperShortName('MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ ORTIZ')).toBe('MARÍA PÉREZ');
    expect(helperShortName('AYUDANTE 2 DE CARLOS RUIZ')).toBe('AYUDANTE 2');
  });

  it('su usuario empieza con el del coordinador, sin tildes ni espacios', () => {
    expect(helperUsernameBase(carlos)).toBe('carlos.ruiz');
    expect(helperUsernameBase({ firstName: 'JOSÉ MARÍA', lastName: 'NÚÑEZ DE LA HOZ' })).toBe('jose.nunez');
    expect(helperUsernameBase({ firstName: null, lastName: null })).toBe('coordinador');
  });

  it('su contraseña: 8 letras y números, sin los que se confunden', () => {
    const passwords = Array.from({ length: 200 }, helperPassword);
    for (const p of passwords) expect(p).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{8}$/);
    expect(new Set(passwords).size).toBeGreaterThan(195);
  });
});
