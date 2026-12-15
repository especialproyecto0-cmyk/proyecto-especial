import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { errorText } from '../backups/backup-format.js';
import type { Connection } from './client-connection.js';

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
// Las filas viejas (sobre todo de usuarios que no existen) se borran solas. Una fila sin pausa y sin intentos en
// 15 minutos ya no cuenta para nada (el siguiente intento empieza de cero), así que se borra a los 20 minutos y no
// después de un día: con muchos intentos de usuarios inventados, la tabla crecía sin tope y su limpieza se volvía
// pesada para todas las campañas (hallazgo n.º 79). Se borra de a partes, para que ninguna limpieza sea larga.
const CLEANUP_EVERY_MS = 5 * 60_000;
export const STALE_AFTER_SECONDS = PAUSE_SECONDS + 5 * 60;
export const CLEANUP_PART = 50_000;

// Además, por conexión de internet (ver clientConnection): con 100 fallos en
// 15 minutos desde la misma conexión, sin importar el usuario, esa conexión
// queda en pausa 15 minutos. Frena al que prueba pocas contraseñas con muchos
// usuarios, que nunca llega a 5 con ninguno. Es amplio a propósito: una sede
// con un solo wifi, una capacitación con muchos aprendiendo a entrar, o los
// celulares de un operador, salen por la misma IP.
export const MAX_CONNECTION_FAILURES = 100;

// LOGIN_IP_LIMIT: 'on' bloquea; 'watch' solo cuenta y lo escribe en los
// registros (para comprobar en Railway que la IP llega bien antes de bloquear
// a nadie); 'off' lo apaga. Sin la variable: 'watch', por ahora.
export type ConnectionLimitMode = 'off' | 'watch' | 'on';
const DEFAULT_CONNECTION_MODE: ConnectionLimitMode = 'watch';

export function connectionLimitMode(
  value = process.env.LOGIN_IP_LIMIT,
): ConnectionLimitMode {
  const v = value?.trim().toLowerCase();
  return v === 'off' || v === 'watch' || v === 'on'
    ? v
    : DEFAULT_CONNECTION_MODE;
}

const MODE_TEXT: Record<ConnectionLimitMode, string> = {
  off: 'apagado (LOGIN_IP_LIMIT=off)',
  watch: `solo mirando: cuenta los fallos por conexión pero no bloquea (LOGIN_IP_LIMIT=on para activarlo)`,
  on: `activo: ${MAX_CONNECTION_FAILURES} fallos en ${LOGIN_PAUSE_MINUTES} minutos desde una conexión y queda en pausa`,
};

// El usuario tal como lo escribieron, sin espacios a los lados y en minúsculas, con «u:» adelante. En la misma tabla
// van otros contadores («ip:…» de las conexiones, «codigo-seguridad:…» del código de seguridad): con la marca, lo que
// alguien escriba al entrar nunca cae en uno de esos (hallazgo n.º 31). Vacío: no hay cuenta que contar.
export const LOGIN_KEY_PREFIX = 'u:';
export function loginKey(username: unknown): string {
  const name = (typeof username === 'string' ? username : '')
    .trim()
    .toLowerCase()
    .slice(0, 120 - LOGIN_KEY_PREFIX.length);
  return name ? LOGIN_KEY_PREFIX + name : '';
}

