import { describe, it, expect, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import {
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CLEANUP_PART,
  InMemoryLoginAttempts,
  LoginAttempts,
  LoginPausedException,
  STALE_AFTER_SECONDS,
  MAX_CONNECTION_FAILURES,
  connectionLimitMode,
  loginKey,
} from './login-attempts.service.js';
import { clientConnection, type Connection } from './client-connection.js';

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
    expect(loginKey('  Ana.Perez ')).toBe('u:ana.perez');
    expect(loginKey('   ')).toBe('');
  });

  it('lo que se escribe al entrar nunca cae en el contador de un código (hallazgo n.º 31)', async () => {
    const attempts = new InMemoryLoginAttempts();
    // Alguien escribe como usuario la llave del código de seguridad o de la verificación en dos pasos de un Admin
    for (const typed of ['codigo-seguridad:7:jorge.admin', '2fa:jorge.admin']) {
      for (let i = 0; i < 6; i++) await bodyOf(attempts.guard(typed, wrong));
      // El código de esa cuenta sigue con sus 5 intentos
      expect((await bodyOf(attempts.guardCode(typed, wrong)))?.['attemptsLeft'], typed).toBe(4);
    }
    expect([...(await attempts.paused()).keys()].sort()).toEqual(['u:2fa:jorge.admin', 'u:codigo-seguridad:7:jorge.admin']);
    // Un código nunca usa la llave de un usuario
    expect(() => attempts.guardCode('u:ana', wrong)).toThrow();
    expect(() => attempts.guardCode('', wrong)).toThrow();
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
      new Map([['u:lider23', new Date(t.now() + 15 * 60_000)]]),
    );
    expect(await attempts.clear([loginKey('lider23'), loginKey('nadie')])).toBe(1);
    expect(await attempts.paused()).toEqual(new Map());
    await expect(attempts.guard('lider23', right)).resolves.toBe('adentro');
  });

  it('sin usuario (vacío o solo espacios) no hay cuenta que pausar: siempre el fallo de siempre, nunca 429', async () => {
    const attempts = new InMemoryLoginAttempts();
    for (const username of ['', '   ', undefined, '', '', '  ', ''])
      expect(await bodyOf(attempts.guard(username, wrong))).toMatchObject({
        status: 401,
        message: 'mala',
      });
    expect(await attempts.paused()).toEqual(new Map());
  });

  it('la pausa es un 429 con los segundos que faltan', () => {
    const e = new LoginPausedException(61);
    expect(e.getStatus()).toBe(429);
    expect(e.getResponse()).toMatchObject({ retryAfterSeconds: 61 });
  });
});

