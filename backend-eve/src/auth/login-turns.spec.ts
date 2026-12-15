import { describe, expect, it } from 'vitest';
import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service.js';
import {
  LOGIN_AT_ONCE,
  LOGIN_BUSY,
  LOGIN_TURNS,
  LOGIN_WAITING_PER_CONNECTION,
} from './login-pace.js';
import { UsersService } from '../users/users.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { TwoFactorService } from './two-factor.service.js';
import type { Connection } from './client-connection.js';

// Hallazgo n.º 70: la fila para entrar era una sola, sin tope de los que esperan y sin soltar a quien ya se fue.
// Alguien sin cuenta, con muchos intentos seguidos, la llenaba y los de verdad no lograban entrar.
describe('La fila para entrar (hallazgo n.º 70)', () => {
  // Cada entrada se queda «buscando el usuario» hasta que la prueba la suelta
  const started: string[] = [];
  const open = new Map<string, () => void>();
  const service = new AuthService(
    {} as unknown as UsersService,
    {} as unknown as JwtService,
    mockRepository<Leader>(),
    mockRepository<Coordinator>(),
    {
      locateUsername: (username: string) =>
        new Promise((_, reject) => {
          started.push(username);
          open.set(username, () => reject(new Error('terminó')));
        }),
    } as unknown as TenancyService,
    {} as unknown as TwoFactorService,
  );
  const from = (key: string): Connection => ({ key, mark: '', route: '' });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const finish = async (username: string) => {
    open.get(username)?.();
    open.delete(username);
    await tick();
  };

  it('reparte los turnos por conexión, tiene tope y suelta a quien se fue', async () => {
    const results: Array<Promise<unknown>> = [];
    const login = (username: string, key: string, signal?: AbortSignal) => {
      const result = service.login(username, 'x', from(key), undefined, signal);
      result.catch(() => null);
      results.push(result);
      return result;
    };

    // Una conexión llena los turnos y su fila
    for (let i = 0; i < LOGIN_AT_ONCE + LOGIN_WAITING_PER_CONNECTION; i++)
      void login(`a${i}`, 'ip:muchos');
    await tick();
    expect(LOGIN_TURNS.state).toEqual({
      running: LOGIN_AT_ONCE,
      waiting: LOGIN_WAITING_PER_CONNECTION,
    });

    // Uno más de esa conexión: enseguida «hay muchas personas entrando» (503, no la pausa de 15 minutos)
    const extra = login('a-de-mas', 'ip:muchos');
    await expect(extra).rejects.toThrow(ServiceUnavailableException);
    await expect(extra).rejects.toThrow(LOGIN_BUSY);

    // Otra persona, desde otra conexión, no espera a que pasen los cien: entra en la vuelta siguiente
    void login('beto', 'ip:otra');
    await finish('a0');
    await finish('a1');
    expect(started).toContain('beto');
    expect(started.filter((u) => /^a\d+$/.test(u))).toHaveLength(
      LOGIN_AT_ONCE + 1,
    );

    // Quien cierra la pantalla mientras espera sale de la fila sin gastar turno
    const left = new AbortController();
    const gone = login('carla', 'ip:tercera', left.signal);
    const waiting = LOGIN_TURNS.state.waiting;
    left.abort();
    const err = await gone.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(499);
    expect(LOGIN_TURNS.state.waiting).toBe(waiting - 1);
    expect(started).not.toContain('carla');

    // Se sueltan todas: la fila queda vacía
    while (open.size > 0)
      for (const username of Array.from(open.keys())) await finish(username);
    await Promise.allSettled(results);
    expect(LOGIN_TURNS.state).toEqual({ running: 0, waiting: 0 });
  });
});
