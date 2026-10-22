import { describe, it, expect } from 'vitest';
import {
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  InMemoryLoginAttempts,
  LoginPausedException,
  loginKey,
} from './login-attempts.service.js';

const wrong = () => Promise.reject(new UnauthorizedException('mala'));
const right = () => Promise.resolve('adentro');

// El cuerpo de la respuesta (lo que lee la pantalla de entrada)
async function bodyOf(
  p: Promise<unknown>,
): Promise<Record<string, unknown> | null> {
  try {
    await p;
  } catch (err) {
    if (err instanceof HttpException)
      return {
        status: err.getStatus(),
        ...(err.getResponse() as Record<string, unknown>),
      };
    throw err;
  }
  return null;
}

function clock(start = Date.parse('2026-10-22T15:00:00Z')) {
  let now = start;
  return {
    now: () => now,
    pass: (ms: number) => (now += ms),
  };
}

describe('Límite de intentos al entrar', () => {
  it('del 1.º al 4.º fallo dice cuántos quedan; el 5.º lo pone en pausa 15 minutos', async () => {
    const attempts = new InMemoryLoginAttempts();
    const left = [];
    for (let i = 0; i < 4; i++)
      left.push(
        (await bodyOf(attempts.guard('lider23', wrong)))?.['attemptsLeft'],
      );
    expect(left).toEqual([4, 3, 2, 1]);
    expect(await bodyOf(attempts.guard('lider23', wrong))).toEqual({
      status: 429,
      message: 'Demasiados intentos',
      retryAfterSeconds: 900,
      pauseMinutes: 15,
    });
  });

  it('el fallo responde igual que antes (401, «Usuario o contraseña incorrectos»)', async () => {
    const body = await bodyOf(new InMemoryLoginAttempts().guard('x', wrong));
    expect(body).toMatchObject({
      status: 401,
      message: 'Usuario o contraseña incorrectos',
    });
  });

  it('en pausa no deja entrar ni con la contraseña buena, y ni siquiera la revisa', async () => {
    const t = clock();
    const attempts = new InMemoryLoginAttempts(t.now);
    for (let i = 0; i < 5; i++) await bodyOf(attempts.guard('lider23', wrong));
    t.pass(60_000);
    let checked = false;
    const body = await bodyOf(
      attempts.guard('lider23', () => {
        checked = true;
        return right();
      }),
    );
    expect(checked).toBe(false);
    expect(body).toMatchObject({ status: 429, retryAfterSeconds: 840 });
  });

  it('pasados los 15 minutos entra, y vuelve a tener sus 5 intentos', async () => {
    const t = clock();
    const attempts = new InMemoryLoginAttempts(t.now);
    for (let i = 0; i < 5; i++) await bodyOf(attempts.guard('lider23', wrong));
    t.pass(15 * 60_000);
    expect(
      (await bodyOf(attempts.guard('lider23', wrong)))?.['attemptsLeft'],
    ).toBe(4);
    await expect(attempts.guard('lider23', right)).resolves.toBe('adentro');
  });

  it('entrar bien deja la cuenta en cero', async () => {
    const attempts = new InMemoryLoginAttempts();
    for (let i = 0; i < 4; i++) await bodyOf(attempts.guard('lider23', wrong));
    await expect(attempts.guard('lider23', right)).resolves.toBe('adentro');
    expect(
      (await bodyOf(attempts.guard('lider23', wrong)))?.['attemptsLeft'],
    ).toBe(4);
  });

  it('si pasan 15 minutos sin intentar, empieza de cero', async () => {
    const t = clock();
    const attempts = new InMemoryLoginAttempts(t.now);
    for (let i = 0; i < 4; i++) await bodyOf(attempts.guard('lider23', wrong));
    t.pass(15 * 60_000 + 1000);
    expect(
      (await bodyOf(attempts.guard('lider23', wrong)))?.['attemptsLeft'],
    ).toBe(4);
  });

  it('cuenta por usuario, sin importar mayúsculas ni espacios', async () => {
    const attempts = new InMemoryLoginAttempts();
    for (const u of ['Lider23', ' lider23', 'LIDER23 ', 'lider23'])
      await bodyOf(attempts.guard(u, wrong));
    expect(await bodyOf(attempts.guard('lider23', wrong))).toMatchObject({
      status: 429,
    });
    // Otro usuario sigue con sus 5
    expect(
      (await bodyOf(attempts.guard('otro', wrong)))?.['attemptsLeft'],
    ).toBe(4);
    expect(loginKey('  Ana.Perez ')).toBe('ana.perez');
  });

  it('una cuenta suspendida (403) es que la contraseña era la buena: no cuenta', async () => {
    const attempts = new InMemoryLoginAttempts();
    for (let i = 0; i < 4; i++) await bodyOf(attempts.guard('lider23', wrong));
    const suspended = () =>
      Promise.reject(new ForbiddenException('Tu cuenta está suspendida.'));
    expect(await bodyOf(attempts.guard('lider23', suspended))).toMatchObject({
      status: 403,
      message: 'Tu cuenta está suspendida.',
    });
    expect(
      (await bodyOf(attempts.guard('lider23', wrong)))?.['attemptsLeft'],
    ).toBe(4);
  });

  it('varios a la vez con contraseñas malas no se saltan el límite', async () => {
    const attempts = new InMemoryLoginAttempts();
    const slowWrong = () =>
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new UnauthorizedException('mala')), 5),
      );
    let checked = 0;
    const bodies = await Promise.all(
      Array.from({ length: 12 }, () =>
        bodyOf(
          attempts.guard('lider23', () => {
            checked++;
            return slowWrong();
          }),
        ),
      ),
    );
    expect(bodies.filter((b) => b?.status === 401)).toHaveLength(4);
    expect(bodies.filter((b) => b?.status === 429)).toHaveLength(8);
    expect(checked).toBe(5);
  });

  it('varios a la vez con la contraseña buena entran todos (ej. varias pestañas)', async () => {
    const attempts = new InMemoryLoginAttempts();
    const slowRight = () =>
      new Promise<string>((resolve) => setTimeout(() => resolve('adentro'), 5));
    const results = await Promise.all(
      Array.from({ length: 12 }, () => attempts.guard('admin', slowRight)),
    );
    expect(results).toEqual(Array(12).fill('adentro'));
    expect(await attempts.paused()).toEqual(new Map());
  });

  it('usuarios distintos no se esperan entre sí', async () => {
    const attempts = new InMemoryLoginAttempts();
    let release: () => void = () => undefined;
    const slow = attempts.guard(
      'lento',
      () => new Promise<string>((resolve) => (release = () => resolve('ok'))),
    );
    await expect(attempts.guard('otro', right)).resolves.toBe('adentro');
    release();
    await expect(slow).resolves.toBe('ok');
  });

  it('desbloquear la deja en cero, y la lista de pausados dice hasta cuándo', async () => {
    const t = clock();
    const attempts = new InMemoryLoginAttempts(t.now);
    for (let i = 0; i < 5; i++) await bodyOf(attempts.guard('lider23', wrong));
    expect(await attempts.paused()).toEqual(
      new Map([['lider23', new Date(t.now() + 15 * 60_000)]]),
    );
    expect(await attempts.clear(['lider23', 'nadie'])).toBe(1);
    expect(await attempts.paused()).toEqual(new Map());
    await expect(attempts.guard('lider23', right)).resolves.toBe('adentro');
  });

  it('la pausa es un 429 con los segundos que faltan', () => {
    const e = new LoginPausedException(61);
    expect(e.getStatus()).toBe(429);
    expect(e.getResponse()).toMatchObject({ retryAfterSeconds: 61 });
  });
});