// 429 con los segundos que faltan: la pantalla de entrada cuenta hacia atrás.
// afterWrongPassword: la pausa llegó porque esta contraseña era mala (y no
// porque ya estaba en pausa): para la cuenta por conexión es un fallo.
export class LoginPausedException extends HttpException {
  constructor(
    seconds: number,
    readonly afterWrongPassword = false,
  ) {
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
  // varios servidores) no se saltan el límite. fixedWindow (por conexión): los
  // 15 minutos corren desde el primer intento y no se alargan con cada uno —
  // si no, en una sede con gente entrando todo el día, los errores de tipeo
  // del día entero se irían sumando.
  protected abstract begin(
    key: string,
    fixedWindow?: boolean,
  ): Promise<Attempt>;
  // La pone en pausa (o deja la que ya tenía); devuelve los segundos que faltan
  protected abstract pause(key: string): Promise<number>;
  // Descuenta un intento que no fue un fallo (por conexión: entró bien)
  protected abstract undo(key: string): Promise<void>;
  abstract clear(keys: string[]): Promise<number>;
  // Los usuarios en pausa ahora mismo, con hasta cuándo
  abstract paused(): Promise<Map<string, Date>>;

  // Lo que va a los registros (Railway › Deploy Logs). Nunca la IP.
  protected note(text: string): void {
    void text;
  }

  protected connectionMode(): ConnectionLimitMode {
    return connectionLimitMode();
  }

  // Los intentos de un mismo usuario en este servidor van uno detrás de otro:
  // si llegan varios a la vez con la contraseña buena (ej. varias pestañas)
  // entran todos, y una ráfaga de malas igual se frena al 5.º.
  private readonly queues = new Map<string, Promise<unknown>>();
  private lastUnknownNote = 0;

  // check: revisa usuario y contraseña. Un 401 es contraseña mala (cuenta); un
  // 403 (cuenta suspendida, plazo vencido) es que la contraseña era la buena.
  // from: desde qué conexión llega (ver clientConnection).
  // wrongText: lo que dice un fallo (el código de la verificación en dos pasos
  // cuenta aparte, con su propio texto: ver two-factor.service.ts).
  guard<T>(
    username: unknown,
    check: () => Promise<T>,
    from?: Connection,
    wrongText = BAD_CREDENTIALS,
  ): Promise<T> {
    // Sin usuario (vacío o solo espacios) no hay cuenta que poner en pausa:
    // responde el fallo de siempre y no cuenta por usuario; por conexión, sí.
    return this.counted(loginKey(username), check, from, wrongText);
  }

  // Los códigos (el de la verificación en dos pasos, el de seguridad, el de
  // las notas de la libreta): cada uno con su contador, con una llave de
  // adentro tal cual («2fa:…», «codigo-seguridad:…»). Lo que alguien escribe
  // como usuario lleva «u:» adelante, así nunca cae en uno de estos y no
  // puede dejar a otro sin su código (hallazgo n.º 31).
  guardCode<T>(
    key: string,
    check: () => Promise<T>,
    from?: Connection,
    wrongText = BAD_CREDENTIALS,
  ): Promise<T> {
    if (!key || key.startsWith(LOGIN_KEY_PREFIX)) {
      throw new Error('La llave de un código no puede ser la de un usuario');
    }
    return this.counted(key.slice(0, 120), check, from, wrongText);
  }

  private counted<T>(
    key: string,
    check: () => Promise<T>,
    from: Connection | undefined,
    wrongText: string,
  ): Promise<T> {
    const byUser = () =>
      key === '' ? check() : this.queued(key, check, wrongText);
    const mode = this.connectionMode();
    if (!from || mode === 'off') return byUser();
    if (from.key === null) return this.unknownConnection(from, byUser);
    return this.byConnection(from.key, from, mode, byUser);
  }

  // Por conexión: la conexión en pausa ni siquiera gasta intentos del usuario.
  // Cuenta antes de revisar (así varios a la vez no se saltan el límite), y si
  // no fue un fallo lo descuenta. Entrar bien no la deja en cero: si no,
  // bastaría entrar con una cuenta propia entre intento e intento.
  private async byConnection<T>(
    key: string,
    from: Connection,
    mode: 'watch' | 'on',
    run: () => Promise<T>,
  ): Promise<T> {
    const { attempts, pausedSeconds } = await this.begin(key, true);
    if (pausedSeconds > 0) {
      // En pausa no se cuenta; solo mirando, sigue como si nada
      if (mode === 'on') throw new LoginPausedException(pausedSeconds);
      return run();
    }
    if (attempts > MAX_CONNECTION_FAILURES) {
      const seconds = await this.pauseConnection(key, from, mode);
      if (mode === 'on') throw new LoginPausedException(seconds);
      return run();
    }

    let result: T;
    try {
      result = await run();
    } catch (err) {
      if (!wrongPassword(err)) {
        await this.undo(key);
        throw err;
      }
      if (mode === 'watch')
        this.note(
          `Límite por conexión (solo mirando): intento fallido desde la conexión «${from.mark}» ` +
            `(lleva ${attempts} de ${MAX_CONNECTION_FAILURES}; llegó por: ${from.detail ?? from.route}).`,
        );
      if (attempts >= MAX_CONNECTION_FAILURES) {
        const seconds = await this.pauseConnection(key, from, mode);
        if (mode === 'on') throw new LoginPausedException(seconds, true);
      }
      throw err;
    }
    await this.undo(key);
    return result;
  }

  private async pauseConnection(
    key: string,
    from: Connection,
    mode: 'watch' | 'on',
  ): Promise<number> {
    const seconds = await this.pause(key);
    this.note(
      mode === 'on'
        ? `Límite por conexión: la conexión «${from.mark}» quedó en pausa ${LOGIN_PAUSE_MINUTES} minutos ` +
            `(${MAX_CONNECTION_FAILURES} intentos fallidos).`
        : `Límite por conexión (solo mirando): la conexión «${from.mark}» habría quedado en pausa ` +
            `${LOGIN_PAUSE_MINUTES} minutos (${MAX_CONNECTION_FAILURES} intentos fallidos). No se bloqueó.`,
    );
    return seconds;
  }

  // No se sabe desde qué conexión llega: el límite por conexión no actúa. Se
  // anota (cada tanto, no en cada intento) para notarlo en los registros.
  private async unknownConnection<T>(
    from: Connection,
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (
        wrongPassword(err) &&
        Date.now() - this.lastUnknownNote >= CLEANUP_EVERY_MS
      ) {
        this.lastUnknownNote = Date.now();
        this.note(
          `Límite por conexión: no se pudo saber desde qué conexión llegó un intento fallido ` +
            `(llegó por: ${from.detail ?? from.route}), así que con esos no actúa.`,
        );
      }
      throw err;
    }
  }

