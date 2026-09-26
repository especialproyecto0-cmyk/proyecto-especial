import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AffiliatePedagogyRound } from './affiliate-pedagogy-round.entity.js';
import { AffiliatePedagogyAssignment } from './affiliate-pedagogy-assignment.entity.js';
import { AffiliatePedagogyPhoto } from './affiliate-pedagogy-photo.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { User } from '../users/user.entity.js';
import { cloudinary, CLOUDINARY_API_SECRET, CLOUDINARY_API_KEY, CLOUDINARY_CLOUD_NAME } from '../shared/cloudinary.util.js';

const SEARCH_LIMIT = 20;

function photoUrl(photoPath: string): string {
  return cloudinary.url(photoPath, { type: 'authenticated', sign_url: true, secure: true });
}

function fullNameOf(person: { firstName: string; lastName: string } | null | undefined): string {
  if (!person) return '—';
  return `${person.firstName} ${person.lastName}`.trim();
}

export interface ProgressRound {
  roundId: number;
  roundName: string;
  pedagogoName: string;
  withPhoto: number;
}

export interface ProgressLeader {
  leaderCedula: string;
  leaderName: string;
  totalAffiliates: number;
  rounds: ProgressRound[];
}

export interface ProgressCoordinator {
  coordinatorCedula: string;
  coordinatorName: string;
  leaders: ProgressLeader[];
}

@Injectable()
export class AffiliatePedagogyService {
  constructor(
    @InjectRepository(AffiliatePedagogyRound) private readonly roundsRepository: Repository<AffiliatePedagogyRound>,
    @InjectRepository(AffiliatePedagogyAssignment) private readonly assignmentsRepository: Repository<AffiliatePedagogyAssignment>,
    @InjectRepository(AffiliatePedagogyPhoto) private readonly photosRepository: Repository<AffiliatePedagogyPhoto>,
    @InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(Leader) private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
  ) {}

  // ---- Rondas (Admin) ----

  getRounds(): Promise<AffiliatePedagogyRound[]> {
    return this.roundsRepository.find({ order: { createdAt: 'ASC' } });
  }

  async createRound(name: string): Promise<AffiliatePedagogyRound> {
    if (!name || !name.trim()) {
      throw new BadRequestException('Falta el nombre de la ronda');
    }
    const round = this.roundsRepository.create({ name: name.trim() });
    return this.roundsRepository.save(round);
  }

  // ---- Asignaciones Pedagogo <-> Líder, por ronda (Admin) ----

  getPedagogos(): Promise<User[]> {
    return this.usersRepository.find({ where: { role: 'pedagogo_afiliados' }, relations: ['person'] });
  }