describe('Límite de intentos por conexión de internet', () => {
  // Una conexión ya identificada (ver clientConnection)
  const net = (id: string): Connection => ({
    key: `ip:${id}`,
    mark: id.slice(0, 6),
    route: 'afuera › interna',
  });
  const status = async (p: Promise<unknown>) => (await bodyOf(p))?.['status'];
  const N = MAX_CONNECTION_FAILURES;

  // n fallos desde una conexión, cada uno con un usuario distinto (nunca
  // llega a 5 con ninguno)
  async function spray(
    attempts: InMemoryLoginAttempts,
    from: Connection,
    n: number,
    first = 0,
  ) {
    const out = [];
    for (let i = first; i < first + n; i++)
      out.push(await status(attempts.guard(`usuario${i}`, wrong, from)));
    return out;
  }

  it(`${N} fallos con usuarios distintos desde la misma conexión: queda en pausa; otra conexión sigue`, async () => {
    const attempts = new InMemoryLoginAttempts();
    const statuses = await spray(attempts, net('sede1'), N);
    expect(statuses.slice(0, N - 1)).toEqual(Array(N - 1).fill(401));
    expect(statuses[N - 1]).toBe(429);
    // En pausa: ni con la contraseña buena, y ni siquiera la revisa
    let checked = false;
    const body = await bodyOf(
      attempts.guard(
        'otro',
        () => {
          checked = true;
          return right();
        },
        net('sede1'),
      ),
    );
    expect(checked).toBe(false);
    expect(body).toMatchObject({ status: 429, retryAfterSeconds: 900 });
    await expect(attempts.guard('otro', right, net('sede2'))).resolves.toBe(
      'adentro',
    );
  });

  it('sin usuario también cuenta para la conexión', async () => {
    const attempts = new InMemoryLoginAttempts();
    const statuses = [];
    for (let i = 0; i < N; i++)
      statuses.push(await status(attempts.guard('', wrong, net('sede1'))));
    expect(statuses.slice(0, N - 1)).toEqual(Array(N - 1).fill(401));
    expect(statuses[N - 1]).toBe(429);
  });

  it('la conexión en pausa no gasta los intentos del usuario', async () => {
    const attempts = new InMemoryLoginAttempts();
    await spray(attempts, net('sede1'), N);
    for (let i = 0; i < 3; i++)
      expect(await status(attempts.guard('lider23', wrong, net('sede1')))).toBe(
        429,
      );
    expect(
      (await bodyOf(attempts.guard('lider23', wrong, net('casa'))))?.[
        'attemptsLeft'
      ],
    ).toBe(4);
  });

  it('entrar bien no cuenta, pero tampoco borra los fallos', async () => {
    const attempts = new InMemoryLoginAttempts();
    await spray(attempts, net('sede1'), N - 10);
    for (let i = 0; i < 20; i++)
      await attempts.guard(`bueno${i}`, right, net('sede1'));
    expect(await spray(attempts, net('sede1'), 10, 1000)).toEqual([
      ...Array(9).fill(401),
      429,
    ]);
  });

  it('los 15 minutos corren desde el primer fallo: las entradas buenas no los alargan', async () => {
    const t = clock();
    const attempts = new InMemoryLoginAttempts(t.now);
    await spray(attempts, net('sede1'), 30);
    // Una sede con gente entrando bien cada minuto
    for (let m = 0; m < 16; m++) {
      t.pass(60_000);
      await attempts.guard(`bueno${m}`, right, net('sede1'));
    }
    // Ya pasaron los 15 minutos: los 30 de antes no cuentan
    expect(await spray(attempts, net('sede1'), N - 1, 1000)).toEqual(
      Array(N - 1).fill(401),
    );
  });

  it('el 5.º fallo de un usuario también cuenta para la conexión; uno que ya estaba en pausa no', async () => {
    const attempts = new InMemoryLoginAttempts();
    for (let i = 0; i < 5; i++)
      await attempts.guard('lider23', wrong, net('sede1')).catch(() => null);
    // Con el usuario en pausa no se revisa la contraseña: no es un fallo
    for (let i = 0; i < 20; i++)
      await attempts.guard('lider23', wrong, net('sede1')).catch(() => null);
    expect(await spray(attempts, net('sede1'), N - 5)).toEqual([
      ...Array(N - 6).fill(401),
      429,
    ]);
  });

  it('una cuenta suspendida (403) es contraseña buena: no cuenta para la conexión', async () => {
    const attempts = new InMemoryLoginAttempts();
    const suspended = () =>
      Promise.reject(new ForbiddenException('Tu cuenta está suspendida.'));
    for (let i = 0; i < 30; i++)
      await attempts.guard(`s${i}`, suspended, net('sede1')).catch(() => null);
    expect(await spray(attempts, net('sede1'), N - 1)).toEqual(
      Array(N - 1).fill(401),
    );
  });

  it('varios a la vez desde la misma conexión no se saltan el límite', async () => {
    const attempts = new InMemoryLoginAttempts();
    let checked = 0;
    const slowWrong = () => {
      checked++;
      return new Promise<never>((_, reject) =>
        setTimeout(() => reject(new UnauthorizedException('mala')), 5),
      );
    };
    const bodies = await Promise.all(
      Array.from({ length: N + 30 }, (_, i) =>
        bodyOf(attempts.guard(`u${i}`, slowWrong, net('sede1'))),
      ),
    );
    expect(checked).toBe(N);
    expect(bodies.filter((b) => b?.status === 401)).toHaveLength(N - 1);
  });

  it('solo mirando: no bloquea a nadie, y lo anota en los registros sin la IP', async () => {
    const attempts = new InMemoryLoginAttempts(Date.now, 'watch');
    // Como llega por el borde de Railway (ver clientConnection)
    const from = clientConnection({
      headers: {
        'x-forwarded-for': '181.50.1.2, 34.1.2.3',
        'x-real-ip': '181.50.1.2',
        'x-railway-edge': 'mia1',
      },
      socket: { remoteAddress: '10.0.0.5' },
    });
    expect(from.key).not.toBeNull();
    expect(await spray(attempts, from, N + 10)).toEqual(
      Array(N + 10).fill(401),
    );
    await expect(attempts.guard('otro', right, from)).resolves.toBe('adentro');
    expect(attempts.notes[0]).toBe(
      `Límite por conexión (solo mirando): intento fallido desde la conexión «${from.mark}» ` +
        `(lleva 1 de ${N}; llegó por: ${from.detail}).`,
    );
    expect(
      attempts.notes.filter((n) => n.includes('habría quedado en pausa')),
    ).toHaveLength(1);
    expect(from.detail).toMatch(
      new RegExp(
        `^afuera «${from.mark}» › afuera «[0-9a-f]{6}» › interna; señales: x-real-ip=«${from.mark}»; x-railway-edge=mia1$`,
      ),
    );
    expect(attempts.notes.join('\n')).not.toMatch(/181\.50|34\.1/);
  });

  it('activo: anota solo cuando una conexión queda en pausa', async () => {
    const attempts = new InMemoryLoginAttempts();
    await spray(attempts, net('sede1'), N + 2);
    expect(attempts.notes).toEqual([
      `Límite por conexión: la conexión «sede1» quedó en pausa 15 minutos (${N} intentos fallidos).`,
    ]);
  });

  it('si no se sabe desde qué conexión llega, no actúa (y lo anota una vez)', async () => {
    const attempts = new InMemoryLoginAttempts();
    const unknown = { key: null, mark: '', route: 'interna' };
    expect(await spray(attempts, unknown, N + 10)).toEqual(
      Array(N + 10).fill(401),
    );
    expect(attempts.notes).toHaveLength(1);
    expect(attempts.notes[0]).toContain('no se pudo saber');
  });

  it('apagado (LOGIN_IP_LIMIT=off): ni cuenta ni anota', async () => {
    const attempts = new InMemoryLoginAttempts(Date.now, 'off');
    expect(await spray(attempts, net('sede1'), N + 10)).toEqual(
      Array(N + 10).fill(401),
    );
    expect(attempts.notes).toEqual([]);
  });

  it('LOGIN_IP_LIMIT: on, watch u off; sin ella (o con otra cosa), solo mirando', () => {
    expect(connectionLimitMode('on')).toBe('on');
    expect(connectionLimitMode(' OFF ')).toBe('off');
    expect(connectionLimitMode(undefined)).toBe('watch');
    expect(connectionLimitMode('si')).toBe('watch');
  });
});

