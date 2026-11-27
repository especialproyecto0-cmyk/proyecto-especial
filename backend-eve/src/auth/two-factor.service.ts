import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { PlatformAdmin } from '../tenancy/platform-admin.entity.js';
import {
  InMemoryLoginAttempts,
  LoginAttempts,
  LoginAttemptsBase,
} from './login-attempts.service.js';
import type { Connection } from './client-connection.js';
import {
  cleanCode,
  groupedSecret,
  isRecoveryShape,
  matchStep,
  newRecoveryCodes,
  newSecret,
  otpauthUrl,
  RECOVERY_CODES,
} from './totp.js';
import { seal, unseal } from './secret-box.js';
import { DeviceInfo, LoginSessions } from './login-sessions.service.js';

// Verificación en dos pasos del Super Admin (obligatoria). Con la contraseña
// buena todavía no entra: recibe un pase corto (ticket, 10 minutos) que solo
// sirve para escribir el código de la app de autenticación (o uno de
// respaldo) o, si aún no la activó, para activarla. Solo entonces recibe el
// pase de 8 horas, marcado como verificado (mfa) y con su sessionVersion (sv):
// al activarla, cambiar de celular, generar códigos nuevos o «Cerrar las
// otras», sube sessionVersion y los pases de antes dejan de servir (ver
// jwt.strategy.ts). Cada entrada queda en la lista «Dónde tienes tu sesión
// abierta» (ver LoginSessions); cerrar una o las otras pide el código. Los códigos cuentan como intentos aparte de la contraseña
// (5 malos seguidos: pausa de 15 minutos, ver LoginAttempts).
// Si nadie puede entrar (perdió el celular y los códigos), se apaga desde
// Railway con SUPERADMIN_2FA_RESET (ver tenancy.bootstrap.ts).

export const WRONG_CODE = 'Ese código no es correcto';
export const WRONG_NEW_CODE =
  'Ese código no es correcto. Revisa que sea el de EVE y que el celular tenga la hora automática.';
export const TICKET_MINUTES = 10;
const TICKET_EXPIRED = `Pasaron más de ${TICKET_MINUTES} minutos. Vuelve a escribir tu usuario y contraseña.`;
const ALREADY_ON =
  'La verificación en dos pasos ya está activa. Vuelve a entrar con tu código.';
const NO_PENDING = 'Vuelve a escanear el código QR: el de antes ya no sirve.';
export const KEY_CHANGED =
  'No se pudo leer tu verificación en dos pasos porque cambió la llave SUPERADMIN_2FA_KEY del servidor. ' +
  'Entra con un código de respaldo y cambia de celular, o apágala desde Railway con SUPERADMIN_2FA_RESET.';
const REVOKED = 'Tu acceso fue revocado';

type Step = 'code' | 'setup';
interface TicketPayload {
  purpose?: string;
  step?: string;
  sub?: number;
  username?: string;
}
// Lo que responde la contraseña buena del Super Admin
export interface AfterPassword {
  twoFactor: Step;
  ticket: string;
}

@Injectable()
export class TwoFactorService {
  private readonly attempts: LoginAttemptsBase;

  constructor(
    private readonly main: DataSource,
    private readonly jwt: JwtService,
    @Optional() attempts?: LoginAttempts,
    @Optional() private readonly sessions?: LoginSessions,
  ) {
    this.attempts = attempts ?? new InMemoryLoginAttempts();
  }

  private repo() {
    return this.main.getRepository(PlatformAdmin);
  }

  // ---- Al entrar ----

  afterPassword(admin: PlatformAdmin): AfterPassword {
    const step: Step = admin.twoFactorEnabledAt ? 'code' : 'setup';
    const ticket = this.jwt.sign(
      { sub: admin.id, username: admin.username, purpose: '2fa', step },
      { expiresIn: `${TICKET_MINUTES}m` },
    );
    return { twoFactor: step, ticket };
  }

  // Con el código: el pase de 8 horas. Con uno de respaldo, cuántos le quedan.
  async loginWithCode(ticket: unknown, code: unknown, from?: Connection, device?: DeviceInfo) {
    const admin = await this.fromTicket(ticket, 'code');
    const { usedRecovery } = await this.check(admin, code, from);
    return {
      ...(await this.openSession(admin, device)),
      ...(usedRecovery ? { recoveryLeft: admin.recoveryCodes.length } : {}),
    };
  }

  // Activarla: la clave nueva (para el QR o para escribirla a mano)
  async setupStart(ticket: unknown) {
    const admin = await this.fromTicket(ticket, 'setup');
    if (admin.twoFactorEnabledAt) throw new BadRequestException(ALREADY_ON);
    return this.newPending(admin);
  }

