import { describe, it, expect } from 'vitest';
import { RATE_LIMITS, RateLimiter } from './digitizer-rate.js';

describe('freno a las consultas del digitador', () => {
  it('deja hasta el máximo en la ventana; después frena, y lo anota una sola vez por racha', () => {
    let now = 0;
    const limiter = new RateLimiter(() => now);
    const limit = { max: 3, windowMs: 60_000 };
    expect([1, 2, 3].map(() => limiter.hit('1:ana:check', limit).ok)).toEqual([true, true, true]);
    expect(limiter.hit('1:ana:check', limit)).toEqual({ ok: false, firstBlock: true });
    expect(limiter.hit('1:ana:check', limit)).toEqual({ ok: false, firstBlock: false });
    // Otro digitador (u otra campaña) no se afecta
    expect(limiter.hit('1:luis:check', limit).ok).toBe(true);
    expect(limiter.hit('2:ana:check', limit).ok).toBe(true);
    // Pasada la ventana, vuelve a poder (y una nueva racha se anota otra vez)
    now = 61_000;
    expect(limiter.hit('1:ana:check', limit).ok).toBe(true);
    limiter.hit('1:ana:check', limit);
    limiter.hit('1:ana:check', limit);
    expect(limiter.hit('1:ana:check', limit)).toEqual({ ok: false, firstBlock: true });
  });

  it('digitando a mano no se llega: 1 cédula cada 2 segundos son 30 por minuto', () => {
    let now = 0;
    const limiter = new RateLimiter(() => now);
    let blocked = 0;
    for (let i = 0; i < 600; i++, now += 2000) if (!limiter.hit('1:ana:check', RATE_LIMITS.check).ok) blocked++;
    expect(blocked).toBe(0);
  });

  it('no crece sin fin: olvida a quien lleva rato sin consultar', () => {
    let now = 0;
    const limiter = new RateLimiter(() => now);
    for (let i = 0; i < 999; i++) limiter.hit(`1:u${i}:check`, RATE_LIMITS.check);
    now = 3 * 60 * 60_000;
    limiter.hit('1:nuevo:check', RATE_LIMITS.check);
    expect(limiter.size).toBe(1);
  });
});
