import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Campaign } from '../tenancy/campaign.entity.js';
import { schemaFor } from '../tenancy/entities.js';
import { InMemoryLoginAttempts, LoginAttempts, LoginAttemptsBase } from './login-attempts.service.js';
import type { Connection } from './client-connection.js';
import { cleanCode, groupedSecret, isRecoveryShape, matchStep, newRecoveryCodes, newSecret, otpauthUrl, RECOVERY_CODES } from './totp.js';
import { seal, unseal } from './secret-box.js';
import { describeDevice } from './session-device.js';
import type { DeviceInfo } from './login-sessions.service.js';
import { hashCodes, inPanel, TICKET_MINUTES, WRONG_CODE, WRONG_NEW_CODE } from './two-factor.service.js';

// Verificación en dos pasos del Admin de campaña (docs/contexto.md, punto 48). El Super Admin la
// prende o la apaga en cada campaña (campaign.adminTwoFactor); es la misma de él (app de
// autenticación y códigos de respaldo, ver two-factor.service.ts), guardada en el espacio de la
// campaña (admin-two-factor.entities.ts). Con la contraseña buena, el Admin recibe un pase corto
// (ticket, purpose 2fa-admin, con la campaña) para escribir el código o, si aún no la activó,
// activarla; AuthService le da después su sesión de siempre. «No pedirlo en este equipo por 30
// días»: el equipo guarda una ficha al azar y aquí solo su huella. El Super Admin se la quita a un
// Admin que perdió el celular (reset): la activa otra vez al entrar.

export const ADMIN_TICKET = '2fa-admin';
export const TRUST_DAYS = 30;
const MAX_TRUSTED = 20;
const DAY = 86_400_000;
const TICKET_EXPIRED = `Pasaron más de ${TICKET_MINUTES} minutos. Vuelve a escribir tu usuario y contraseña.`;
const ALREADY_ON = 'La verificación en dos pasos ya está activa. Vuelve a entrar con tu código.';
const NO_PENDING = 'Vuelve a escanear el código QR: el de antes ya no sirve.';
const NOT_ON = 'La verificación en dos pasos no está activa en tu cuenta.';
export const ADMIN_KEY_CHANGED =
  'No se pudo leer tu verificación en dos pasos (cambió una llave del servidor). Entra con un código de respaldo o pídele al Super Admin que te la quite.';