  private queued<T>(
    key: string,
    check: () => Promise<T>,
    wrongText: string,
  ): Promise<T> {
    const run = (this.queues.get(key) ?? Promise.resolve()).then(() =>
      this.attempt(key, check, wrongText),
    );
    const done = run.catch(() => undefined);
    this.queues.set(key, done);
    void done.then(() => {
      if (this.queues.get(key) === done) this.queues.delete(key);
    });
    return run;
  }

  private async attempt<T>(
    key: string,
    check: () => Promise<T>,
    wrongText: string,
  ): Promise<T> {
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
        throw new LoginPausedException(await this.pause(key), true);
      throw new UnauthorizedException({
        message: wrongText,
        attemptsLeft: MAX_LOGIN_ATTEMPTS - attempts,
        pauseMinutes: LOGIN_PAUSE_MINUTES,
      });
    }
    await this.clear([key]);
    return result;
  }
}

// Contraseña mala: un 401, o el 5.º fallo de un usuario (que ya responde 429)
function wrongPassword(err: unknown): boolean {
  return (
    err instanceof UnauthorizedException ||
    (err instanceof LoginPausedException && err.afterWrongPassword)
  );
}

@Injectable()
export class LoginAttempts extends LoginAttemptsBase implements OnModuleInit {
  private readonly logger = new Logger('Intentos de entrar');
  private lastCleanup = 0;

  constructor(private readonly main: DataSource) {
    super();
  }

  onModuleInit(): void {
    this.logger.log(`Límite por conexión: ${MODE_TEXT[connectionLimitMode()]}`);
  }

  protected note(text: string): void {
    this.logger.warn(text);
  }