  getAssignments(roundId: number): Promise<AffiliatePedagogyAssignment[]> {
    return this.assignmentsRepository.find({
      where: { roundId },
      relations: ['pedagogo', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
      order: { createdAt: 'DESC' },
    });
  }

  async assign(roundId: number, pedagogoCedula: string, leaderCedula: string): Promise<AffiliatePedagogyAssignment> {
    if (!roundId || !pedagogoCedula || !leaderCedula) {
      throw new BadRequestException('Falta la ronda, el pedagogo o el líder');
    }
    const exists = await this.assignmentsRepository.existsBy({ roundId, leaderCedula });
    if (exists) {
      throw new BadRequestException('Ese líder ya está asignado a un pedagogo en esta ronda');
    }
    const assignment = this.assignmentsRepository.create({ roundId, pedagogoCedula, leaderCedula });
    return this.assignmentsRepository.save(assignment);
  }

  async unassign(id: number): Promise<{ deleted: boolean }> {
    const result = await this.assignmentsRepository.delete(id);
    return { deleted: (result.affected ?? 0) > 0 };
  }

  // ---- Panel del Pedagogo ----

  // Rondas en las que este pedagogo tiene al menos una asignación — normalmente
  // será solo una a la vez, pero nada impide que el Admin lo asigne a dos
  // rondas al mismo tiempo (ej. en la transición de una ronda a la siguiente).
  async getMyRounds(pedagogoCedula: string): Promise<AffiliatePedagogyRound[]> {
    const assignments = await this.assignmentsRepository.find({ where: { pedagogoCedula } });
    const roundIds = [...new Set(assignments.map((a) => a.roundId))];
    if (roundIds.length === 0) return [];

    const rounds = await this.roundsRepository.findBy({ id: In(roundIds) });
    return rounds.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async getMyLeaders(pedagogoCedula: string, roundId: number): Promise<Leader[]> {
    const assignments = await this.assignmentsRepository.find({ where: { pedagogoCedula, roundId } });
    const leaderCedulas = assignments.map((a) => a.leaderCedula);
    if (leaderCedulas.length === 0) return [];

    return this.leadersRepository.find({
      where: { personCedula: In(leaderCedulas) },
      relations: ['person'],
      order: { person: { firstName: 'ASC', lastName: 'ASC' } },
    });
  }

  // Verifica que este líder esté asignado a este pedagogo EN esta ronda — sin
  // esto, cualquier pedagogo podría subir fotos de afiliados de cualquier
  // líder con solo saber su cédula, o ver el avance de una ronda ajena.
  async assertPedagogoCanAccessLeaderInRound(pedagogoCedula: string, roundId: number, leaderCedula: string): Promise<void> {
    const assigned = await this.assignmentsRepository.existsBy({ pedagogoCedula, roundId, leaderCedula });
    if (!assigned) {
      throw new ForbiddenException('Ese líder no está asignado a ti en esta ronda');
    }
  }

  // Afiliados de un líder, con si ya tienen foto EN ESTA RONDA — nunca se
  // mezcla con el estado de otras rondas, es justamente el "control total" que
  // pidió Jorge: un pedagogo en la Ronda 2 arranca en blanco para cada afiliado,
  // sin ver nada de lo que se hizo en la Ronda 1.
  async getAffiliatesForLeader(leaderCedula: string, roundId: number): Promise<
    Array<{ personCedula: string; person: { firstName: string; lastName: string }; hasPhoto: boolean; photoUrl: string | null; uploadedAt: Date | null }>
  > {
    const affiliates = await this.affiliatesRepository.find({
      where: { leaderCedula },
      relations: ['person'],
      order: { person: { firstName: 'ASC', lastName: 'ASC' } },
    });
    if (affiliates.length === 0) return [];

    const cedulas = affiliates.map((a) => a.personCedula);
    const photos = await this.photosRepository.find({ where: { roundId, affiliateCedula: In(cedulas) } });
    const photoByCedula = new Map(photos.map((p) => [p.affiliateCedula, p]));

    return affiliates.map((a) => {
      const photo = photoByCedula.get(a.personCedula);
      return {
        personCedula: a.personCedula,
        person: { firstName: a.person.firstName, lastName: a.person.lastName },
        hasPhoto: !!photo,
        photoUrl: photo ? photoUrl(photo.photoPath) : null,
        uploadedAt: photo?.uploadedAt ?? null,
      };
    });
  }

  // GET .../upload-signature — mismo patrón que affiliates.controller.ts y
  // pedagogy.service.ts: permiso firmado y temporal para subir DIRECTO a
  // Cloudinary desde el navegador, sin pasar el archivo por este backend.
  async getUploadSignature(affiliateCedula: string, roundId: number, pedagogoCedula: string) {
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: affiliateCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    await this.assertPedagogoCanAccessLeaderInRound(pedagogoCedula, roundId, affiliate.leaderCedula);

    const timestamp = Math.round(Date.now() / 1000);
    const folder = 'eve-pedagogia-afiliados';
    const publicId = `afiliado_${affiliateCedula}_ronda${roundId}`;
    const type = 'authenticated';

    const signature = cloudinary.utils.api_sign_request(
      { timestamp, folder, public_id: publicId, type, overwrite: true },
      CLOUDINARY_API_SECRET,
    );

    return {
      signature,
      timestamp,
      folder,
      publicId,
      type,
      apiKey: CLOUDINARY_API_KEY,
      cloudName: CLOUDINARY_CLOUD_NAME,
    };
  }

  async savePhoto(affiliateCedula: string, roundId: number, photoPath: string, pedagogoCedula: string): Promise<{ saved: true }> {
    if (!photoPath) {
      throw new BadRequestException('Falta la ruta de la foto');
    }
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: affiliateCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    await this.assertPedagogoCanAccessLeaderInRound(pedagogoCedula, roundId, affiliate.leaderCedula);

    const existing = await this.photosRepository.findOneBy({ roundId, affiliateCedula });
    if (existing) {
      await this.photosRepository.update(existing.id, { photoPath, pedagogoCedula, leaderCedula: affiliate.leaderCedula });
    } else {
      const photo = this.photosRepository.create({
        roundId,
        affiliateCedula,
        leaderCedula: affiliate.leaderCedula,
        pedagogoCedula,
        photoPath,
      });
      await this.photosRepository.save(photo);
    }
    return { saved: true };
  }

  async getPhotoUrl(affiliateCedula: string, roundId: number, user: { role: string; personCedula: string }): Promise<{ url: string }> {
    const photo = await this.photosRepository.findOneBy({ roundId, affiliateCedula });
    if (!photo) {
      throw new NotFoundException('Esta ronda no tiene foto de este afiliado');
    }
    if (user.role === 'pedagogo_afiliados') {
      await this.assertPedagogoCanAccessLeaderInRound(user.personCedula, roundId, photo.leaderCedula);
    }
    return { url: photoUrl(photo.photoPath) };
  }

  // ---- Admin: historial completo de un afiliado, ronda por ronda ----

  async searchAffiliates(query: string): Promise<Array<{ personCedula: string; person: { firstName: string; lastName: string } }>> {
    const q = query.trim();
    if (!q) return [];

    const rows = await this.affiliatesRepository
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.person', 'p')
      .where('a."personCedula" ILIKE :q', { q: `%${q}%` })
      .orWhere(`(p."firstName" || ' ' || p."lastName") ILIKE :q`, { q: `%${q}%` })
      .orderBy('p."firstName"', 'ASC')
      .limit(SEARCH_LIMIT)
      .getMany();

    return rows.map((a) => ({ personCedula: a.personCedula, person: { firstName: a.person.firstName, lastName: a.person.lastName } }));
  }

  async getAffiliateHistory(
    affiliateCedula: string,
  ): Promise<Array<{ roundId: number; roundName: string; uploadedAt: Date; url: string }>> {
    const photos = await this.photosRepository.find({
      where: { affiliateCedula },
      relations: ['round'],
      order: { uploadedAt: 'ASC' },
    });

    return photos.map((p) => ({
      roundId: p.roundId,
      roundName: p.round?.name ?? `Ronda ${p.roundId}`,
      uploadedAt: p.uploadedAt,
      url: photoUrl(p.photoPath),
    }));
  }

  // ---- Admin: avance general, agrupado por Coordinador -> Líder -> Ronda ----
  //
  // Pensado para revisar TODO de un vistazo cuando hay muchos grupos a la vez
  // (a diferencia del Historial, que es afiliado por afiliado) — por eso son
  // solo conteos (no listas de afiliados), y se arma con un puñado de
  // consultas sin importar cuántos afiliados haya en total.
  async getProgress(): Promise<ProgressCoordinator[]> {
    const assignments = await this.assignmentsRepository.find({
      relations: ['round', 'pedagogo', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
      order: { createdAt: 'ASC' },
    });
    if (assignments.length === 0) return [];

    const leaderCedulas = [...new Set(assignments.map((a) => a.leaderCedula))];

    const totalsRaw = await this.affiliatesRepository
      .createQueryBuilder('a')
      .select('a."leaderCedula"', 'leaderCedula')
      .addSelect('COUNT(*)', 'count')
      .where('a."leaderCedula" IN (:...leaderCedulas)', { leaderCedulas })
      .groupBy('a."leaderCedula"')
      .getRawMany<{ leaderCedula: string; count: string }>();
    const totalByLeader = new Map(totalsRaw.map((r) => [r.leaderCedula, Number(r.count)]));

    const photoCountsRaw = await this.photosRepository
      .createQueryBuilder('p')
      .select('p."roundId"', 'roundId')
      .addSelect('p."leaderCedula"', 'leaderCedula')
      .addSelect('COUNT(*)', 'count')
      .where('p."leaderCedula" IN (:...leaderCedulas)', { leaderCedulas })
      .groupBy('p."roundId"')
      .addGroupBy('p."leaderCedula"')
      .getRawMany<{ roundId: number; leaderCedula: string; count: string }>();
    const photoCountByKey = new Map(photoCountsRaw.map((r) => [`${r.roundId}-${r.leaderCedula}`, Number(r.count)]));

    const coordinators = new Map<string, { coordinatorCedula: string; coordinatorName: string; leaders: Map<string, ProgressLeader> }>();

    for (const a of assignments) {
      const leader = a.leader;
      const coordCedula = leader?.coordinatorCedula ?? 'sin-coordinador';
      if (!coordinators.has(coordCedula)) {
        coordinators.set(coordCedula, {
          coordinatorCedula: coordCedula,
          coordinatorName: leader?.coordinator ? fullNameOf(leader.coordinator.person) : 'Sin coordinador',
          leaders: new Map(),
        });
      }
      const coordEntry = coordinators.get(coordCedula)!;

      if (!coordEntry.leaders.has(a.leaderCedula)) {
        coordEntry.leaders.set(a.leaderCedula, {
          leaderCedula: a.leaderCedula,
          leaderName: leader ? fullNameOf(leader.person) : a.leaderCedula,
          totalAffiliates: totalByLeader.get(a.leaderCedula) ?? 0,
          rounds: [],
        });
      }
      coordEntry.leaders.get(a.leaderCedula)!.rounds.push({
        roundId: a.roundId,
        roundName: a.round?.name ?? `Ronda ${a.roundId}`,
        pedagogoName: fullNameOf(a.pedagogo),
        withPhoto: photoCountByKey.get(`${a.roundId}-${a.leaderCedula}`) ?? 0,
      });
    }

    return Array.from(coordinators.values())
      .map((c) => ({ coordinatorCedula: c.coordinatorCedula, coordinatorName: c.coordinatorName, leaders: Array.from(c.leaders.values()) }))
      .sort((a, b) => a.coordinatorName.localeCompare(b.coordinatorName));
  }
}
