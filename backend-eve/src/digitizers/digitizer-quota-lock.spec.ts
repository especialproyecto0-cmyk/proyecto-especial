import { describe, expect, it, vi } from 'vitest';
import { DIGITIZER_QUOTA_LOCK, oneAtATimeInQuota } from './digitizer-quota-lock.js';

// Por validar n.º 3 de la fase 4: contar el cupo y crear el digitador, de a uno por campaña
describe('El cupo de digitadores, de a uno por campaña', () => {
  it('toma el candado de esa campaña antes de contar y crear, y devuelve lo creado', async () => {
    const order: string[] = [];
    const m = { query: vi.fn(async () => order.push('candado')) };
    const db = { transaction: vi.fn(async (fn: (m: unknown) => unknown) => fn(m)) };
    const out = await oneAtATimeInQuota(db as never, 12, async () => {
      order.push('contar y crear');
      return 'creado';
    });
    expect(out).toBe('creado');
    expect(m.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock($1, $2)', [DIGITIZER_QUOTA_LOCK, 12]);
    expect(order).toEqual(['candado', 'contar y crear']);
  });

  it('un error (cupo lleno) sale tal cual y suelta el candado con la transacción', async () => {
    const db = { transaction: vi.fn(async (fn: (m: unknown) => unknown) => fn({ query: vi.fn() })) };
    await expect(oneAtATimeInQuota(db as never, 1, () => Promise.reject(new Error('Ya creaste los 2 digitadores aprobados')))).rejects.toThrow(
      'Ya creaste los 2',
    );
  });

  it('dos a la vez: el segundo cuenta después de que el primero terminó', async () => {
    // Un candado de mentira, como el de Postgres: uno espera al otro
    let tail = Promise.resolve();
    const db = {
      transaction: async (fn: (m: unknown) => Promise<unknown>) => {
        let release!: () => void;
        const before = tail;
        tail = new Promise<void>((r) => (release = r));
        await before;
        try {
          return await fn({ query: async () => undefined });
        } finally {
          release();
        }
      },
    };
    let used = 0;
    const quota = 1;
    const create = () =>
      oneAtATimeInQuota(db as never, 1, async () => {
        const seen = used;
        await new Promise((r) => setTimeout(r, 5));
        if (seen >= quota) throw new Error('cupo lleno');
        used = seen + 1;
        return 'ok';
      });
    const results = await Promise.allSettled([create(), create(), create()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(used).toBe(1);
  });

  it('sin base (pruebas de mentira) hace el trabajo sin candado', async () => {
    await expect(oneAtATimeInQuota(undefined, 1, async () => 'ok')).resolves.toBe('ok');
  });
});
