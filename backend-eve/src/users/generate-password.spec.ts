import { describe, expect, it } from 'vitest';
import { generatePassword } from './users.service.js';

// Las contraseñas de Credenciales (generar y restablecer) con el generador seguro (hallazgo n.º 16)
describe('generatePassword', () => {
  it('8 letras y números, sin los que se confunden (0/O, 1/l/I)', () => {
    for (let i = 0; i < 500; i++) {
      const p = generatePassword();
      expect(p).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{8}$/);
    }
  });

  it('no se repiten (1.000 seguidas, todas distintas)', () => {
    expect(new Set(Array.from({ length: 1000 }, () => generatePassword())).size).toBe(1000);
  });

  it('no usa Math.random', () => {
    const original = Math.random;
    Math.random = () => {
      throw new Error('Math.random no es para claves');
    };
    try {
      expect(generatePassword()).toHaveLength(8);
    } finally {
      Math.random = original;
    }
  });
});