// Hallazgo n.º 79: cada intento con un usuario inventado dejaba una fila por un día; con muchos, la tabla crecía sin
// tope. Ahora se borra lo que ya no cuenta (sin pausa y sin intentos en 20 minutos), de a partes.
describe('la limpieza de los intentos viejos', () => {
  it('borra lo de hace más de 20 minutos sin pausa vigente, de a partes', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([[], CLEANUP_PART])
      .mockResolvedValueOnce([[], 7]);
    const attempts = new LoginAttempts({ query } as unknown as DataSource);
    expect(await attempts.removeStale()).toBe(CLEANUP_PART + 7);
    expect(query).toHaveBeenCalledTimes(2);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/"lastAttemptAt" < now\(\) - make_interval\(secs => \$1\)/);
    expect(sql).toMatch(/"lockedUntil" IS NULL OR "lockedUntil" < now\(\)/);
    expect(params).toEqual([STALE_AFTER_SECONDS, CLEANUP_PART]);
    // 15 minutos de la pausa más un margen: lo que ya no cuenta para nada, y nunca un día
    expect(STALE_AFTER_SECONDS).toBe(20 * 60);
  });

  it('una fila de hace 20 minutos sin pausa ya no cuenta: el siguiente intento empieza de cero', async () => {
    let now = Date.now();
    const attempts = new InMemoryLoginAttempts(() => now);
    for (let i = 0; i < 4; i++) await attempts.guard('ana', wrong).catch(() => null);
    now += STALE_AFTER_SECONDS * 1000;
    // Si contara, este sería el 5.º (pausa); empieza de cero: sigue siendo «contraseña incorrecta»
    await expect(attempts.guard('ana', wrong)).rejects.toThrow(UnauthorizedException);
  });
});
