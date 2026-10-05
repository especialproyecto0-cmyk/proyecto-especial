import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { DataSource, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { CAMPAIGN_TYPES, CampaignType, SECURITY_CODE_PATTERN } from '../tenancy/campaign.entity.js';
import { schemaFor } from '../tenancy/entities.js';
import { campaignInfo } from '../auth/auth.service.js';
import { CensusService } from '../census/census.service.js';
import { campaignResponsibles } from './campaign-responsibles.js';

export interface CreateCampaignInput {
  name?: string;
  type?: string;
  adminFirstName?: string;
  adminLastName?: string;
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
                  (SELECT count(*)::int FROM ${s}.users) AS users`;
      })
      .join(' UNION ALL ');
    const [rows, responsibles]: [Array<{ id: number; coordinators: number; leaders: number; affiliates: number; users: number }>, Awaited<ReturnType<typeof campaignResponsibles>>] =
      await Promise.all([this.main.query(counts), campaignResponsibles(this.main, campaigns)]);
    const byId = new Map(rows.map((r) => [Number(r.id), r]));
    return campaigns.map((c) => {
      const r = byId.get(c.id);
      return {
        ...campaignInfo(c),
        responsible: responsibles.get(c.id) ?? null,
        securityCode: this.tenancy.securityCodeOf(c.id),
        isDefault: c.id === this.tenancy.defaultCampaignId(),
        active: c.active,
        createdAt: c.createdAt,
        coordinators: r?.coordinators ?? 0,
        leaders: r?.leaders ?? 0,
        affiliates: r?.affiliates ?? 0,
        users: r?.users ?? 0,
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

    const campaign = await this.tenancy.createCampaign(name, type);
    const credentials = await this.tenancy.run(campaign.id, () => this.usersService.createCampaignAdmin(firstName.toUpperCase(), lastName.toUpperCase()));
    return { campaign: campaignInfo(campaign), credentials, securityCode: campaign.securityCode };
  }

  // Cambiar nombre, tipo, o suspender/reactivar. Suspendida = nadie de esa
  // campaña puede entrar (ni los que ya estaban adentro, desde su próxima
  // acción); sus datos no se tocan.
  async updateCampaign(id: number, body: { name?: string; type?: string; active?: boolean; securityCode?: string }) {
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
    return { ...campaignInfo(campaign), active: campaign.active, securityCode: this.tenancy.securityCodeOf(campaign.id) };
  }

  // Eliminar una campaña para siempre. Dos trabas: tiene que estar
  // suspendida (nadie la está usando) y hay que escribir su nombre. La
  // principal no se puede eliminar: ahí entran los usuarios de siempre.
  async deleteCampaign(id: number, confirmName: unknown) {
    const campaign = this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    if (id === this.tenancy.defaultCampaignId()) throw new BadRequestException('La campaña principal no se puede eliminar');
    if (campaign.active) throw new BadRequestException('Primero suspende la campaña; después la puedes eliminar');
    if (String(confirmName ?? '').trim() !== campaign.name.trim()) {
      throw new BadRequestException('El nombre escrito no coincide con el de la campaña');
    }
    await this.tenancy.deleteCampaign(id);
    void this.deleteCampaignPhotos(id);
    return { id, name: campaign.name, deleted: true };
  }

  // Las fotos de una campaña (que no es la principal) viven en sus propias
  // carpetas de Cloudinary (ver campaignFolder). Se borran después, sin hacer
  // esperar; si falla, queda en el log y no afecta el borrado de los datos.
  private async deleteCampaignPhotos(id: number) {
    try {
      const { cloudinary } = await import('../shared/cloudinary.util.js');
      for (const base of ['eve-afiliados', 'eve-pedagogia', 'eve-pedagogia-afiliados']) {
        for (const type of ['authenticated', 'upload']) {
          for (let round = 0; round < 50; round++) {
            const res = await cloudinary.api.delete_resources_by_prefix(`${base}-c${id}/`, { type });
            if (!res.partial) break;
          }
        }
      }
    } catch (err) {
      console.warn(`Campaña ${id}: no se pudieron borrar sus fotos de Cloudinary —`, (err as Error).message);
    }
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
      return { ...campaignInfo(c), total: r?.total ?? 0, found: r?.found ?? 0, notFound: r?.notFound ?? 0, notCrossed: r?.notCrossed ?? 0 };
    });
  }

  // Cruza TODAS las campañas contra el censo (después de actualizarlo). Una
  // por una; si una falla, se sigue con las demás y se dice cuál.
  async crossAllCampaigns() {
    const results: Array<{ id: number; name: string; ok: boolean; found?: number; notFound?: number; total?: number; error?: string }> = [];
    let first = true;
    for (const campaign of await this.tenancy.refreshCampaigns()) {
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

  // "Entrar" a una campaña: un token como su Admin (el primero), marcado con
  // quién entró (imp) — para dar soporte viendo exactamente lo que ve él.
  async enterCampaign(campaignId: number, superadminUsername: string) {
    const campaign = this.tenancy.findCampaign(campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');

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
          campaign: campaignInfo(campaign),
          impersonatedBy: superadminUsername,
        },
      };
    });
  }
}
