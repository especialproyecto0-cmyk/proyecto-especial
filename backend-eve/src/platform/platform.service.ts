import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { DataSource, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { CAMPAIGN_TYPES, CampaignType } from '../tenancy/campaign.entity.js';
import { schemaFor } from '../tenancy/entities.js';
import { campaignInfo } from '../auth/auth.service.js';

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
    const rows: Array<{ id: number; coordinators: number; leaders: number; affiliates: number; users: number }> = await this.main.query(counts);
    const byId = new Map(rows.map((r) => [Number(r.id), r]));
    return campaigns.map((c) => {
      const r = byId.get(c.id);
      return {
        ...campaignInfo(c),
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
    return { campaign: campaignInfo(campaign), credentials };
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
