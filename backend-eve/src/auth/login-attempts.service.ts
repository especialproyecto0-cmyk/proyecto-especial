import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { errorText } from '../backups/backup-format.js';

// Límite de intentos al entrar: al 5.º intento fallido seguido con el mismo
// usuario, ese usuario queda en pausa 15 minutos (aunque después pongan la
// contraseña buena). Sin esto, un programa podía probar millones de
// contraseñas al día. Si pasan 15 minutos sin intentar, se empieza de cero;
// entrar bien, o que el admin le dé una contraseña nueva o lo desbloquee
// (Credenciales), también lo deja en cero.
export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_PAUSE_MINUTES = 15;
const PAUSE_SECONDS = LOGIN_PAUSE_MINUTES * 60;
const BAD_CREDENTIALS = 'Usuario o contraseña incorrectos';
// Las filas viejas (sobre todo de usuarios que no existen) se borran solas
const CLEANUP_EVERY_MS = 10 * 60_000;

// El usuario tal como lo escribieron, sin espacios a los lados y en minúsculas
export function loginKey(username: unknown): string {
  return (typeof username === 'string' ? username : '')
    .trim()
    .toLowerCase()
    .slice(0, 120);
}

// 429 con los segundos que faltan: la pantalla de entrada cuenta hacia atrás
export class LoginPausedException extends HttpException {
  constructor(seconds: number) {
    super(
      {
        message: 'Demasiados intentos',
        retryAfterSeconds: seconds,
        pauseMinutes: LOGIN_PAUSE_MINUTES,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

// Lo que lleva un usuario al empezar un intento
interface Attempt {
  attempts: number; // contando este
  pausedSeconds: number; // > 0: está en pausa (este no cuenta)
}

// La regla, igual para la base y para las pruebas (ver InMemoryLoginAttempts)
export abstract class LoginAttemptsBase {
  // Cuenta el intento ANTES de revisar la contraseña: así varios a la vez (en
  // varios servidores) no se saltan el límite.
  protected abstract begin(key: string): Promise<Attempt>;
  // La pone en pausa (o deja la que ya tenía); devuelve los segundos que faltan
  protected abstract pause(key: string): Promise<number>;
  abstract clear(keys: string[]): Promise<number>;
  // Los usuarios en pausa ahora mismo, con hasta cuándo
  abstract paused(): Promise<Map<string, Date>>;

  // Los intentos de un mismo usuario en este servidor van uno detrás de otro:
  // si llegan varios a la vez con la contraseña buena (ej. varias pestañas)
  // entran todos, y una ráfaga de malas igual se frena al 5.º.
  private readonly queues = new Map<string, Promise<unknown>>();

  // check: revisa usuario y contraseña. Un 401 es contraseña mala (cuenta); un
  // 403 (cuenta suspendida, plazo vencido) es que la contraseña era la buena.
  guard<T>(username: unknown, check: () => Promise<T>): Promise<T> {
    const key = loginKey(username);
    const run = (this.queues.get(key) ?? Promise.resolve()).then(() =>
      this.attempt(key, check),
    );
    const done = run.catch(() => undefined);
    this.queues.set(key, done);
    void done.then(() => {
      if (this.queues.get(key) === done) this.queues.delete(key);
    });
    return run;
  }

  private async attempt<T>(key: string, check: () => Promise<T>): Promise<T> {
    const { attempts, pausedSeconds } = await this.begin(key);
    if (pausedSeconds > 0) throw new LoginPausedException(pausedSeconds);
    // Varios a la vez con el mismo usuario (en otro servidor) y ya se pasaron
    if (attempts > MAX_LOGIN_ATTEMPTS)
      throw new LoginPausedException(await this.pause(key));

    let result: T;
    try {
      result = await check();
    } catch (err) {
      if (err instanceof ForbiddenException) await this.clear([key]);
      if (!(err instanceof UnauthorizedException)) throw err;
      if (attempts >= MAX_LOGIN_ATTEMPTS)
        throw new LoginPausedException(await this.pause(key));
      throw new UnauthorizedException({
        message: BAD_CREDENTIALS,
        attemptsLeft: MAX_LOGIN_ATTEMPTS - attempts,
        pauseMinutes: LOGIN_PAUSE_MINUTES,
      });
    }
    await this.clear([key]);
    return result;
  }
}

@Injectable()
export class LoginAttempts extends LoginAttemptsBase {
  private readonly logger = new Logger('Intentos de entrar');
  private lastCleanup = 0;

  constructor(private readonly main: DataSource) {
    super();
  }

  protected async begin(key: string): Promise<Attempt> {
    this.cleanupNowAndThen();
    // En pausa: no cuenta ni cambia nada. Si la pausa ya pasó, o pasaron 15
    // minutos desde el último intento, empieza de cero.
    const rows: Array<{ attempts: number; pausedSeconds: number }> =
      await this.main.query(
        `INSERT INTO public.login_attempts AS a (key, attempts, "lastAttemptAt", "lockedUntil")
         VALUES ($1, 1, now(), NULL)
         ON CONFLICT (key) DO UPDATE SET
           attempts = CASE
             WHEN a."lockedUntil" > now() THEN a.attempts
             WHEN a."lockedUntil" IS NOT NULL OR a."lastAttemptAt" < now() - make_interval(secs => $2) THEN 1
             ELSE a.attempts + 1 END,
           "lastAttemptAt" = CASE WHEN a."lockedUntil" > now() THEN a."lastAttemptAt" ELSE now() END,
           "lockedUntil" = CASE WHEN a."lockedUntil" > now() THEN a."lockedUntil" ELSE NULL END
         RETURNING attempts,
           GREATEST(0, CEIL(EXTRACT(EPOCH FROM ("lockedUntil" - now()))))::int AS "pausedSeconds"`,
        [key, PAUSE_SECONDS],
      );
    return rows[0];
  }

  protected async pause(key: string): Promise<number> {
    const rows: Array<{ seconds: number }> = await this.main.query(
      `INSERT INTO public.login_attempts AS a (key, attempts, "lastAttemptAt", "lockedUntil")
       VALUES ($1, $2, now(), now() + make_interval(secs => $3))
       ON CONFLICT (key) DO UPDATE SET
         "lockedUntil" = CASE WHEN a."lockedUntil" > now() THEN a."lockedUntil"
                              ELSE now() + make_interval(secs => $3) END
       RETURNING GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("lockedUntil" - now()))))::int AS seconds`,
      [key, MAX_LOGIN_ATTEMPTS, PAUSE_SECONDS],
    );
    return rows[0].seconds;
  }

  async clear(keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    const res: unknown = await this.main.query(
      `DELETE FROM public.login_attempts WHERE key = ANY($1)`,
      [keys],
    );
    // En Postgres, TypeORM responde un DELETE como [filas, cuántas borró]
    return Array.isArray(res) && typeof res[1] === 'number' ? res[1] : 0;
  }

  async paused(): Promise<Map<string, Date>> {
    const rows: Array<{ key: string; lockedUntil: Date }> =
      await this.main.query(
        `SELECT key, "lockedUntil" FROM public.login_attempts WHERE "lockedUntil" > now()`,
      );
    return new Map(rows.map((r) => [r.key, new Date(r.lockedUntil)]));
  }

  // Cada tanto (no en cada intento), borra lo de hace más de un día
  private cleanupNowAndThen(): void {
    if (Date.now() - this.lastCleanup < CLEANUP_EVERY_MS) return;
    this.lastCleanup = Date.now();
    this.main
      .query(
        `DELETE FROM public.login_attempts
          WHERE "lastAttemptAt" < now() - interval '1 day'
            AND ("lockedUntil" IS NULL OR "lockedUntil" < now())`,
      )
      .catch((err) =>
        this.logger.warn(`No se pudieron borrar los viejos: ${errorText(err)}`),
      );
  }
}

// Igual que LoginAttempts pero en memoria: para las pruebas (que arman los
// servicios sin base de datos). La app siempre usa LoginAttempts.
export class InMemoryLoginAttempts extends LoginAttemptsBase {
  private readonly rows = new Map<
    string,
    { attempts: number; lastAttemptAt: number; lockedUntil: number | null }
  >();

  constructor(private readonly now: () => number = Date.now) {
    super();
  }

  protected begin(key: string): Promise<Attempt> {
    const now = this.now();
    const row = this.rows.get(key);
    if (row?.lockedUntil && row.lockedUntil > now) {
      return Promise.resolve({
        attempts: row.attempts,
        pausedSeconds: Math.ceil((row.lockedUntil - now) / 1000),
      });
    }
    const fresh =
      !row ||
      row.lockedUntil !== null ||
      row.lastAttemptAt < now - PAUSE_SECONDS * 1000;
    const attempts = fresh ? 1 : row.attempts + 1;
    this.rows.set(key, { attempts, lastAttemptAt: now, lockedUntil: null });
    return Promise.resolve({ attempts, pausedSeconds: 0 });
  }

  protected pause(key: string): Promise<number> {
    const now = this.now();
    const row = this.rows.get(key) ?? {
      attempts: MAX_LOGIN_ATTEMPTS,
      lastAttemptAt: now,
      lockedUntil: null,
    };
    if (!row.lockedUntil || row.lockedUntil <= now)
      row.lockedUntil = now + PAUSE_SECONDS * 1000;
    this.rows.set(key, row);
    return Promise.resolve(
      Math.max(1, Math.ceil((row.lockedUntil - now) / 1000)),
    );
  }

  clear(keys: string[]): Promise<number> {
    return Promise.resolve(keys.filter((k) => this.rows.delete(k)).length);
  }

  paused(): Promise<Map<string, Date>> {
    const now = this.now();
    const out = new Map<string, Date>();
    for (const [key, row] of this.rows)
      if (row.lockedUntil && row.lockedUntil > now)
        out.set(key, new Date(row.lockedUntil));
    return Promise.resolve(out);
  }
}