type Step = 'code' | 'setup';
interface Row {
  userId: number;
  totpSecret: string | null;
  totpPendingSecret: string | null;
  enabledAt: Date | null;
  totpLastStep: number | null;
  recoveryCodes: string[];
}
export interface AdminTicket {
  cid: number;
  userId: number;
  username: string;
}

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AdminTwoFactorService {
  private readonly attempts: LoginAttemptsBase;

  constructor(
    private readonly main: DataSource,
    private readonly jwt: JwtService,
    @Optional() attempts?: LoginAttempts,
  ) {
    this.attempts = attempts ?? new InMemoryLoginAttempts();
  }

  // ---- Al entrar ----

  // La pide esta cuenta en esta campaña: solo el Admin, con la campaña prendida
  required(campaign: Pick<Campaign, 'adminTwoFactor'>, role: string): boolean {
    return campaign.adminTwoFactor === true && role === 'admin';
  }

  // Después de la contraseña buena: null = entra ya (no la pide, o el equipo es de confianza)
  async afterPassword(campaign: Campaign, user: { id: number; username: string; role: string }, trusted?: unknown, now = new Date()) {
    if (!this.required(campaign, user.role)) return null;
    const row = await this.row(campaign.id, user.id);
    if (row?.enabledAt && (await this.trustedOk(campaign.id, user.id, trusted, now))) return null;
    const step: Step = row?.enabledAt ? 'code' : 'setup';
    const ticket = this.jwt.sign(
      { sub: user.id, username: user.username, purpose: ADMIN_TICKET, step, cid: campaign.id },
      { expiresIn: `${TICKET_MINUTES}m` },
    );
    return { twoFactor: step, ticket, who: 'admin' as const };
  }

  isAdminTicket(ticket: unknown): boolean {
    if (typeof ticket !== 'string') return false;
    const payload = this.jwt.decode(ticket) as { purpose?: string } | null;
    return payload?.purpose === ADMIN_TICKET;
  }

  // El código de la app (o uno de respaldo)
  async loginWithCode(ticket: unknown, code: unknown, from?: Connection) {
    const t = this.fromTicket(ticket, 'code');
    const row = await this.row(t.cid, t.userId);
    if (!row?.enabledAt) throw new UnauthorizedException(TICKET_EXPIRED);
    const { usedRecovery } = await this.check(t, row, code, from);
    return { ...t, usedRecovery, recoveryLeft: row.recoveryCodes.length };
  }

  async setupStart(ticket: unknown) {
    const t = this.fromTicket(ticket, 'setup');
    if ((await this.row(t.cid, t.userId))?.enabledAt) throw new BadRequestException(ALREADY_ON);
    return this.newPending(t);
  }

  // Con el primer código de la app queda activa; los códigos de respaldo se muestran esta única vez
  async setupConfirm(ticket: unknown, code: unknown, from?: Connection) {
    const t = this.fromTicket(ticket, 'setup');
    const row = await this.row(t.cid, t.userId);
    if (row?.enabledAt) throw new BadRequestException(ALREADY_ON);
    const step = await this.checkPending(t, row, code, from);
    const recoveryCodes = newRecoveryCodes();
    await this.usePending(t.cid, t.userId, step, recoveryCodes);
    return { ...t, recoveryCodes };
  }

  // «No pedirlo en este equipo por 30 días»: la ficha que guarda el equipo
  async trust(cid: number, userId: number, device?: DeviceInfo, now = new Date()): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const d = describeDevice(device?.userAgent, device?.app);
    const s = schemaFor(cid);
    await this.main.query(`DELETE FROM "${s}".trusted_devices WHERE "userId" = $1 AND "expiresAt" <= $2`, [userId, now]);
    await this.main.query(
      `INSERT INTO "${s}".trusted_devices (id, "userId", "tokenHash", device, os, browser, "createdAt", "expiresAt")
       VALUES ($8, $1, $2, $3, $4, $5, $6, $7)`,
      [userId, tokenHash(token), d.device, d.os, d.browser, now, new Date(now.getTime() + TRUST_DAYS * DAY), randomUUID()],
    );
    // Los más viejos salen si hay demasiados
    await this.main.query(
      `DELETE FROM "${s}".trusted_devices WHERE "userId" = $1 AND id NOT IN (
         SELECT id FROM "${s}".trusted_devices WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT ${MAX_TRUSTED})`,
      [userId],
    );
    return token;
  }

  // ---- Seguridad de tu cuenta (el Admin, ya adentro) ----

  async status(cid: number, userId: number, campaignOn: boolean, trusted?: unknown, now = new Date()) {
    const row = await this.row(cid, userId);
    const current = typeof trusted === 'string' && trusted ? tokenHash(trusted) : '';
    const devices: Array<{ id: string; device: string; os: string | null; browser: string | null; createdAt: Date; expiresAt: Date; current: boolean }> =
      row?.enabledAt
        ? await this.main.query(
            `SELECT id, device, os, browser, "createdAt", "expiresAt", "tokenHash" = $3 AS current
               FROM "${schemaFor(cid)}".trusted_devices WHERE "userId" = $1 AND "expiresAt" > $2
              ORDER BY ("tokenHash" = $3) DESC, "createdAt" DESC`,
            [userId, now, current],
          )
        : [];
    return {
      campaignOn,
      enabledAt: row?.enabledAt ?? null,
      recoveryLeft: row?.recoveryCodes?.length ?? 0,
      recoveryTotal: RECOVERY_CODES,
      trustDays: TRUST_DAYS,
      devices,
    };
  }

  // Está activa en su cuenta y la campaña la pide (para «Cerrar» sesiones con el código)
  async isActive(campaign: Pick<Campaign, 'id' | 'adminTwoFactor'>, userId: number, role: string): Promise<boolean> {
    if (!this.required(campaign, role)) return false;
    return !!(await this.row(campaign.id, userId))?.enabledAt;
  }

  async verifyInPanel(t: AdminTicket, code: unknown, from?: Connection) {
    const row = await this.activeRow(t);
    await inPanel(() => this.check(t, row, code, from));
  }

  async changePhoneStart(t: AdminTicket, code: unknown, from?: Connection) {
    const row = await this.activeRow(t);
    await inPanel(() => this.check(t, row, code, from));
    return this.newPending(t);
  }

  async changePhoneConfirm(t: AdminTicket, code: unknown, from?: Connection) {
    const row = await this.activeRow(t);
    const step = await inPanel(() => this.checkPending(t, row, code, from));
    await this.usePending(t.cid, t.userId, step, null);
    return { ok: true };
  }

  async newCodes(t: AdminTicket, code: unknown, from?: Connection) {
    const row = await this.activeRow(t);
    await inPanel(() => this.check(t, row, code, from));
    const recoveryCodes = newRecoveryCodes();
    await this.main.query(`UPDATE "${schemaFor(t.cid)}".admin_two_factor SET "recoveryCodes" = $2::jsonb, "updatedAt" = now() WHERE "userId" = $1`, [
      t.userId,
      JSON.stringify(await hashCodes(recoveryCodes)),
    ]);
    return { recoveryCodes };
  }

  async forgetDevice(cid: number, userId: number, id: unknown) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new BadRequestException('Ese equipo no está en la lista');
    const out: unknown[] = await this.main.query(`DELETE FROM "${schemaFor(cid)}".trusted_devices WHERE id = $1 AND "userId" = $2 RETURNING id`, [id, userId]);
    const rows = Array.isArray(out[0]) ? (out[0] as unknown[]) : out;
    return { forgotten: rows.length };
  }

  // ---- Super Admin ----

  // Se la quita a un Admin que perdió el celular: la activa otra vez al entrar. Sus sesiones se
  // cierran (sube sessionVersion) y los equipos de confianza dejan de servir.
  async reset(cid: number, userId: number): Promise<{ username: string; name: string | null }> {
    const s = schemaFor(cid);
    const out: unknown[] = await this.main.query(
      `UPDATE "${s}".users SET "sessionVersion" = COALESCE("sessionVersion", 0) + 1 WHERE id = $1 AND role = 'admin' RETURNING username, "personCedula"`,
      [userId],
    );
    const rows = (Array.isArray(out[0]) ? out[0] : out) as Array<{ username: string; personCedula: string }>;
    if (!rows[0]) throw new NotFoundException('Ese Admin no está en la campaña');
    await this.main.query(`DELETE FROM "${s}".admin_two_factor WHERE "userId" = $1`, [userId]);
    await this.main.query(`DELETE FROM "${s}".trusted_devices WHERE "userId" = $1`, [userId]);
    const [p]: Array<{ name: string | null }> = await this.main.query(
      `SELECT NULLIF(TRIM(COALESCE("firstName", '') || ' ' || COALESCE("lastName", '')), '') AS name FROM "${s}".persons WHERE cedula = $1`,
      [rows[0].personCedula],
    );
    return { username: rows[0].username, name: p?.name ?? null };
  }

  // ---- Por dentro ----

  private fromTicket(ticket: unknown, step: Step): AdminTicket {
    let payload: { purpose?: string; step?: string; sub?: number; username?: string; cid?: number };
    try {
      payload = this.jwt.verify(typeof ticket === 'string' ? ticket : '');
    } catch {
      throw new UnauthorizedException(TICKET_EXPIRED);
    }
    if (payload.purpose !== ADMIN_TICKET || payload.step !== step || !payload.sub || !payload.cid || !payload.username)
      throw new UnauthorizedException(TICKET_EXPIRED);
    return { cid: Number(payload.cid), userId: Number(payload.sub), username: payload.username };
  }

  private async row(cid: number, userId: number): Promise<Row | null> {
    const rows: Row[] = await this.main.query(
      `SELECT "userId", "totpSecret", "totpPendingSecret", "enabledAt", "totpLastStep", "recoveryCodes" FROM "${schemaFor(cid)}".admin_two_factor WHERE "userId" = $1`,
      [userId],
    );
    const r = rows[0];
    return r ? { ...r, recoveryCodes: Array.isArray(r.recoveryCodes) ? r.recoveryCodes : [] } : null;
  }

  private async activeRow(t: AdminTicket): Promise<Row> {
    const row = await this.row(t.cid, t.userId);
    if (!row?.enabledAt) throw new BadRequestException(NOT_ON);
    return row;
  }

  private async trustedOk(cid: number, userId: number, trusted: unknown, now: Date): Promise<boolean> {
    if (typeof trusted !== 'string' || trusted.length < 20 || trusted.length > 100) return false;
    const out: unknown[] = await this.main.query(
      `UPDATE "${schemaFor(cid)}".trusted_devices SET "lastUsedAt" = $3 WHERE "userId" = $1 AND "tokenHash" = $2 AND "expiresAt" > $3 RETURNING id`,
      [userId, tokenHash(trusted), now],
    );
    const rows = Array.isArray(out[0]) ? (out[0] as unknown[]) : out;
    return rows.length > 0;
  }

  // El código de la app o uno de respaldo. Cuenta como intento, aparte de la contraseña.
  private check(t: AdminTicket, row: Row, input: unknown, from?: Connection): Promise<{ usedRecovery: boolean }> {
    return this.attempts.guard(
      `2fa:${t.username}`,
      async () => {
        const code = cleanCode(input);
        if (/^\d{6}$/.test(code)) {
          const secret = unseal(row.totpSecret);
          if (!secret) throw new ForbiddenException(ADMIN_KEY_CHANGED);
          const step = matchStep(secret, code, Date.now(), row.totpLastStep);
          if (step !== null && (await this.useStep(t.cid, row, step))) return { usedRecovery: false };
        } else if (isRecoveryShape(code) && (await this.useRecovery(t.cid, row, code))) {
          return { usedRecovery: true };
        }
        throw new UnauthorizedException(WRONG_CODE);
      },
      from,
      WRONG_CODE,
    );
  }

  private checkPending(t: AdminTicket, row: Row | null, input: unknown, from?: Connection): Promise<number> {
    return this.attempts.guard(
      `2fa:${t.username}`,
      async () => {
        const secret = unseal(row?.totpPendingSecret);
        if (!secret) throw new BadRequestException(NO_PENDING);
        const step = matchStep(secret, cleanCode(input));
        if (step === null) throw new UnauthorizedException(WRONG_NEW_CODE);
        return step;
      },
      from,
      WRONG_NEW_CODE,
    );
  }

  // Un código vale una sola vez, también si llegan dos a la vez
  private async useStep(cid: number, row: Row, step: number): Promise<boolean> {
    const out: unknown[] = await this.main.query(
      `UPDATE "${schemaFor(cid)}".admin_two_factor SET "totpLastStep" = $2 WHERE "userId" = $1 AND ("totpLastStep" IS NULL OR "totpLastStep" < $2) RETURNING "userId"`,
      [row.userId, step],
    );
    const rows = Array.isArray(out[0]) ? (out[0] as unknown[]) : out;
    if (rows.length === 0) return false;
    row.totpLastStep = step;
    return true;
  }

  private async useRecovery(cid: number, row: Row, code: string): Promise<boolean> {
    for (const hash of row.recoveryCodes) {
      if (!(await bcrypt.compare(code, hash))) continue;
      const rest = row.recoveryCodes.filter((h) => h !== hash);
      const out: unknown[] = await this.main.query(
        `UPDATE "${schemaFor(cid)}".admin_two_factor SET "recoveryCodes" = $2::jsonb WHERE "userId" = $1 AND "recoveryCodes" @> $3::jsonb RETURNING "userId"`,
        [row.userId, JSON.stringify(rest), JSON.stringify([hash])],
      );
      const rows = Array.isArray(out[0]) ? (out[0] as unknown[]) : out;
      if (rows.length === 0) return false;
      row.recoveryCodes = rest;
      return true;
    }
    return false;
  }

  private async newPending(t: AdminTicket) {
    const secret = newSecret();
    await this.main.query(
      `INSERT INTO "${schemaFor(t.cid)}".admin_two_factor ("userId", "totpPendingSecret", "recoveryCodes", "updatedAt")
       VALUES ($1, $2, '[]'::jsonb, now())
       ON CONFLICT ("userId") DO UPDATE SET "totpPendingSecret" = EXCLUDED."totpPendingSecret", "updatedAt" = now()`,
      [t.userId, seal(secret)],
    );
    return { secret: groupedSecret(secret), otpauthUrl: otpauthUrl(secret, t.username), account: t.username };
  }

  // La clave nueva queda como la de su celular. recoveryCodes: al activarla, los primeros; al
  // cambiar de celular, los mismos (null).
  private async usePending(cid: number, userId: number, step: number, recoveryCodes: string[] | null) {
    const hashed = recoveryCodes ? JSON.stringify(await hashCodes(recoveryCodes)) : null;
    await this.main.query(
      `UPDATE "${schemaFor(cid)}".admin_two_factor
          SET "totpSecret" = "totpPendingSecret", "totpPendingSecret" = NULL, "enabledAt" = COALESCE("enabledAt", now()),
              "totpLastStep" = $2, "recoveryCodes" = COALESCE($3::jsonb, "recoveryCodes"), "updatedAt" = now()
        WHERE "userId" = $1`,
      [userId, step, hashed],
    );
  }
}

