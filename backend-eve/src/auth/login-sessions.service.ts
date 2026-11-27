import { BadRequestException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { LoginSession } from './login-session.entity.js';
import { describeDevice } from './session-device.js';

// «Dónde tienes tu sesión abierta»: el admin, el supervisor, el visor y el
// Super Admin (las cuentas que ven todo) ven en qué equipos entraron y pueden
// cerrar los otros. Cada vez que entran queda una fila (LoginSession) y su
// pase lleva el id (sid); en cada petición se mira que siga abierta (ver
// jwt.strategy.ts). Los roles de campo no la tienen.

// Cuánto dura un pase (ver auth.module.ts)
export const SESSION_HOURS = 8;
export const TRACKED_ROLES = ['admin', 'supervisor', 'viewer', 'superadmin'];
export const tracksSessions = (role: unknown) => TRACKED_ROLES.includes(role as string);

// «La usaste hace…»: se anota como mucho una vez por minuto
const TOUCH_EVERY_MS = 60_000;
// Las cerradas o vencidas se borran a los 30 días (al volver a entrar)
const KEEP_DAYS = 30;
// En la lista, las más recientes (cerrar «las otras» las cierra todas)
const LIST_LIMIT = 50;

export const SESSION_ENDED = 'Tu sesión terminó. Vuelve a iniciar sesión.';
export const CLOSE_HERE = 'Este es el equipo donde estás. Para salir de aquí usa «Cerrar sesión».';
export const NOT_IN_SUPPORT = 'Dando soporte no se ven ni se cierran las sesiones del admin.';
const ALREADY_GONE = 'Esa sesión ya no está abierta.';

// Lo que ve en la entrada el equipo que se cerró desde otro
export function sessionClosedMessage(role: string): string {
  const next =
    role === 'admin'
      ? 'cambia tu contraseña cuanto antes (en Credenciales).'
      : role === 'superadmin'
        ? 'cambia tu contraseña en Railway cuanto antes.'
        : 'pídele al admin una contraseña nueva cuanto antes.';
  return `Tu sesión en este equipo se cerró desde otro equipo. Si no fuiste tú, ${next}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isSessionId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

const addHours = (date: Date, hours: number) => new Date(date.getTime() + hours * 3_600_000);

// De quién es: el usuario y su campaña (null: el Super Admin)
export interface SessionOwner {
  username: string;
  campaignId: number | null;
}

export interface DeviceInfo {
  userAgent?: unknown;
  app?: unknown;
}

export interface OpenSessionRow {
  id: string;
  device: string;
  os: string | null;
  browser: string | null;
  app: boolean;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  current: boolean;
}

// Lo que sale de una petición: el equipo y si es la app instalada
export const deviceFrom = (req: { headers?: Record<string, unknown> }, body?: { app?: unknown }): DeviceInfo => ({
  userAgent: req?.headers?.['user-agent'],
  app: body?.app,
});

@Injectable()
export class LoginSessions {
  private readonly logger = new Logger('Sesiones');

  constructor(private readonly main: DataSource) {}

  private repo() {
    return this.main.getRepository(LoginSession);
  }

  // Al entrar: la fila nueva; devuelve el sid que va en el pase
  async open(owner: SessionOwner & { role: string; sv: number }, device: DeviceInfo = {}, now = new Date()): Promise<string> {
    const id = randomUUID();
    await this.repo().insert({
      id,
      campaignId: owner.campaignId,
      username: owner.username,
      role: owner.role,
      sv: owner.sv,
      ...describeDevice(device.userAgent, device.app),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: addHours(now, SESSION_HOURS),
      closedAt: null,
      closedHow: null,
    });
    await this.main.query(`DELETE FROM public.login_sessions WHERE username = $1 AND "expiresAt" < $2`, [
      owner.username,
      new Date(now.getTime() - KEEP_DAYS * 86_400_000),
    ]);
    return id;
  }

  // En cada petición con sid: que siga abierta, que sea de esa misma cuenta y campaña (un pase no sirve con la sesión
  // de otro; hallazgo n.º 33) y que no haya vencido (el de soporte la del Super Admin; hallazgo n.º 32). De paso,
  // anota que se usó.
  async assertOpen(id: unknown, role: string, owner: SessionOwner, now = new Date()): Promise<void> {
    if (!isSessionId(id)) throw new UnauthorizedException(SESSION_ENDED);
    const [row] = await this.main.query(
      `SELECT username, "campaignId", "closedAt", "closedHow", "lastSeenAt", "expiresAt" FROM public.login_sessions WHERE id = $1`,
      [id],
    );
    if (!row || !sameOwner(row, owner)) throw new UnauthorizedException(SESSION_ENDED);
    if (row.closedAt) throw new UnauthorizedException(row.closedHow === 'other' ? sessionClosedMessage(role) : SESSION_ENDED);
    if (new Date(row.expiresAt).getTime() <= now.getTime()) throw new UnauthorizedException(SESSION_ENDED);
    if (now.getTime() - new Date(row.lastSeenAt).getTime() >= TOUCH_EVERY_MS) {
      this.main
        .query(`UPDATE public.login_sessions SET "lastSeenAt" = $2 WHERE id = $1`, [id, now])
        .catch((err: unknown) => this.logger.warn(`No se pudo anotar el uso de una sesión: ${String(err)}`));
    }
  }

  // Las abiertas de esta cuenta, la de este equipo primero. sv: la de ahora
  // (las de antes de una contraseña nueva ya no sirven y no salen).
  async list(owner: SessionOwner, sv: number, currentId: string | null, now = new Date()) {
    const where = `username = $1 AND "campaignId" IS NOT DISTINCT FROM $2 AND "closedAt" IS NULL AND "expiresAt" > $3 AND sv = $4`;
    const params = [owner.username, owner.campaignId, now, sv];
    const [{ total }] = await this.main.query(`SELECT count(*)::int AS total FROM public.login_sessions WHERE ${where}`, params);
    const rows: Omit<OpenSessionRow, 'current'>[] = await this.main.query(
      `SELECT id, device, os, browser, app, "createdAt", "lastSeenAt", "expiresAt" FROM public.login_sessions
       WHERE ${where} ORDER BY (id::text = $5) DESC, "lastSeenAt" DESC LIMIT ${LIST_LIMIT}`,
      [...params, currentId ?? ''],
    );
    return { total: Number(total), sessions: rows.map((r): OpenSessionRow => ({ ...r, current: r.id === currentId })) };
  }

  // Cerrar una desde otro equipo (nunca la de este: para eso, «Cerrar sesión»)
  async close(owner: SessionOwner, id: unknown, currentId: string | null, now = new Date()) {
    if (!isSessionId(id)) throw new NotFoundException(ALREADY_GONE);
    if (id === currentId) throw new BadRequestException(CLOSE_HERE);
    const res = await this.main.query(
      `UPDATE public.login_sessions SET "closedAt" = $4, "closedHow" = 'other'
       WHERE id = $1 AND username = $2 AND "campaignId" IS NOT DISTINCT FROM $3 AND "closedAt" IS NULL AND "expiresAt" > $4`,
      [id, owner.username, owner.campaignId, now],
    );
    return { closed: affected(res) };
  }

  // «Cerrar las otras»: todas menos la de este equipo. También las que ya se vencieron sin «Cerrar sesión» (no salen en
  // la lista ni cuentan), así esos equipos dejan de recibir los avisos al celular (hallazgo n.º 46)
  async closeOthers(owner: SessionOwner, currentId: string | null, now = new Date()) {
    const res = await this.main.query(
      `UPDATE public.login_sessions SET "closedAt" = $4, "closedHow" = 'other'
       WHERE username = $1 AND "campaignId" IS NOT DISTINCT FROM $2 AND "closedAt" IS NULL AND "expiresAt" > $4 AND id::text <> $3`,
      [owner.username, owner.campaignId, currentId ?? '', now],
    );
    await this.main.query(
      `UPDATE public.login_sessions SET "closedAt" = $4, "closedHow" = 'other'
       WHERE username = $1 AND "campaignId" IS NOT DISTINCT FROM $2 AND "closedAt" IS NULL AND "expiresAt" <= $4 AND id::text <> $3`,
      [owner.username, owner.campaignId, currentId ?? '', now],
    );
    return { closed: affected(res) };
  }

  // «Cerrar sesión» en este equipo
  async logout(id: unknown, now = new Date()) {
    if (!isSessionId(id)) return { closed: 0 };
    const res = await this.main.query(
      `UPDATE public.login_sessions SET "closedAt" = $2, "closedHow" = 'logout' WHERE id = $1 AND "closedAt" IS NULL`,
      [id, now],
    );
    return { closed: affected(res) };
  }

  // Pase nuevo para el mismo equipo (el Super Admin al cambiar de celular,
  // generar códigos o cerrar las otras): la misma fila, con la sv de ahora
  async renew(id: unknown, sv: number, now = new Date()) {
    if (!isSessionId(id)) return;
    await this.main.query(
      `UPDATE public.login_sessions SET sv = $2, "lastSeenAt" = $3, "expiresAt" = $4 WHERE id = $1 AND "closedAt" IS NULL`,
      [id, sv, now, addHours(now, SESSION_HOURS)],
    );
  }
}

// La sesión es de esa cuenta: el mismo usuario y la misma campaña (null: el Super Admin)
export function sameOwner(row: { username: unknown; campaignId: unknown }, owner: SessionOwner): boolean {
  const campaign = (value: unknown) => (value === null || value === undefined ? null : Number(value));
  return row.username === owner.username && campaign(row.campaignId) === campaign(owner.campaignId);
}

// UPDATE con query(): [filas, cuántas cambió]
function affected(res: unknown): number {
  return Array.isArray(res) && typeof res[1] === 'number' ? res[1] : 0;
}