  protected async begin(key: string, fixedWindow = false): Promise<Attempt> {
    this.cleanupNowAndThen();
    // En pausa: no cuenta ni cambia nada. Si la pausa ya pasó, o pasaron 15
    // minutos desde el último intento (fixedWindow: desde el primero), empieza
    // de cero.
    const rows: Array<{ attempts: number; pausedSeconds: number }> =
      await this.main.query(
        `INSERT INTO public.login_attempts AS a (key, attempts, "lastAttemptAt", "lockedUntil")
         VALUES ($1, 1, now(), NULL)
         ON CONFLICT (key) DO UPDATE SET
           attempts = CASE
             WHEN a."lockedUntil" > now() THEN a.attempts
             WHEN a."lockedUntil" IS NOT NULL OR a."lastAttemptAt" < now() - make_interval(secs => $2) THEN 1
             ELSE a.attempts + 1 END,
           "lastAttemptAt" = CASE
             WHEN a."lockedUntil" > now() THEN a."lastAttemptAt"
             WHEN $3 AND a."lockedUntil" IS NULL AND a."lastAttemptAt" >= now() - make_interval(secs => $2)
               THEN a."lastAttemptAt"
             ELSE now() END,
           "lockedUntil" = CASE WHEN a."lockedUntil" > now() THEN a."lockedUntil" ELSE NULL END
         RETURNING attempts,
           GREATEST(0, CEIL(EXTRACT(EPOCH FROM ("lockedUntil" - now()))))::int AS "pausedSeconds"`,
        [key, PAUSE_SECONDS, fixedWindow],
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

  protected async undo(key: string): Promise<void> {
    await this.main.query(
      `UPDATE public.login_attempts SET attempts = GREATEST(attempts - 1, 0)
        WHERE key = $1 AND ("lockedUntil" IS NULL OR "lockedUntil" <= now())`,
      [key],
    );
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

  // Cada tanto (no en cada intento), borra lo que ya no cuenta: sin pausa vigente y sin intentos en 20 minutos
  private cleanupNowAndThen(): void {
    if (Date.now() - this.lastCleanup < CLEANUP_EVERY_MS) return;
    this.lastCleanup = Date.now();
    this.removeStale().catch((err) =>
      this.logger.warn(`No se pudieron borrar los viejos: ${errorText(err)}`),
    );
  }

  // De a CLEANUP_PART filas por consulta, hasta que no queden (o 20 partes: lo demás, en la siguiente vuelta)
  async removeStale(): Promise<number> {
    let removed = 0;
    for (let part = 0; part < 20; part++) {
      const res: unknown = await this.main.query(
        `DELETE FROM public.login_attempts WHERE key IN (
           SELECT key FROM public.login_attempts
            WHERE "lastAttemptAt" < now() - make_interval(secs => $1)
              AND ("lockedUntil" IS NULL OR "lockedUntil" < now())
            LIMIT $2)`,
        [STALE_AFTER_SECONDS, CLEANUP_PART],
      );
      const count = Array.isArray(res) && typeof res[1] === 'number' ? res[1] : 0;
      removed += count;
      if (count < CLEANUP_PART) break;
    }
    return removed;
  }
}

// Igual que LoginAttempts pero en memoria: para las pruebas (que arman los
// servicios sin base de datos). La app siempre usa LoginAttempts.
export class InMemoryLoginAttempts extends LoginAttemptsBase {
  private readonly rows = new Map<
    string,
    { attempts: number; lastAttemptAt: number; lockedUntil: number | null }
  >();
  // Lo que habría ido a los registros
  readonly notes: string[] = [];

  constructor(
    private readonly now: () => number = Date.now,
    private readonly mode: ConnectionLimitMode = 'on',
  ) {
    super();
  }

  protected note(text: string): void {
    this.notes.push(text);
  }

  protected connectionMode(): ConnectionLimitMode {
    return this.mode;
  }

  protected begin(key: string, fixedWindow = false): Promise<Attempt> {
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
    const lastAttemptAt = fixedWindow && !fresh ? row.lastAttemptAt : now;
    this.rows.set(key, { attempts, lastAttemptAt, lockedUntil: null });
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

  protected undo(key: string): Promise<void> {
    const row = this.rows.get(key);
    if (row && !(row.lockedUntil && row.lockedUntil > this.now()))
      row.attempts = Math.max(row.attempts - 1, 0);
    return Promise.resolve();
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