  // Con el primer código de la app queda activa; los códigos de respaldo se
  // muestran esta única vez
  async setupConfirm(ticket: unknown, code: unknown, from?: Connection, device?: DeviceInfo) {
    const admin = await this.fromTicket(ticket, 'setup');
    if (admin.twoFactorEnabledAt) throw new BadRequestException(ALREADY_ON);
    const step = await this.checkPending(admin, code, from);
    const recoveryCodes = newRecoveryCodes();
    await this.usePending(admin, step, recoveryCodes);
    return { ...(await this.openSession(admin, device)), recoveryCodes };
  }

  // ---- Super Admin › Seguridad (ya adentro) ----

  // Su código para algo delicado desde el panel (apagar o quitar la verificación de un Admin)
  async verifyCode(username: string, code: unknown, from?: Connection) {
    const admin = await this.byUsername(username);
    await inPanel(() => this.check(admin, code, from));
  }

  async status(username: string) {
    const admin = await this.byUsername(username);
    return {
      enabledAt: admin.twoFactorEnabledAt,
      recoveryLeft: admin.recoveryCodes.length,
      recoveryTotal: RECOVERY_CODES,
    };
  }

  async changePhoneStart(username: string, code: unknown, from?: Connection) {
    const admin = await this.byUsername(username);
    await inPanel(() => this.check(admin, code, from));
    return this.newPending(admin);
  }

  // sid: la sesión de este equipo, que sigue abierta (las otras se cierran)
  async changePhoneConfirm(username: string, code: unknown, from?: Connection, sid?: string | null) {
    const admin = await this.byUsername(username);
    const step = await inPanel(() => this.checkPending(admin, code, from));
    await this.usePending(admin, step, null);
    return this.keepThisDevice(admin, sid);
  }

  async newCodes(username: string, code: unknown, from?: Connection, sid?: string | null) {
    const admin = await this.byUsername(username);
    await inPanel(() => this.check(admin, code, from));
    const recoveryCodes = newRecoveryCodes();
    admin.recoveryCodes = await hashCodes(recoveryCodes);
    admin.sessionVersion = (admin.sessionVersion ?? 0) + 1;
    await this.repo().save(admin);
    return { ...(await this.keepThisDevice(admin, sid)), recoveryCodes };
  }

  // «Dónde tienes tu sesión abierta» (ver LoginSessions)
  async sessionsOf(username: string, sv: number, sid: string | null) {
    if (!this.sessions) return { total: 0, sessions: [] };
    return this.sessions.list({ username, campaignId: null }, sv, sid);
  }

  // «Cerrar las otras»: también los pases de antes de la lista (sube sv)
  async closeOtherSessions(username: string, code: unknown, from?: Connection, sid?: string | null) {
    const admin = await this.byUsername(username);
    await inPanel(() => this.check(admin, code, from));
    admin.sessionVersion = (admin.sessionVersion ?? 0) + 1;
    await this.repo().save(admin);
    return this.keepThisDevice(admin, sid);
  }

  // «Cerrar» una, desde este equipo
  async closeSession(username: string, code: unknown, id: unknown, from?: Connection, sid?: string | null) {
    const admin = await this.byUsername(username);
    await inPanel(() => this.check(admin, code, from));
    if (!this.sessions) return { closed: 0 };
    return this.sessions.close({ username: admin.username, campaignId: null }, id, sid ?? null);
  }

  // ---- Por dentro ----

  // Entró: su sesión queda en la lista, con este equipo
  private async openSession(admin: PlatformAdmin, device?: DeviceInfo) {
    const sid = this.sessions
      ? await this.sessions.open({ username: admin.username, campaignId: null, role: 'superadmin', sv: admin.sessionVersion ?? 0 }, device)
      : undefined;
    return this.session(admin, sid);
  }

  // Ya subió sessionVersion: este equipo recibe un pase nuevo con la misma
  // sesión; las otras de la lista quedan cerradas
  private async keepThisDevice(admin: PlatformAdmin, sid?: string | null) {
    if (this.sessions) {
      await this.sessions.closeOthers({ username: admin.username, campaignId: null }, sid ?? null);
      await this.sessions.renew(sid, admin.sessionVersion ?? 0);
    }
    return this.session(admin, sid ?? undefined);
  }

  // El pase de 8 horas, ya verificado
  private session(admin: PlatformAdmin, sid?: string) {
    const payload = {
      sub: admin.id,
      username: admin.username,
      role: 'superadmin',
      sv: admin.sessionVersion ?? 0,
      mfa: true,
      ...(sid ? { sid } : {}),
    };
    return {
      access_token: this.jwt.sign(payload),
      user: {
        username: admin.username,
        role: 'superadmin',
        firstName: admin.name,
        lastName: '',
      },
    };
  }

