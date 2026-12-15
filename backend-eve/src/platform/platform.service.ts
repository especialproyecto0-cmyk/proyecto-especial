import { AdminTwoFactorService, campaignAdmins } from '../auth/admin-two-factor.service.js';
import { TwoFactorService } from '../auth/two-factor.service.js';
import type { Connection } from '../auth/client-connection.js';
import { BadRequestException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { DataSource, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { CAMPAIGN_TYPES, CampaignType, SECURITY_CODE_PATTERN } from '../tenancy/campaign.entity.js';
import { schemaFor } from '../tenancy/entities.js';
import { PlatformAdmin } from '../tenancy/platform-admin.entity.js';
import { campaignForUser, campaignInfo } from '../auth/auth.service.js';
import { cleanAppBackground, cleanAppColor, cleanDiscreetName, cleanDiscreetPhrase, cleanNeutralHost, cleanIconUpload } from '../tenancy/look.js';
import { NEUTRAL_ROLES, WORD_OPTIONS, cleanChoice, cleanRoles } from '../tenancy/neutral-words.js';
import { CensusService } from '../census/census.service.js';
import { campaignResponsibles } from './campaign-responsibles.js';
import { BackupsService } from '../backups/backups.service.js';
import { MovementsService } from '../movements/movements.service.js';
import { errorText } from '../backups/backup-format.js';
import { SensitiveLogService } from '../sensitive-log/sensitive-log.service.js';
import { CampaignVerifyService } from '../campaign-verify/campaign-verify.service.js';
import type { DeviceDescription } from '../auth/session-device.js';

export interface CreateCampaignInput {
  name?: string;
  type?: string;
  adminFirstName?: string;
  adminLastName?: string;
  // Verificación en dos pasos del Admin (punto 48): prendida salvo que el Super Admin la desmarque
  adminTwoFactor?: boolean;
}

export interface CampaignUpdate {
  name?: string;
  type?: string;
  active?: boolean;
  securityCode?: string;
}

// Lo que hace el Super Admin sobre las campañas: verlas, crearlas (con su
// primer usuario) y entrar a una como soporte.
@Injectable()
export class PlatformService {
  constructor(
    private readonly tenancy: TenancyService,
    private readonly main: DataSource,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    private readonly censusService: CensusService,
    private readonly backups: BackupsService,
    // «Movimientos»: una campaña nueva se registra desde que se crea (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
    // El historial de lo delicado (ADR 0012): las entradas de soporte y el año que se guarda al borrar la campaña
    @Optional() private readonly sensitive?: SensitiveLogService,
    // La verificación en dos pasos del Admin de campaña (punto 48)
    @Optional() private readonly adminTwoFactor?: AdminTwoFactorService,
    @Optional() private readonly twoFactor?: TwoFactorService,
    // Su verificación se va con ella (ver CampaignVerifyService.forgetCampaign)
    @Optional() private readonly verify?: CampaignVerifyService,
  ) {}

  // Cada campaña con sus totales — contados directo en su espacio.
  async listCampaigns() {
    const campaigns = await this.tenancy.refreshCampaigns();
    if (campaigns.length === 0) return [];
    const counts = campaigns
      .map((c) => {
        const s = `"${schemaFor(c.id)}"`;
        return `SELECT ${c.id} AS id,
                  (SELECT count(*)::int FROM ${s}.coordinators) AS coordinators,
                  (SELECT count(*)::int FROM ${s}.leaders) AS leaders,
                  (SELECT count(*)::int FROM ${s}.affiliates) AS affiliates,
                  (SELECT count(*)::int FROM ${s}.users) AS users,
                  (SELECT count(*)::int FROM ${s}.users WHERE role = 'digitador') AS digitizers`;
      })
      .join(' UNION ALL ');
    const [rows, responsibles, admins]: [
      Array<{ id: number; coordinators: number; leaders: number; affiliates: number; users: number; digitizers: number }>,
      Awaited<ReturnType<typeof campaignResponsibles>>,
      Awaited<ReturnType<typeof campaignAdmins>>,
    ] =
      await Promise.all([this.main.query(counts), campaignResponsibles(this.main, campaigns), campaignAdmins(this.main, campaigns)]);
    const byId = new Map(rows.map((r) => [Number(r.id), r]));
    return campaigns.map((c) => {
      const r = byId.get(c.id);
      return {
        ...campaignInfo(c),
        responsible: responsibles.get(c.id) ?? null,
        securityCode: this.tenancy.storedSecurityCode(c.id),
        canDelete: campaigns.length > 1,
        active: c.active,
        createdAt: c.createdAt,
        coordinators: r?.coordinators ?? 0,
        leaders: r?.leaders ?? 0,
        affiliates: r?.affiliates ?? 0,
        users: r?.users ?? 0,
        // Cupo de digitadores que le aprobó el Super Admin, y cuántos creó
        digitizerQuota: c.digitizerQuota ?? 0,
        digitizers: r?.digitizers ?? 0,
        digitizerRequestsEnabled: c.digitizerRequestsEnabled !== false,
        // Verificación en dos pasos del Admin: prendida o no, y cada Admin con cuándo la activó
        adminTwoFactor: c.adminTwoFactor === true,
        admins: admins.get(c.id) ?? [],
      };
    });
  }

  // Campaña nueva, vacía, con su primer usuario (Admin de esa campaña). La
  // contraseña solo se ve esta vez, como en Credenciales.
  async createCampaign(input: CreateCampaignInput) {
    const name = input.name?.trim();
    const type = input.type as CampaignType;
    const firstName = input.adminFirstName?.trim();
    const lastName = input.adminLastName?.trim();
    if (!name) throw new BadRequestException('Falta el nombre de la campaña');
    if (!CAMPAIGN_TYPES.includes(type)) throw new BadRequestException('Tipo de campaña inválido');
    if (!firstName || !lastName) throw new BadRequestException('Faltan los nombres y apellidos del responsable');

    let campaign = await this.tenancy.createCampaign(name, type);
    // Las campañas nuevas piden la verificación en dos pasos al Admin, salvo que se desmarque
    const adminTwoFactor = input.adminTwoFactor !== false;
    if (adminTwoFactor) campaign = await this.tenancy.updateCampaign(campaign.id, { adminTwoFactor });
    await this.movements?.startFresh(campaign.id).catch(() => undefined);
    const credentials = await this.tenancy.run(campaign.id, () => this.usersService.createCampaignAdmin(firstName.toUpperCase(), lastName.toUpperCase()));
    return { campaign: campaignInfo(campaign), credentials, securityCode: campaign.securityCode };
  }

  // Cambiar nombre, tipo, o suspender/reactivar. Suspendida = nadie de esa
  // campaña puede entrar (ni los que ya estaban adentro, desde su próxima
  // acción); sus datos no se tocan.
  async updateCampaign(id: number, body: CampaignUpdate) {
    if (!this.tenancy.findCampaign(id)) throw new NotFoundException('Esa campaña no existe');
    const patch: { name?: string; type?: CampaignType; active?: boolean; securityCode?: string } = {};
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) throw new BadRequestException('El nombre no puede quedar vacío');
      patch.name = name;
    }
    if (body.type !== undefined) {
      if (!CAMPAIGN_TYPES.includes(body.type as CampaignType)) throw new BadRequestException('Tipo de campaña inválido');
      patch.type = body.type as CampaignType;
    }
    if (body.active !== undefined) patch.active = Boolean(body.active);
    if (body.securityCode !== undefined) {
      const code = String(body.securityCode).trim();
      if (!SECURITY_CODE_PATTERN.test(code)) throw new BadRequestException('El código debe tener de 4 a 12 letras o números, sin espacios');
      patch.securityCode = code;
    }
    const campaign = await this.tenancy.updateCampaign(id, patch);
    return { ...campaignInfo(campaign), active: campaign.active, securityCode: this.tenancy.storedSecurityCode(campaign.id) };
  }

  // El modo discreto de toda la app (ver docs/adr/0015 y tenancy/look.ts): uno solo, para
  // todas las campañas y todos los roles. Prendido, nadie ve el nombre EVE desde la entrada;
  // el Super Admin lo sigue viendo dentro de su panel.
  discreetMode() {
    const look = this.tenancy.look();
    return {
      discreet: look.discreet,
      discreetName: look.discreetName,
      neutralHost: look.neutralHost,
      bare: look.bare,
      icon: look.icon,
      phrase: look.phrase,
      color: look.color ?? 'azul',
      background: look.background ?? 'gris',
    };
  }

  async setDiscreetMode(body: { discreet?: unknown; discreetName?: unknown; bare?: unknown; phrase?: unknown; color?: unknown; background?: unknown }) {
    const patch: {
      discreet?: boolean;
      discreetName?: string | null;
      bare?: boolean;
      phrase?: string | null;
      color?: string | null;
      background?: string | null;
    } = {};
    if (body?.discreet !== undefined) {
      if (typeof body.discreet !== 'boolean') throw new BadRequestException('Falta decir si se prende o se apaga');
      patch.discreet = body.discreet;
    }
    if (body?.discreetName !== undefined) patch.discreetName = cleanDiscreetName(body.discreetName);
    if (body?.bare !== undefined) {
      if (typeof body.bare !== 'boolean') throw new BadRequestException('Falta decir qué ve la gente en la entrada');
      patch.bare = body.bare;
    }
    // Punto 94: la frase de la entrada, el color y el fondo de la app
    if (body?.phrase !== undefined) patch.phrase = cleanDiscreetPhrase(body.phrase);
    if (body?.color !== undefined) patch.color = cleanAppColor(body.color);
    if (body?.background !== undefined) patch.background = cleanAppBackground(body.background);
    if (Object.keys(patch).length > 0) await this.tenancy.setDiscreet(patch);
    return this.discreetMode();
  }

  // Palabras neutras para la gente de calle (punto 94, docs/adr/0023): su propio interruptor, las palabras
  // (de listas cerradas) y a qué roles les aplica. Las listas van en la respuesta para la pantalla.
  neutralWords() {
    const { words } = this.tenancy.look();
    return { on: words.on, words: words.choice, roles: words.roles, options: WORD_OPTIONS, allRoles: NEUTRAL_ROLES };
  }

  async setNeutralWords(body: { on?: unknown; words?: unknown; roles?: unknown }) {
    const current = this.tenancy.look().words;
    const next = { ...current, choice: { ...current.choice }, roles: [...current.roles] };
    if (body?.on !== undefined) {
      if (typeof body.on !== 'boolean') throw new BadRequestException('Falta decir si se prenden o se apagan');
      next.on = body.on;
    }
    if (body?.words !== undefined) next.choice = cleanChoice(body.words, current.choice);
    if (body?.roles !== undefined) next.roles = cleanRoles(body.roles);
    await this.tenancy.setNeutralWords(next);
    return this.neutralWords();
  }

  // El ícono que ve la gente (punto 63): de la galería o el propio, con sus imágenes ya armadas por el
  // navegador. base: la dirección pública del servidor (para el aviso al celular).
  async setDiscreetIcon(body: { id?: unknown; color?: unknown; images?: unknown }, base: string | null) {
    await this.tenancy.setIcon(cleanIconUpload(body ?? {}), base);
    return this.discreetMode();
  }

  // Volver al ícono de siempre
  async resetDiscreetIcon() {
    await this.tenancy.resetIcon();
    return this.discreetMode();
  }

  // La dirección neutra (ver docs/adr/0011): una para toda la plataforma. Los mensajes que se
  // reparten la llevan con el modo discreto prendido. La pantalla avisa si dice «eve».
  neutralAddress() {
    return { neutralHost: this.tenancy.neutralHost() };
  }

  async setNeutralAddress(value: unknown) {
    return { neutralHost: await this.tenancy.setNeutralHost(cleanNeutralHost(value)) };
  }

  // Eliminar una campaña. Dos trabas: tiene que estar suspendida (nadie la
  // está usando) y hay que escribir su nombre. Cualquiera se puede eliminar,
  // también la primera ("Campaña principal"), menos la ÚNICA que quede: sin
  // ninguna, al arrancar la app crearía sola una vacía y sin Admin. (Antes la
  // primera estaba protegida por las sesiones de antes de existir las
  // campañas; esas vencieron hace mucho — duran 8 horas.) Antes se guarda un respaldo
  // de la campaña (si no se puede, no se elimina): con él se puede volver a
  // traer durante 30 días, fotos incluidas — las fotos se borran de
  // Amazon recién cuando vence ese respaldo (ver BackupsService.prune).
  async deleteCampaign(id: number, confirmName: unknown, by: string | null = null) {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    if (this.tenancy.listCampaigns().length <= 1) {
      throw new BadRequestException('Es la única campaña que queda: crea primero la nueva y después elimina esta');
    }
    if (campaign.active) throw new BadRequestException('Primero suspende la campaña; después la puedes eliminar');
    if (String(confirmName ?? '').trim() !== campaign.name.trim()) {
      throw new BadRequestException('El nombre escrito no coincide con el de la campaña');
    }
    let backupId: string;
    try {
      const backup = await this.backups.create({ kind: 'before', reason: `Eliminar la campaña "${campaign.name}"`, by, campaignIds: [id], deletedCampaignId: id });
      backupId = backup.id;
    } catch (err) {
      throw new ServiceUnavailableException(
        `No se pudo guardar el respaldo de la campaña antes de eliminarla, así que no se eliminó (${errorText(err)})`,
      );
    }
    // Lo que se anotó de la campaña: un año más y después se borra solo (decidido el 14 nov 2026)
    if (by) await this.sensitive?.record({ kind: 'borrado', title: `Eliminó la campaña «${campaign.name}»`, tags: ['Quedó un respaldo'] }, { campaignId: id, superadmin: { username: by } });
    await this.sensitive?.campaignDeleted(id);
    await this.tenancy.deleteCampaign(id);
    await this.verify?.forgetCampaign(id);
    return { id, name: campaign.name, deleted: true, backupId };
  }

  // Contraseña nueva para el responsable (el primer Admin) de una campaña —
  // un Edil no tiene pantalla de Credenciales para hacerlo él mismo.
  async resetCampaignAdminPassword(id: number) {
    if (!this.tenancy.findCampaign(id)) throw new NotFoundException('Esa campaña no existe');
    return this.tenancy.run(id, async () => {
      const admin = await this.usersRepository.findOne({ where: { role: 'admin' }, order: { id: 'ASC' } });
      if (!admin) throw new BadRequestException('Esa campaña no tiene ningún Admin');
      return this.usersService.resetPassword(admin.personCedula, undefined, { trusted: true });
    });
  }

  // ---- Verificación en dos pasos del Admin (punto 48) ----

  // Prenderla o apagarla en una campaña. Apagarla pide el código del Super Admin. Lo que cada Admin
  // activó se guarda: si se vuelve a prender, no tiene que activarla otra vez.
  async setAdminTwoFactor(id: number, on: unknown, code: unknown, superadmin: { username: string; device?: DeviceDescription }, from?: Connection) {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    if (typeof on !== 'boolean') throw new BadRequestException('Falta si la prendes o la apagas');
    if (!on) await this.requireCode(superadmin.username, code, from);
    if (campaign.adminTwoFactor !== on) {
      await this.tenancy.updateCampaign(id, { adminTwoFactor: on });
      await this.sensitive?.record(
        {
          kind: 'cuenta',
          title: on ? 'Prendió la verificación en dos pasos del Admin' : 'Apagó la verificación en dos pasos del Admin',
          tags: ['Solo lo ves tú'],
        },
        { campaignId: id, superadmin },
      );
    }
    return { adminTwoFactor: on };
  }

  // Quitársela a un Admin que perdió el celular: la activa otra vez al entrar; se le cierran las sesiones
  async resetAdminTwoFactor(id: number, userId: number, code: unknown, superadmin: { username: string; device?: DeviceDescription }, from?: Connection) {
    if (!this.tenancy.findCampaign(id)) throw new NotFoundException('Esa campaña no existe');
    if (!this.adminTwoFactor) throw new BadRequestException('No disponible');
    await this.requireCode(superadmin.username, code, from);
    const who = await this.adminTwoFactor.reset(id, userId);
    await this.sensitive?.record(
      { kind: 'cuenta', title: `Le quitó la verificación en dos pasos a ${who.name ?? who.username}`, tags: ['Solo lo ves tú'] },
      { campaignId: id, superadmin },
    );
    return { ok: true, username: who.username };
  }

  private async requireCode(username: string, code: unknown, from?: Connection) {
    if (!this.twoFactor) throw new BadRequestException('No disponible');
    await this.twoFactor.verifyCode(username, code, from);
  }

  // ---- Censo nacional (uno para todas las campañas) ----

  // Cómo va el cruce de cada campaña contra el censo.
  async censusCrossStats() {
    const campaigns = await this.tenancy.refreshCampaigns();
    if (campaigns.length === 0) return [];
    const union = campaigns
      .map(
        (c) => `SELECT ${c.id} AS id, count(*)::int AS total,
                  count(*) FILTER (WHERE "crossStatus" = 'found')::int AS found,
                  count(*) FILTER (WHERE "crossStatus" = 'not_found')::int AS "notFound",
                  count(*) FILTER (WHERE "crossStatus" = 'not_crossed')::int AS "notCrossed"
                FROM "${schemaFor(c.id)}".affiliates`,
      )
      .join(' UNION ALL ');
    const rows: Array<{ id: number; total: number; found: number; notFound: number; notCrossed: number }> = await this.main.query(union);
    const byId = new Map(rows.map((r) => [Number(r.id), r]));
    return campaigns.map((c) => {
      const r = byId.get(c.id);
      return {
        ...campaignInfo(c),
        // Desde cuándo está sin censo (punto 67; campaignInfo dice si lo tiene)
        censusOffAt: c.censusEnabled === false ? (c.censusOffAt ?? null) : null,
        total: r?.total ?? 0,
        found: r?.found ?? 0,
        notFound: r?.notFound ?? 0,
        notCrossed: r?.notCrossed ?? 0,
      };
    });
  }

  // Cruza TODAS las campañas contra el censo (después de actualizarlo). Una
  // por una; si una falla, se sigue con las demás y se dice cuál. Las que
  // están sin censo (punto 67) se saltan y se dice.
  async crossAllCampaigns() {
    const results: Array<{ id: number; name: string; ok: boolean; skipped?: boolean; found?: number; notFound?: number; total?: number; error?: string }> = [];
    let first = true;
    for (const campaign of await this.tenancy.refreshCampaigns()) {
      if (campaign.censusEnabled === false) {
        results.push({ id: campaign.id, name: campaign.name, ok: true, skipped: true });
        continue;
      }
      try {
        // Los votantes por puesto (cobertura del mapa) son del censo, iguales
        // para todas: se recalculan una sola vez, con la primera.
        const r = await this.tenancy.run(campaign.id, () => this.censusService.crossAffiliates({ skipVoterCounts: !first }));
        results.push({ id: campaign.id, name: campaign.name, ok: true, found: r.found, notFound: r.notFound, total: r.total });
        first = false;
      } catch (err) {
        results.push({ id: campaign.id, name: campaign.name, ok: false, error: (err as Error).message });
      }
    }
    return results;
  }

  // Cruza UNA campaña contra el censo — para no tener que cruzarlas todas
  // cuando solo una cambió. Recalcula también los votantes por puesto.
  async crossCampaign(campaignId: number) {
    const campaign = (await this.tenancy.refreshCampaigns()).find((c) => c.id === campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    if (campaign.censusEnabled === false) throw new BadRequestException(`«${campaign.name}» está sin censo: devuélveselo para cruzarla.`);
    const r = await this.tenancy.run(campaign.id, () => this.censusService.crossAffiliates());
    return { id: campaign.id, name: campaign.name, ok: true, found: r.found, notFound: r.notFound, total: r.total };
  }

  // "Entrar" a una campaña: un token como su Admin (el primero), marcado con
  // quién entró (imp) — para dar soporte viendo exactamente lo que ve él.
  // superadminSession: la sesión del Super Admin (sid de su pase); el pase de soporte la lleva (isid) y deja de servir
  // cuando esa sesión se cierra (hallazgo n.º 26)
  async enterCampaign(campaignId: number, superadminUsername: string, device?: DeviceDescription, superadminSession?: string | null) {
    const campaign = this.tenancy.findCampaign(campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    // En su historial (el Admin no lo ve, decidido el 14 nov 2026)
    await this.sensitive?.record(
      { kind: 'soporte', title: 'Entró a la campaña como soporte', tags: ['Solo lo ves tú'] },
      { campaignId, superadmin: { username: superadminUsername, device } },
    );

    // Su sesión de Super Admin (isv): si la cierra desde Seguridad, el soporte también se cierra
    const platformAdmin = await this.main.getRepository(PlatformAdmin).findOne({ where: { username: superadminUsername }, select: { id: true, sessionVersion: true } });
    return this.tenancy.run(campaign.id, async () => {
      const admin = await this.usersRepository.findOne({ where: { role: 'admin' }, order: { id: 'ASC' }, relations: ['person'] });
      if (!admin) throw new BadRequestException('Esa campaña no tiene ningún Admin para entrar como él');
      const payload = {
        sub: admin.id,
        username: admin.username,
        role: admin.role,
        personCedula: admin.personCedula,
        cid: campaign.id,
        imp: superadminUsername,
        isv: platformAdmin?.sessionVersion ?? 0,
        ...(superadminSession ? { isid: superadminSession } : {}),
        sv: admin.sessionVersion ?? 0,
      };
      return {
        access_token: this.jwtService.sign(payload),
        user: {
          username: admin.username,
          role: admin.role,
          personCedula: admin.personCedula,
          firstName: admin.person?.firstName,
          lastName: admin.person?.lastName,
          otherRole: null,
          // Con el modo discreto de toda la app (ver tenancy/look.ts)
          campaign: campaignForUser(campaign, this.tenancy.look?.(), 'admin'),
          impersonatedBy: superadminUsername,
        },
      };
    });
  }
}
