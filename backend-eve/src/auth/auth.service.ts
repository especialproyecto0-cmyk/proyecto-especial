import { Injectable, ForbiddenException, HttpException, Optional, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service.js';
import { UserRole } from '../users/user.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import type { Campaign } from '../tenancy/campaign.entity.js';
import { userLook, type PlatformLook } from '../tenancy/look.js';
import { EXPIRED_MESSAGE, LEADER_VIEW_OFF, SUSPENDED_MESSAGE, accessExpired } from './jwt.strategy.js';
import { InMemoryLoginAttempts, LoginAttempts, LoginAttemptsBase } from './login-attempts.service.js';
import type { Connection } from './client-connection.js';
import { TwoFactorService } from './two-factor.service.js';
import { DeviceInfo, LoginSessions, tracksSessions } from './login-sessions.service.js';
import { AdminTwoFactorService, type AdminTicket } from './admin-two-factor.service.js';
import { SensitiveLogService } from '../sensitive-log/sensitive-log.service.js';
import { describeDevice } from './session-device.js';
import { checkPassword, LOGIN_BUSY, LOGIN_TURNS, pretendCheck } from './login-pace.js';
import { TurnLeft, TurnsBusy } from '../shared/turns.js';

export const CAMPAIGN_SUSPENDED = 'Esta campaña está suspendida. Contacta a tu proveedor.';
const passwordText = (value: unknown) => (typeof value === 'string' ? value : '');

type CampaignUser = NonNullable<Awaited<ReturnType<UsersService['findByUsername']>>>;

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Coordinator)
    private readonly coordinatorsRepository: Repository<Coordinator>,
    private readonly tenancy: TenancyService,
    private readonly twoFactor: TwoFactorService,
    @Optional() loginAttempts?: LoginAttempts,
    // Dónde tiene abierta su sesión el admin, el supervisor y el visor
    @Optional() private readonly sessions?: LoginSessions,
    // La verificación en dos pasos del Admin de campaña (punto 48)
    @Optional() private readonly adminTwoFactor?: AdminTwoFactorService,
    // El historial de lo delicado (punto 11): el Admin activó su verificación en dos pasos
    @Optional() private readonly sensitive?: SensitiveLogService,
  ) {
    this.attempts = loginAttempts ?? new InMemoryLoginAttempts();
  }

  // 5 intentos fallidos seguidos con un usuario y queda en pausa 15 minutos;
  // 50 desde una misma conexión, también (ver LoginAttempts)
  private readonly attempts: LoginAttemptsBase;

  // El usuario no dice de qué campaña es: se encuentra (los nombres de
  // usuario son únicos entre todas). El Super Admin no es de ninguna.
  // from: desde qué conexión de internet llega (ver clientConnection).
  // device: el equipo, para «Dónde tienes tu sesión abierta» (ver LoginSessions).
  // Como mucho LOGIN_AT_ONCE entradas revisándose a la vez en todo el servidor; las demás, en fila (hallazgo n.º 66)
  // Los turnos se reparten por conexión y quien se va mientras espera sale de la fila (signal; hallazgo n.º 70)
  async login(username: string, password: string, from?: Connection, device?: DeviceInfo, signal?: AbortSignal) {
    try {
      return await LOGIN_TURNS.run(() => this.loginNow(username, password, from, device), { owner: from?.key ?? '', signal });
    } catch (err) {
      // 503 con mensaje: Login.jsx lo muestra tal cual (un 429 es la pausa de 15 minutos de un usuario)
      if (err instanceof TurnsBusy) throw new ServiceUnavailableException(LOGIN_BUSY);
      // Ya se fue: nadie recibe la respuesta (499, como «el cliente cerró», sin error en los registros)
      if (err instanceof TurnLeft) throw new HttpException('Ya no estaba esperando', 499);
      throw err;
    }
  }

  private async loginNow(usernameInput: unknown, password: unknown, from?: Connection, device?: DeviceInfo) {
    // El usuario y la clave siempre como texto, para todos igual: antes, una clave que no era texto daba con el usuario
    // del Super Admin un error distinto al de los demás, y así se podía averiguar cuál era (hallazgo n.º 77)
    const username = typeof usernameInput === 'string' ? usernameInput : '';
    const location = await this.tenancy.locateUsername(username);

    // Los que no existen también cuentan: la pantalla responde igual. Y tardan lo mismo: esperan lo que suele
    // tardar revisar una clave, para que el tiempo no delate qué usuarios existen (hallazgo n.º 17), pero sin hacer el
    // cálculo, que ocupaba los hilos de los que entran de verdad (n.º 66; ver login-pace.ts).
    return this.attempts.guard(username, async () => {
      if (!location) {
        await pretendCheck();
        throw new UnauthorizedException('Usuario o contraseña incorrectos');
      }

      // Super Admin: con la contraseña buena todavía no entra; sigue el código
      // de la verificación en dos pasos (o activarla). Ver two-factor.service.ts.
      if (location.kind === 'platform') {
        const { admin } = location;
        if (!(await checkPassword(passwordText(password), admin.passwordHash))) {
          throw new UnauthorizedException('Usuario o contraseña incorrectos');
        }
        return this.twoFactor.afterPassword(admin);
      }

      const { campaign } = location;
      return this.tenancy.run(campaign.id, () => this.loginInCampaign(username, passwordText(password), campaign, device));
    }, from);
  }

  private async loginInCampaign(username: string, password: string, campaign: Campaign, device?: DeviceInfo) {
    const user = await this.usersService.findByUsername(username);

    if (!user) {
      await pretendCheck();
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }

    const passwordMatches = await checkPassword(passwordText(password), user.passwordHash);

    if (!passwordMatches) {
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }
    // La campaña suspendida se dice solo a quien sabe la contraseña (antes salía primero y
    // dejaba saber que el usuario existía; hallazgo n.º 17). 403: la pantalla lo muestra tal cual.
    if (!campaign.active) throw new ForbiddenException(CAMPAIGN_SUSPENDED);
    // Después de la contraseña: a quien no la sabe no se le dice que la cuenta existe.
    // 403 con mensaje: Login.jsx lo muestra tal cual (un 401 sería "contraseña incorrecta").
    if (user.suspendedAt) throw new ForbiddenException(SUSPENDED_MESSAGE);
    if (accessExpired(user)) throw new ForbiddenException(EXPIRED_MESSAGE);

    // El Admin, con la verificación en dos pasos prendida en su campaña: todavía no entra; sigue
    // el código (o activarla). Un equipo de confianza entra ya. Ver admin-two-factor.service.ts.
    const second = await this.adminTwoFactor?.afterPassword(campaign, user);
    if (second) return second;
    return this.openCampaignSession(user, campaign, device);
  }

  // La sesión de siempre (8 horas) de una cuenta de campaña
  private async openCampaignSession(user: CampaignUser, campaign: Campaign, device?: DeviceInfo) {
    const sv = user.sessionVersion ?? 0; // ver jwt.strategy.ts
    // Las cuentas que ven todo quedan en la lista de dónde tienen la sesión abierta
    const sid =
      this.sessions && tracksSessions(user.role)
        ? await this.sessions.open({ username: user.username, campaignId: campaign.id, role: user.role, sv }, device)
        : undefined;
    const payload = {
      sub: user.id,
      username: user.username,
      role: user.role,
      personCedula: user.personCedula,
      cid: campaign.id,
      sv,
      ...(sid ? { sid } : {}),
    };

    const otherRole = await this.findOtherRole(user.role, user.personCedula);

    // Traemos la Persona completa (con findByUsername ya viene relations: ['person'])
    // para poder devolver su nombre real, no solo el username
    return {
      access_token: this.jwtService.sign(payload),
      user: {
        username: user.username,
        role: user.role,
        personCedula: user.personCedula,
        firstName: user.person?.firstName,
        lastName: user.person?.lastName,
        otherRole,
        campaign: campaignForUser(campaign, this.tenancy.look?.(), user.role),
      },
    };
  }

  // ---- Verificación en dos pasos: el pase corto dice si es la del Super Admin o la de un Admin ----

  // El código de la app (o uno de respaldo)
  async loginCode(ticket: unknown, code: unknown, from?: Connection, device?: DeviceInfo) {
    if (!this.adminTwoFactor?.isAdminTicket(ticket)) return this.twoFactor.loginWithCode(ticket, code, from, device);
    const r = await this.adminTwoFactor.loginWithCode(ticket, code, from);
    const session = await this.adminSession(r, device);
    return { ...session, ...(r.usedRecovery ? { recoveryLeft: r.recoveryLeft } : {}) };
  }

  setupStart(ticket: unknown) {
    return this.adminTwoFactor?.isAdminTicket(ticket) ? this.adminTwoFactor.setupStart(ticket) : this.twoFactor.setupStart(ticket);
  }

  async setupConfirm(ticket: unknown, code: unknown, from?: Connection, device?: DeviceInfo) {
    if (!this.adminTwoFactor?.isAdminTicket(ticket)) return this.twoFactor.setupConfirm(ticket, code, from, device);
    const r = await this.adminTwoFactor.setupConfirm(ticket, code, from);
    const session = await this.adminSession(r, device);
    // Lo ven él y el Super Admin en el Historial (nunca los códigos)
    await this.sensitive?.record(
      { kind: 'cuenta', title: 'Activó la verificación en dos pasos', tags: ['Al entrar'] },
      { campaignId: r.cid, user: { username: r.username, role: 'admin', device: describeDevice(device?.userAgent, device?.app) } },
    );
    return { ...session, recoveryCodes: r.recoveryCodes };
  }

  // Ya escribió el código: su sesión
  private async adminSession(t: AdminTicket, device?: DeviceInfo) {
    const campaign = this.tenancy.findCampaign(t.cid);
    if (!campaign || !campaign.active) throw new UnauthorizedException('Esta campaña está suspendida. Contacta a tu proveedor.');
    return this.tenancy.run(campaign.id, async () => {
      const user = await this.usersService.findByUsername(t.username);
      if (!user || user.id !== t.userId) throw new UnauthorizedException('Tu acceso fue revocado');
      if (user.suspendedAt) throw new ForbiddenException(SUSPENDED_MESSAGE);
      if (accessExpired(user)) throw new ForbiddenException(EXPIRED_MESSAGE);
      return this.openCampaignSession(user, campaign, device);
    });
  }

  // Alguien como Adriana puede ser Coordinadora Y Líder a la vez (misma cédula,
  // dos filas en tablas distintas) — pero solo tiene UNA cuenta (una cédula =
  // un User). En vez de una segunda contraseña, le damos un botón "Cambiar
  // vista" que pide un token nuevo para el otro rol, ya probado contra la
  // tabla real — sin tocar en nada cómo funcionan los permisos por rol.
  async switchRole(
    currentUser: { userId: number; username: string; personCedula: string; campaignId: number; sessionId?: string | null; impersonatedBy?: string | null },
    targetRole: UserRole,
  ) {
    // El pase nuevo sería de la cuenta, sin la marca de soporte: lo que hiciera después saldría como de ella
    if (currentUser.impersonatedBy) throw new ForbiddenException('Dando soporte no se cambia de vista');
    const eligible = await this.isEligibleForRole(currentUser.personCedula, targetRole);
    if (!eligible) {
      throw new ForbiddenException('No tienes ese rol asignado');
    }

    const user = await this.usersService.findByUsername(currentUser.username);
    if (!user) {
      throw new UnauthorizedException('Tu acceso fue revocado');
    }
    // El coordinador pasa a su panel de líder solo con «Mis Líderes» prendido (antes solo lo cuidaba la pantalla; n.º 78)
    if (targetRole === 'leader' && user.role === 'coordinator') {
      const coordinator = await this.coordinatorsRepository.findOneBy({ personCedula: currentUser.personCedula });
      if (!coordinator?.showLeaders) throw new ForbiddenException(LEADER_VIEW_OFF);
    }

    const payload = {
      sub: currentUser.userId,
      username: currentUser.username,
      role: targetRole,
      personCedula: currentUser.personCedula,
      cid: currentUser.campaignId,
      sv: user.sessionVersion ?? 0,
      // La misma sesión de este equipo: si la cierra desde Seguridad, el pase de la otra vista también deja de servir
      ...(currentUser.sessionId ? { sid: currentUser.sessionId } : {}),
    };

    const otherRole = await this.findOtherRole(targetRole, currentUser.personCedula);

    return {
      access_token: this.jwtService.sign(payload),
      user: {
        username: user.username,
        role: targetRole,
        personCedula: user.personCedula,
        firstName: user.person?.firstName,
        lastName: user.person?.lastName,
        otherRole,
        campaign: campaignForUser(this.tenancy.findCampaign(currentUser.campaignId), this.tenancy.look?.(), targetRole),
      },
    };
  }

  // Solo coordinator <-> leader pueden alternarse así — admin/reviewer nunca
  // "cambian de vista" (por eso ninguno de los dos casos los contempla).
  private async isEligibleForRole(personCedula: string, role: UserRole): Promise<boolean> {
    if (role === 'coordinator') return this.coordinatorsRepository.existsBy({ personCedula });
    if (role === 'leader') return this.leadersRepository.existsBy({ personCedula });
    return false;
  }

  private async findOtherRole(role: UserRole, personCedula: string): Promise<UserRole | null> {
    if (role === 'coordinator') {
      const isAlsoLeader = await this.leadersRepository.existsBy({ personCedula });
      return isAlsoLeader ? 'leader' : null;
    }
    if (role === 'leader') {
      const isAlsoCoordinator = await this.coordinatorsRepository.existsBy({ personCedula });
      return isAlsoCoordinator ? 'coordinator' : null;
    }
    return null;
  }
}
// Lo que el frontend necesita saber de la campaña de quien inició sesión
// censusEnabled: si tiene el cruce con el censo (punto 67); el «sigo aquí» lo trae, así el Admin
// deja de ver «Censo electoral» sin volver a entrar
export function campaignInfo(campaign: Campaign | undefined) {
  if (!campaign) return null;
  return { id: campaign.id, name: campaign.name, type: campaign.type, censusEnabled: campaign.censusEnabled !== false };
}

// Lo mismo, más cómo debe verse la app: el modo discreto es de toda la app (ver docs/adr/0015
// y tenancy/look.ts), con la dirección neutra si está prendido (los mensajes que se reparten la
// llevan). Para la entrada, el cambio de vista, «Entrar como soporte» y el «sigo aquí». role: el de quien
// entra, para las palabras neutras (punto 94): solo los roles marcados las reciben.
export function campaignForUser(campaign: Campaign | undefined, look: PlatformLook | undefined, role?: string) {
  const info = campaignInfo(campaign);
  return info ? { ...info, ...userLook(look, role) } : null;
}