  private async fromTicket(
    ticket: unknown,
    step: Step,
  ): Promise<PlatformAdmin> {
    let payload: TicketPayload;
    try {
      payload = this.jwt.verify<TicketPayload>(
        typeof ticket === 'string' ? ticket : '',
      );
    } catch {
      throw new UnauthorizedException(TICKET_EXPIRED);
    }
    if (payload.purpose !== '2fa' || payload.step !== step || !payload.sub)
      throw new UnauthorizedException(TICKET_EXPIRED);
    const admin = await this.repo().findOneBy({
      id: payload.sub,
      username: payload.username,
    });
    if (!admin) throw new UnauthorizedException(TICKET_EXPIRED);
    return admin;
  }

  private async byUsername(username: string): Promise<PlatformAdmin> {
    const admin = await this.repo().findOneBy({ username });
    if (!admin) throw new UnauthorizedException(REVOKED);
    return admin;
  }

  // El código de la app o uno de respaldo. Cuenta como intento, aparte de la
  // contraseña: entrar con la contraseña no borra los códigos malos.
  private check(
    admin: PlatformAdmin,
    input: unknown,
    from?: Connection,
  ): Promise<{ usedRecovery: boolean }> {
    return this.attempts.guardCode(
      `2fa:${admin.username}`,
      async () => {
        const code = cleanCode(input);
        if (/^\d{6}$/.test(code)) {
          const secret = unseal(admin.totpSecret);
          if (!secret) throw new ForbiddenException(KEY_CHANGED);
          const step = matchStep(secret, code, Date.now(), admin.totpLastStep);
          if (step !== null && (await this.useStep(admin, step)))
            return { usedRecovery: false };
        } else if (
          isRecoveryShape(code) &&
          (await this.useRecovery(admin, code))
        ) {
          return { usedRecovery: true };
        }
        throw new UnauthorizedException(WRONG_CODE);
      },
      from,
      WRONG_CODE,
    );
  }

  // El código de la clave nueva (la del QR que se acaba de escanear)
  private checkPending(
    admin: PlatformAdmin,
    input: unknown,
    from?: Connection,
  ): Promise<number> {
    return this.attempts.guardCode(
      `2fa:${admin.username}`,
      async () => {
        const secret = unseal(admin.totpPendingSecret);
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
  private async useStep(admin: PlatformAdmin, step: number): Promise<boolean> {
    const result = await this.repo()
      .createQueryBuilder()
      .update()
      .set({ totpLastStep: step })
      .where('id = :id', { id: admin.id })
      .andWhere('("totpLastStep" IS NULL OR "totpLastStep" < :step)', { step })
      .execute();
    if (!result.affected) return false;
    admin.totpLastStep = step;
    return true;
  }

  private async useRecovery(
    admin: PlatformAdmin,
    code: string,
  ): Promise<boolean> {
    for (const hash of admin.recoveryCodes ?? []) {
      if (!(await bcrypt.compare(code, hash))) continue;
      const rest = admin.recoveryCodes.filter((h) => h !== hash);
      const result = await this.repo()
        .createQueryBuilder()
        .update()
        .set({ recoveryCodes: rest })
        .where('id = :id', { id: admin.id })
        .andWhere('"recoveryCodes" @> :used::jsonb', {
          used: JSON.stringify([hash]),
        })
        .execute();
      if (!result.affected) return false;
      admin.recoveryCodes = rest;
      return true;
    }
    return false;
  }

  private async newPending(admin: PlatformAdmin) {
    const secret = newSecret();
    await this.repo().update(admin.id, { totpPendingSecret: seal(secret) });
    return {
      secret: groupedSecret(secret),
      otpauthUrl: otpauthUrl(secret, admin.username),
      account: admin.username,
    };
  }

  // La clave nueva queda como la de su celular; se cierran las otras sesiones.
  // recoveryCodes: al activarla, los primeros; al cambiar de celular, los mismos.
  private async usePending(
    admin: PlatformAdmin,
    step: number,
    recoveryCodes: string[] | null,
  ) {
    admin.totpSecret = admin.totpPendingSecret;
    admin.totpPendingSecret = null;
    admin.twoFactorEnabledAt = new Date();
    admin.totpLastStep = step;
    if (recoveryCodes) admin.recoveryCodes = await hashCodes(recoveryCodes);
    admin.sessionVersion = (admin.sessionVersion ?? 0) + 1;
    await this.repo().save(admin);
  }
}

export const hashCodes = (codes: string[]) =>
  Promise.all(codes.map((c) => bcrypt.hash(cleanCode(c), 10)));

// Ya adentro, un código malo no es «tu sesión terminó» (un 401 saca de la
// app, ver api/axios.js): es un 400 con el mismo texto y los intentos que quedan
export async function inPanel<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof UnauthorizedException)
      throw new BadRequestException(err.getResponse());
    throw err;
  }
}
