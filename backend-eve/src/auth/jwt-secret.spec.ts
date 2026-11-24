import { describe, expect, it } from 'vitest';
import { DEV_JWT_SECRET, isProduction, jwtSecret, productionKeyProblems } from './jwt-secret.js';

// Hallazgo n.º 26: en producción el servidor no arranca sin sus llaves (si no, firmaría los pases con una llave que
// está en el código). Los mensajes nunca dicen los valores.
const long = 'x'.repeat(40);

describe('productionKeyProblems', () => {
  it('en local no exige nada (sigue con la llave de desarrollo)', () => {
    expect(productionKeyProblems({})).toEqual({ errors: [], warnings: [] });
    expect(isProduction({})).toBe(false);
  });

  it('en Railway o con NODE_ENV=production es producción', () => {
    expect(isProduction({ RAILWAY_ENVIRONMENT_NAME: 'production' })).toBe(true);
    expect(isProduction({ RAILWAY_PROJECT_ID: 'p' })).toBe(true);
    expect(isProduction({ NODE_ENV: 'production' })).toBe(true);
  });

  it('en producción, sin JWT_SECRET o con la de desarrollo, no arranca; sin la de los dos pasos, tampoco', () => {
    const prod = { RAILWAY_ENVIRONMENT_NAME: 'production' };
    expect(productionKeyProblems(prod).errors).toHaveLength(2);
    expect(productionKeyProblems({ ...prod, JWT_SECRET: DEV_JWT_SECRET, SUPERADMIN_2FA_KEY: long }).errors).toEqual([
      expect.stringContaining('Falta JWT_SECRET'),
    ]);
    expect(productionKeyProblems({ ...prod, JWT_SECRET: '   ', SUPERADMIN_2FA_KEY: long }).errors).toHaveLength(1);
    expect(productionKeyProblems({ ...prod, JWT_SECRET: long }).errors).toEqual([expect.stringContaining('Falta SUPERADMIN_2FA_KEY')]);
  });

  it('con las dos, arranca; si alguna es corta, solo avisa', () => {
    const prod = { NODE_ENV: 'production' };
    expect(productionKeyProblems({ ...prod, JWT_SECRET: long, SUPERADMIN_2FA_KEY: long })).toEqual({ errors: [], warnings: [] });
    const short = productionKeyProblems({ ...prod, JWT_SECRET: 'corta', SUPERADMIN_2FA_KEY: 'corta' });
    expect(short.errors).toEqual([]);
    expect(short.warnings).toHaveLength(2);
  });

  it('nunca dice el valor de una llave', () => {
    const secret = 'una-llave-secreta-que-no-debe-salir';
    const { errors, warnings } = productionKeyProblems({ NODE_ENV: 'production', JWT_SECRET: 'abc', SUPERADMIN_2FA_KEY: secret.slice(0, 10) });
    expect(JSON.stringify({ errors, warnings })).not.toContain('abc');
    expect(JSON.stringify({ errors, warnings })).not.toContain(secret.slice(0, 10));
  });

  it('sin la variable (o vacía) usa la de desarrollo', () => {
    const before = process.env.JWT_SECRET;
    process.env.JWT_SECRET = '';
    expect(jwtSecret()).toBe(DEV_JWT_SECRET);
    if (before === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = before;
  });
});
