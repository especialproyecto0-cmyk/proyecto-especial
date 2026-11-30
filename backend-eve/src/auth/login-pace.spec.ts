import { describe, it, expect, beforeEach } from 'vitest';
import * as bcrypt from 'bcrypt';
import { checkPassword, forgetCheckTimes, LOGIN_AT_ONCE, LOGIN_TURNS, pretendCheck, typicalCheckMs } from './login-pace.js';

// Hallazgo n.º 66: con un usuario que no existe se espera lo de una revisión de verdad, sin hacerla
describe('El ritmo de las entradas (hallazgo n.º 66)', () => {
  beforeEach(() => forgetCheckTimes());

  it('anota cuánto tarda revisar una clave de verdad y usa la mediana', async () => {
    const hash = await bcrypt.hash('clave', 4);
    expect(typicalCheckMs()).toBe(0);
    expect(await checkPassword('clave', hash)).toBe(true);
    expect(await checkPassword('otra', hash)).toBe(false);
    expect(typicalCheckMs()).toBeGreaterThan(0);
  });

  it('sin medidas todavía, la primera espera revisa una clave de mentira una sola vez para tener la medida', async () => {
    const all = await Promise.all([pretendCheck(), pretendCheck(), pretendCheck()]);
    expect(all).toEqual([false, false, false]);
    expect(typicalCheckMs()).toBeGreaterThan(5);
  }, 20_000);

  it('esperar lo de una revisión: tarda como una de verdad, pero muchas a la vez no hacen fila en los hilos', async () => {
    const hash = await bcrypt.hash('clave', 10);
    for (let i = 0; i < 3; i++) await checkPassword('mala', hash);
    const typical = typicalCheckMs();

    let t = performance.now();
    await pretendCheck();
    const one = performance.now() - t;
    expect(one).toBeGreaterThan(typical * 0.8);

    // 40 de verdad a la vez harían fila en los 4 hilos (unas 10 veces lo de una); 40 de mentira tardan como una
    t = performance.now();
    await Promise.all(Array.from({ length: 40 }, () => pretendCheck()));
    expect(performance.now() - t).toBeLessThan(typical * 3);
  }, 30_000);

  it('las entradas se revisan de a LOGIN_AT_ONCE a la vez en todo el servidor', () => {
    expect(LOGIN_AT_ONCE).toBe(32);
    expect(LOGIN_TURNS.state).toEqual({ running: 0, waiting: 0 });
  });
});
