import { describe, it, expect, vi } from 'vitest';

// bcrypt de mentira: cuenta cuántas se cifran a la vez
const state = vi.hoisted(() => ({ now: 0, max: 0 }));
vi.mock('bcrypt', () => ({
  hash: async (plain: string) => {
    state.now++;
    state.max = Math.max(state.max, state.now);
    await new Promise((resolve) => setTimeout(resolve, 5));
    state.now--;
    return `cifrada:${plain}`;
  },
}));

const { hashMany, HASH_AT_ONCE } = await import('./password-hash.js');

describe('hashMany — cifrar de a varias sin trabar las entradas (punto 58)', () => {
  it('en el mismo orden, y nunca más de HASH_AT_ONCE a la vez', async () => {
    state.max = 0;
    const plains = Array.from({ length: 25 }, (_, i) => `clave${i}`);
    expect(await hashMany(plains)).toEqual(plains.map((p) => `cifrada:${p}`));
    expect(HASH_AT_ONCE).toBe(2);
    expect(state.max).toBe(HASH_AT_ONCE);
  });

  it('dos tandas a la vez (dos Admin) comparten el mismo tope', async () => {
    state.max = 0;
    await Promise.all([hashMany(['a', 'b', 'c', 'd']), hashMany(['e', 'f', 'g', 'h'])]);
    expect(state.max).toBe(HASH_AT_ONCE);
  });

  it('sin nada, nada', async () => {
    expect(await hashMany([])).toEqual([]);
  });
});