// Los Admins de cada campaña, con cuándo activaron la verificación (para Super Admin › Campañas)
export async function campaignAdmins(
  main: DataSource,
  campaigns: Array<{ id: number }>,
): Promise<Map<number, Array<{ id: number; username: string; name: string | null; twoFactorAt: Date | null }>>> {
  const out = new Map<number, Array<{ id: number; username: string; name: string | null; twoFactorAt: Date | null }>>();
  if (campaigns.length === 0) return out;
  const rows: Array<{ cid: number; id: number; username: string; name: string | null; twoFactorAt: Date | null }> = await main.query(
    campaigns
      .map((c) => {
        const s = `"${schemaFor(c.id)}"`;
        return `(SELECT ${c.id} AS cid, u.id, u.username,
                        NULLIF(TRIM(COALESCE(p."firstName", '') || ' ' || COALESCE(p."lastName", '')), '') AS name,
                        t."enabledAt" AS "twoFactorAt"
                   FROM ${s}.users u LEFT JOIN ${s}.persons p ON p.cedula = u."personCedula"
                   LEFT JOIN ${s}.admin_two_factor t ON t."userId" = u.id
                  WHERE u.role = 'admin' ORDER BY u.id LIMIT 20)`;
      })
      .join(' UNION ALL '),
  );
  for (const r of rows) {
    const list = out.get(Number(r.cid)) ?? [];
    list.push({ id: Number(r.id), username: r.username, name: r.name, twoFactorAt: r.twoFactorAt });
    out.set(Number(r.cid), list);
  }
  return out;
}
