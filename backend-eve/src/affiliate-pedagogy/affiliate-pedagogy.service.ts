import { Injectable, Logger, Optional, OnModuleInit, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PedagogoLocation, pedagogoLocation } from '../pedagogy/pedagogo-location.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { photoThumbUrl, photoUploadTicket, photoViewUrl, roundPhotoKey } from '../storage/photo-storage.js';
import { AffiliatePedagogyRound } from './affiliate-pedagogy-round.entity.js';
import { AffiliatePedagogyAssignment } from './affiliate-pedagogy-assignment.entity.js';
import { AffiliatePedagogyPhoto } from './affiliate-pedagogy-photo.entity.js';
import { AffiliatePedagogyFlag } from './affiliate-pedagogy-flag.entity.js';
import { Affiliate, PedagogyFlagReason } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { User, PublicUser, publicUser } from '../users/user.entity.js';
import { AffiliateRemovalsService } from '../affiliates/affiliate-removals.service.js';
import { cleanIds } from '../shared/id-list.js';
import { fieldLeader, type FieldLeader } from '../people/field-people.js';
import { sumInParts } from '../shared/in-parts.js';
import { namedParams, numberedParams, personFieldCondition, personSearchCondition } from '../people/person-search.js';

const FLAG_REASONS: PedagogyFlagReason[] = ['fallecio', 'no_vive_aqui', 'otro_compromiso', 'no_ubicado', 'otro'];

const SEARCH_LIMIT = 20;

function fullNameOf(person: { firstName: string; lastName: string } | null | undefined): string {
  if (!person) return '—';
  return `${person.firstName} ${person.lastName}`.trim();
}

// Una fila por asignación (ronda + líder, que es única — ver @Unique en la
// entidad) — plana a propósito: el frontend la agrupa como quiera (por
// Coordinador o por Pedagogo) sin pedir dos formas distintas al backend.
export interface ProgressRow {
  roundId: number;
  roundName: string;
  coordinatorCedula: string;
  coordinatorName: string;
  leaderCedula: string;
  leaderName: string;
  pedagogoCedula: string;
  pedagogoName: string;
  totalAffiliates: number;
  withPhoto: number;
}

// "Sugerido": qué líderes conviene asignarle a un mismo Pedagogo porque la
// mayoría de sus afiliados quedan en el mismo barrio (le queda fácil moverse
// entre ellos) — es una AYUDA para decidir, no una asignación automática. El
// barrio es texto libre (viene del Excel, sin normalizar), así que esto
// busca por coincidencia parcial, no exacta.
// La ronda más nueva en la que ya está un líder — la vieja quedó cerrada.
export interface ClosedBy {
  roundId: number;
  roundName: string;
}

// Fotos de una ronda por Coordinador y Líder (el líder con el que se tomó
// cada foto), con quién las subió — para que el Admin elija a quién
// quitárselas viendo cuántas son.
export interface RoundPhotoGroup {
  coordinatorCedula: string | null;
  coordinatorName: string;
  photos: number;
  leaders: Array<{
    leaderCedula: string;
    leaderName: string;
    photos: number;
    pedagogos: Array<{ cedula: string; name: string; photos: number }>;
  }>;
}

// Una foto de un líder en una ronda, para escoger afiliado por afiliado.
export interface RoundLeaderPhoto {
  affiliateCedula: string;
  affiliateName: string;
  pedagogoCedula: string;
  pedagogoName: string;
  uploadedAt: Date;
  url: string;
  thumbUrl: string;
}

export interface NeighborhoodSuggestion {
  leaderCedula: string;
  leaderName: string;
  coordinatorCedula: string;
  coordinatorName: string;
  // El barrio (tal como está escrito) donde este líder tiene más afiliados
  // de los que coinciden con la búsqueda — la pantalla agrupa por él.
  neighborhood: string;
  matching: number;
  total: number;
  // En la ronda elegida: quién lo trabaja (null = nadie), o la ronda más
  // nueva en la que ya está (ahí no se le puede asignar en esta).
  pedagogo: { cedula: string; name: string } | null;
  closedBy: ClosedBy | null;
}

const SUGGESTION_LIMIT = 50;

// La marca «para eliminar» de otro Pedagogo no se reemplaza ni se quita: solo quien la puso (n.º 75)
export const FLAGGED_BY_OTHER = 'Otro pedagogo ya lo marcó para eliminar: solo quien lo marcó puede cambiar o quitar la marca';

// Lo más larga que puede ser la explicación de «Marcar para eliminar» (n.º 63)
export const FLAG_COMMENT_MAX = 500;

@Injectable()
export class AffiliatePedagogyService implements OnModuleInit {
  constructor(
    @InjectRepository(AffiliatePedagogyRound) private readonly roundsRepository: Repository<AffiliatePedagogyRound>,
    @InjectRepository(AffiliatePedagogyAssignment) private readonly assignmentsRepository: Repository<AffiliatePedagogyAssignment>,
    @InjectRepository(AffiliatePedagogyPhoto) private readonly photosRepository: Repository<AffiliatePedagogyPhoto>,
    @InjectRepository(AffiliatePedagogyFlag) private readonly flagsRepository: Repository<AffiliatePedagogyFlag>,
    @InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(AffiliateClaimAttempt) private readonly claimAttemptsRepository: Repository<AffiliateClaimAttempt>,
    @InjectRepository(Leader) private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @Optional() private readonly tenancy?: TenancyService,
    // El rastro de eliminados: si lo vuelven a digitar, el verificador y el Admin ven por qué se fue
    @Optional() private readonly removals?: AffiliateRemovalsService,
  ) {}

  // Rellena affiliate_pedagogy_flags con quien ya estuviera marcado ANTES de
  // que esta tabla existiera (esas marcas se guardaron solo en las columnas de
  // Affiliate, sin espejo — si se hubieran borrado antes de este arranque, ya
  // no hay nada que reconectar, pero para todo lo que SIGUE marcado ahora
  // mismo esto les arma el espejo que les faltaba). Se corre en cada arranque
  // — es barato (solo los marcados) e inofensivo repetirlo (upsert). Se hace
  // en cada campaña (al arrancar no hay ninguna activa).
  // Hallazgo n.º 166: si fallaba en una campaña (por ejemplo, una restaurada con una marca de un pedagogo que ya no
  // está), el servidor no arrancaba para ninguna. Ahora se salta esa campaña y queda en los registros.
  async onModuleInit(): Promise<void> {
    await this.tenancy?.forEachCampaign(async (campaign) => {
      try {
        await this.backfillFlagMirror();
      } catch (err) {
        new Logger('Pedagogía de afiliados').warn(
          `No se pudo rellenar el espejo de marcas de la campaña ${campaign.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
  }

  // Todo dentro de la base, en una sola consulta (n.º 63): antes traía a la memoria del servidor cada afiliado
  // marcado con su nota completa (con muchas notas largas, varios GB al arrancar). Solo escribe lo que falta o
  // cambió; los que no tienen quién los marcó, o cuya persona ya no está, se saltan (el espejo lo exige: su llave
  // foránea a persons; hallazgo n.º 166).
  private async backfillFlagMirror(): Promise<void> {
    await this.flagsRepository.manager.query(
      `INSERT INTO affiliate_pedagogy_flags ("affiliateCedula", reason, comment, "flaggedAt", "flaggedByCedula", "flaggedRoundId")
       SELECT a."personCedula", a."pedagogyFlagReason", a."pedagogyFlagComment", COALESCE(a."pedagogyFlaggedAt", now()),
              a."pedagogyFlaggedByCedula", a."pedagogyFlaggedRoundId"
         FROM affiliates a
        WHERE a."pedagogyFlagReason" IS NOT NULL AND a."pedagogyFlaggedByCedula" IS NOT NULL
          AND EXISTS (SELECT 1 FROM persons p WHERE p.cedula = a."pedagogyFlaggedByCedula")
       ON CONFLICT ("affiliateCedula") DO UPDATE
          SET reason = EXCLUDED.reason, comment = EXCLUDED.comment, "flaggedAt" = EXCLUDED."flaggedAt",
              "flaggedByCedula" = EXCLUDED."flaggedByCedula", "flaggedRoundId" = EXCLUDED."flaggedRoundId"
        WHERE (affiliate_pedagogy_flags.reason, affiliate_pedagogy_flags.comment, affiliate_pedagogy_flags."flaggedAt",
               affiliate_pedagogy_flags."flaggedByCedula", affiliate_pedagogy_flags."flaggedRoundId")
              IS DISTINCT FROM (EXCLUDED.reason, EXCLUDED.comment, EXCLUDED."flaggedAt", EXCLUDED."flaggedByCedula", EXCLUDED."flaggedRoundId")`,
    );
  }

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

  // Cambiarle el nombre a una ronda: no toca sus asignaciones ni sus fotos.
  async renameRound(id: number, name: string): Promise<AffiliatePedagogyRound> {
    if (!name || !name.trim()) {
      throw new BadRequestException('Falta el nombre de la ronda');
    }
    const round = await this.roundsRepository.findOneBy({ id });
    if (!round) {
      throw new NotFoundException('Ronda no encontrada');
    }
    round.name = name.trim();
    return this.roundsRepository.save(round);
  }

  // Cuántas asignaciones y fotos se perderían si se borra esta ronda, para
  // mostrarlo ANTES de confirmar (una ronda recién creada por error da 0 y 0).
  async previewDeleteRound(id: number): Promise<{ assignments: number; photos: number }> {
    const [assignments, photos] = await Promise.all([
      this.assignmentsRepository.count({ where: { roundId: id } }),
      this.photosRepository.count({ where: { roundId: id } }),
    ]);
    return { assignments, photos };
  }

  // Borra la ronda ENTERA — a diferencia de las notas/asignaciones de
  // Pedagogía de Líderes, una ronda de Afiliados no tiene un mecanismo de
  // "sobrevive y se reconecta sola": es la unidad completa, así que borrarla
  // se lleva sus asignaciones y fotos con ella (round tiene llave foránea real
  // desde ambas tablas, sin cascada — hay que borrarlas primero a mano).
  async deleteRound(id: number): Promise<{ assignments: number; photos: number }> {
    const round = await this.roundsRepository.findOneBy({ id });
    if (!round) {
      throw new NotFoundException('Ronda no encontrada');
    }
    const { assignments, photos } = await this.previewDeleteRound(id);
    await this.photosRepository.delete({ roundId: id });
    await this.assignmentsRepository.delete({ roundId: id });
    await this.roundsRepository.delete({ id });
    return { assignments, photos };
  }

  // ---- Admin: quitar fotos de una ronda (toda, o de unos coordinadores/líderes) ----

  async getRoundPhotoSummary(roundId: number): Promise<RoundPhotoGroup[]> {
    const counts: Array<{ leaderCedula: string; pedagogoCedula: string; firstName: string | null; lastName: string | null; count: string }> =
      await this.photosRepository.manager.query(
        `SELECT ph."leaderCedula" AS "leaderCedula", ph."pedagogoCedula" AS "pedagogoCedula",
                pp."firstName" AS "firstName", pp."lastName" AS "lastName", COUNT(*) AS count
           FROM affiliate_pedagogy_photos ph
           LEFT JOIN persons pp ON pp.cedula = ph."pedagogoCedula"
          WHERE ph."roundId" = $1
          GROUP BY ph."leaderCedula", ph."pedagogoCedula", pp."firstName", pp."lastName"`,
        [roundId],
      );
    if (counts.length === 0) return [];

    const leaders = await this.leadersRepository.find({
      where: { personCedula: In([...new Set(counts.map((c) => c.leaderCedula))]) },
      relations: ['person', 'coordinator', 'coordinator.person'],
    });
    const leaderByCedula = new Map(leaders.map((l) => [l.personCedula, l]));
    const byName = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });

    const groups = new Map<string, RoundPhotoGroup>();
    const leaderRows = new Map<string, RoundPhotoGroup['leaders'][number]>();
    for (const c of counts) {
      const n = Number(c.count);
      const leader = leaderByCedula.get(c.leaderCedula);
      // Un líder que ya no existe (se borró) igual tiene sus fotos: va aparte
      const coordinatorCedula = leader?.coordinatorCedula ?? null;
      const key = coordinatorCedula ?? '';
      let group = groups.get(key);
      if (!group) {
        group = {
          coordinatorCedula,
          coordinatorName: leader?.coordinator ? fullNameOf(leader.coordinator.person) : 'Sin coordinador',
          photos: 0,
          leaders: [],
        };
        groups.set(key, group);
      }
      let row = leaderRows.get(c.leaderCedula);
      if (!row) {
        row = { leaderCedula: c.leaderCedula, leaderName: leader ? fullNameOf(leader.person) : `CC ${c.leaderCedula}`, photos: 0, pedagogos: [] };
        leaderRows.set(c.leaderCedula, row);
        group.leaders.push(row);
      }
      const pedagogoName = c.firstName != null ? fullNameOf({ firstName: c.firstName, lastName: c.lastName ?? '' }) : `CC ${c.pedagogoCedula}`;
      row.pedagogos.push({ cedula: c.pedagogoCedula, name: pedagogoName, photos: n });
      row.photos += n;
      group.photos += n;
    }
    for (const g of groups.values()) {
      g.leaders.sort((a, b) => byName(a.leaderName, b.leaderName));
      for (const l of g.leaders) l.pedagogos.sort((a, b) => b.photos - a.photos || byName(a.name, b.name));
    }
    return [...groups.values()].sort((a, b) => (a.coordinatorCedula === null ? 1 : b.coordinatorCedula === null ? -1 : byName(a.coordinatorName, b.coordinatorName)));
  }

  // Las fotos de UN líder en la ronda, afiliado por afiliado y con quién las
  // subió — al desplegar el líder en Quitar fotos.
  async getRoundLeaderPhotos(roundId: number, leaderCedula: string): Promise<RoundLeaderPhoto[]> {
    const rows: Array<{
      affiliateCedula: string;
      firstName: string | null;
      lastName: string | null;
      pedagogoCedula: string;
      pedFirstName: string | null;
      pedLastName: string | null;
      uploadedAt: Date;
      photoPath: string;
    }> = await this.photosRepository.manager.query(
      `SELECT ph."affiliateCedula" AS "affiliateCedula", p."firstName" AS "firstName", p."lastName" AS "lastName",
              ph."pedagogoCedula" AS "pedagogoCedula", pp."firstName" AS "pedFirstName", pp."lastName" AS "pedLastName",
              ph."uploadedAt" AS "uploadedAt", ph."photoPath" AS "photoPath"
         FROM affiliate_pedagogy_photos ph
         LEFT JOIN persons p ON p.cedula = ph."affiliateCedula"
         LEFT JOIN persons pp ON pp.cedula = ph."pedagogoCedula"
        WHERE ph."roundId" = $1 AND ph."leaderCedula" = $2`,
      [roundId, leaderCedula],
    );
    if (rows.length === 0) return [];
    const nameOr = (first: string | null, last: string | null, cedula: string) =>
      first != null ? fullNameOf({ firstName: first, lastName: last ?? '' }) : `CC ${cedula}`;
    const photos = await Promise.all(
      rows.map(async (r) => ({
        affiliateCedula: r.affiliateCedula,
        affiliateName: nameOr(r.firstName, r.lastName, r.affiliateCedula),
        pedagogoCedula: r.pedagogoCedula,
        pedagogoName: nameOr(r.pedFirstName, r.pedLastName, r.pedagogoCedula),
        uploadedAt: r.uploadedAt,
        url: (await photoViewUrl(r.photoPath, r.uploadedAt)) ?? '',
        thumbUrl: (await photoThumbUrl(r.photoPath, r.uploadedAt)) ?? '',
      })),
    );
    return photos.sort((a, b) => a.affiliateName.localeCompare(b.affiliateName, 'es', { numeric: true, sensitivity: 'base' }));
  }

  // Quita las fotos de la ronda: todas (all), o las de los líderes de unos
  // Coordinadores, de unos Líderes y/o de unos Afiliados puntuales. No toca
  // las asignaciones: el Pedagogo sigue con sus líderes y esos afiliados
  // vuelven a quedar sin foto. Los archivos quedan en Amazon, así que un
  // respaldo los recupera.
  async removeRoundPhotos(
    roundId: number,
    scope: { all?: boolean; coordinatorCedulas?: string[]; leaderCedulas?: string[]; affiliateCedulas?: string[] },
  ): Promise<{ removed: number }> {
    const round = await this.roundsRepository.findOneBy({ id: roundId });
    if (!round) {
      throw new NotFoundException('Ronda no encontrada');
    }
    if (scope.all === true) {
      const result = await this.photosRepository.delete({ roundId });
      return { removed: result.affected ?? 0 };
    }
    const clean = (list?: string[]) => [...new Set((Array.isArray(list) ? list : []).map((c) => String(c).trim()).filter(Boolean))];
    const coordinatorCedulas = clean(scope.coordinatorCedulas);
    const leaderCedulas = new Set(clean(scope.leaderCedulas));
    if (coordinatorCedulas.length > 0) {
      const leaders = await this.leadersRepository.find({ where: { coordinatorCedula: In(coordinatorCedulas) } });
      for (const l of leaders) leaderCedulas.add(l.personCedula);
    }
    const affiliateCedulas = clean(scope.affiliateCedulas);
    if (leaderCedulas.size === 0 && affiliateCedulas.length === 0) {
      throw new BadRequestException('Elige a quién quitarle las fotos');
    }
    let removed = 0;
    if (leaderCedulas.size > 0) {
      removed += (await this.photosRepository.delete({ roundId, leaderCedula: In([...leaderCedulas]) })).affected ?? 0;
    }
    if (affiliateCedulas.length > 0) {
      // Por partes: la lista puede pasar del tope de datos por consulta (ver in-parts.ts)
      removed += await sumInParts(affiliateCedulas, async (part) => (await this.photosRepository.delete({ roundId, affiliateCedula: In(part) }))?.affected);
    }
    return { removed };
  }

  // ---- Asignaciones Pedagogo <-> Líder, por ronda (Admin) ----

  async getPedagogos(): Promise<PublicUser[]> {
    return (await this.usersRepository.find({ where: { role: 'pedagogo_afiliados' }, relations: ['person'] })).map(publicUser);
  }

  // Pedagogos de Afiliados con ubicación conocida (mandada junto con su
  // heartbeat, ver useHeartbeat con withLocation) — para el mapa de "dónde
  // están" del Admin. Mismo patrón que PedagogyService.getPedagogoLocations,
  // pero para este otro rol — trae lastSeenAt de una vez (ya viene en el User
  // completo) para que el mapa pueda mostrar en línea/desconectado sin pedir
  // nada aparte.
  async getPedagogoLocations(): Promise<PedagogoLocation[]> {
    const rows = await this.usersRepository
      .createQueryBuilder('u')
      .innerJoinAndSelect('u.person', 'p')
      .where('u.role = :role', { role: 'pedagogo_afiliados' })
      .andWhere('u.lat IS NOT NULL')
      .getMany();
    // Solo lo del mapa, nunca la cuenta entera (hallazgo n.º 34)
    return rows.map(pedagogoLocation);
  }

  // Cada asignación trae closedBy: la ronda más nueva en la que ya está ese
  // líder, si la hay — ahí esta ronda quedó cerrada para él (ver
  // getMaxRoundIdByLeader) y el Admin tiene que verlo, no adivinarlo.
  async getAssignments(roundId: number): Promise<Array<AffiliatePedagogyAssignment & { closedBy: ClosedBy | null }>> {
    const assignments = await this.assignmentsRepository.find({
      where: { roundId },
      relations: ['pedagogo', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
      order: { createdAt: 'DESC' },
    });
    if (assignments.length === 0) return [];
    const newer = await this.getNewerRounds(assignments.map((a) => a.leaderCedula), roundId);
    return assignments.map((a) => Object.assign(a, { closedBy: newer.get(a.leaderCedula) ?? null }));
  }

  // Líderes (de la lista) que ya están en una ronda más nueva que roundId,
  // con esa ronda — para ellos roundId quedó cerrada.
  private async getNewerRounds(leaderCedulas: string[], roundId: number): Promise<Map<string, ClosedBy>> {
    const maxByLeader = await this.getMaxRoundIdByLeader(leaderCedulas);
    const newer = [...maxByLeader].filter(([, maxRoundId]) => maxRoundId > roundId);
    if (newer.length === 0) return new Map();
    const rounds = await this.roundsRepository.findBy({ id: In([...new Set(newer.map(([, id]) => id))]) });
    const nameById = new Map(rounds.map((r) => [r.id, r.name]));
    return new Map(newer.map(([cedula, id]) => [cedula, { roundId: id, roundName: nameById.get(id) ?? `Ronda ${id}` }]));
  }

  async assign(roundId: number, pedagogoCedula: string, leaderCedula: string): Promise<AffiliatePedagogyAssignment> {
    if (!roundId || !pedagogoCedula || !leaderCedula) {
      throw new BadRequestException('Falta la ronda, el pedagogo o el líder');
    }
    const exists = await this.assignmentsRepository.existsBy({ roundId, leaderCedula });
    if (exists) {
      throw new BadRequestException('Ese líder ya está asignado a un pedagogo en esta ronda');
    }
    // Asignarlo en una ronda ya superada no serviría de nada: el pedagogo no
    // lo vería (la ronda vieja queda cerrada). Mejor decirlo aquí.
    const newer = (await this.getNewerRounds([leaderCedula], roundId)).get(leaderCedula);
    if (newer) {
      throw new BadRequestException(
        `Ese líder ya está en «${newer.roundName}», que es más nueva: esta ronda quedó cerrada para él y el pedagogo no lo vería. ` +
          `Si quieres que lo trabajen aquí, quítalo primero de «${newer.roundName}».`,
      );
    }
    const assignment = this.assignmentsRepository.create({ roundId, pedagogoCedula, leaderCedula });
    return this.assignmentsRepository.save(assignment);
  }

  async unassign(id: number): Promise<{ deleted: boolean }> {
    const result = await this.assignmentsRepository.delete(id);
    return { deleted: (result.affected ?? 0) > 0 };
  }

  // Quitar varias de una vez: llegan los ids exactos que se marcaron en
  // pantalla. Las fotos y notas ya hechas no se tocan (van por líder y ronda).
  async unassignMany(ids: unknown): Promise<{ removed: number }> {
    const clean = cleanIds(ids);
    if (clean.length === 0) throw new BadRequestException('No hay asignaciones para quitar');
    const result = await this.assignmentsRepository.delete({ id: In(clean) });
    return { removed: result.affected ?? 0 };
  }

  // Asigna VARIOS líderes de una sola vez a un mismo Pedagogo, en una ronda —
  // para "todos los líderes de este Coordinador", en vez de uno por uno con
  // el buscador. Los que ya estuvieran asignados en esta ronda se saltan en
  // silencio (no revienta el lote completo por uno solo ya asignado).
  // Los que ya están en una ronda más nueva también se saltan (closed): en
  // esta ronda quedarían cerrados — mismo motivo que en assign().
  async bulkAssign(
    roundId: number,
    pedagogoCedula: string,
    leaderCedulas: string[],
  ): Promise<{ assigned: number; skipped: number; closed: number }> {
    if (!roundId || !pedagogoCedula || !leaderCedulas || leaderCedulas.length === 0) {
      throw new BadRequestException('Falta la ronda, el pedagogo o los líderes');
    }

    const existing = await this.assignmentsRepository.find({ where: { roundId, leaderCedula: In(leaderCedulas) } });
    const alreadyAssigned = new Set(existing.map((a) => a.leaderCedula));
    const newer = await this.getNewerRounds(leaderCedulas, roundId);
    const closed = leaderCedulas.filter((cedula) => !alreadyAssigned.has(cedula) && newer.has(cedula)).length;
    const toCreate = leaderCedulas.filter((cedula) => !alreadyAssigned.has(cedula) && !newer.has(cedula));

    if (toCreate.length > 0) {
      const rows = toCreate.map((leaderCedula) => this.assignmentsRepository.create({ roundId, pedagogoCedula, leaderCedula }));
      await this.assignmentsRepository.save(rows);
    }

    return { assigned: toCreate.length, skipped: leaderCedulas.length - toCreate.length, closed };
  }

  // ---- Panel del Pedagogo ----

  // Rondas en las que este pedagogo tiene al menos una asignación — normalmente
  // será solo una a la vez, pero nada impide que el Admin lo asigne a dos
  // rondas al mismo tiempo (ej. en la transición de una ronda a la siguiente).
  // Con cuántos de sus líderes puede trabajar en cada una (openLeaders) y
  // cuántos ya pasaron a una ronda más nueva (closedLeaders) — así el panel
  // explica una ronda "vacía" en vez de mostrarla en blanco.
  async getMyRounds(pedagogoCedula: string): Promise<Array<AffiliatePedagogyRound & { openLeaders: number; closedLeaders: number }>> {
    const assignments = await this.assignmentsRepository.find({ where: { pedagogoCedula } });
    if (assignments.length === 0) return [];

    const maxRoundIdByLeader = await this.getMaxRoundIdByLeader([...new Set(assignments.map((a) => a.leaderCedula))]);
    const counts = new Map<number, { openLeaders: number; closedLeaders: number }>();
    for (const a of assignments) {
      const c = counts.get(a.roundId) ?? { openLeaders: 0, closedLeaders: 0 };
      if ((maxRoundIdByLeader.get(a.leaderCedula) ?? a.roundId) > a.roundId) c.closedLeaders++;
      else c.openLeaders++;
      counts.set(a.roundId, c);
    }

    const rounds = await this.roundsRepository.findBy({ id: In([...counts.keys()]) });
    return rounds
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((r) => Object.assign(r, counts.get(r.id) ?? { openLeaders: 0, closedLeaders: 0 }));
  }

  // Para cada líder, la ronda más nueva en la que tiene CUALQUIER asignación
  // (sin importar el pedagogo) — los ids de ronda son un serial autoincremental,
  // así que "más grande" siempre es "más reciente". Sirve para bloquear una
  // ronda vieja de un líder ya movido a una ronda más nueva: nadie debe poder
  // entrar ahí a copiar o manipular lo que ya se hizo.
  private async getMaxRoundIdByLeader(leaderCedulas: string[]): Promise<Map<string, number>> {
    const assignments = await this.assignmentsRepository.find({ where: { leaderCedula: In(leaderCedulas) } });
    const maxByLeader = new Map<string, number>();
    for (const a of assignments) {
      maxByLeader.set(a.leaderCedula, Math.max(maxByLeader.get(a.leaderCedula) ?? 0, a.roundId));
    }
    return maxByLeader;
  }

  // Solo lo que usa su pantalla (ver field-people.ts; n.º 182)
  async getMyLeaders(pedagogoCedula: string, roundId: number): Promise<FieldLeader[]> {
    const assignments = await this.assignmentsRepository.find({ where: { pedagogoCedula, roundId } });
    const leaderCedulas = assignments.map((a) => a.leaderCedula);
    if (leaderCedulas.length === 0) return [];

    // Un líder ya movido a una ronda más nueva ni aparece en esta ronda vieja.
    const maxRoundIdByLeader = await this.getMaxRoundIdByLeader(leaderCedulas);
    const visibleLeaderCedulas = leaderCedulas.filter((cedula) => (maxRoundIdByLeader.get(cedula) ?? roundId) <= roundId);
    if (visibleLeaderCedulas.length === 0) return [];

    const leaders = await this.leadersRepository.find({
      where: { personCedula: In(visibleLeaderCedulas) },
      relations: ['person', 'coordinator', 'coordinator.person'],
    });
    // Ordenado en memoria (no con `order` de TypeORM sobre relaciones anidadas
    // con el mismo nombre de propiedad "person" en dos niveles — eso traía mal
    // el nombre del coordinador en el front) — el volumen es chico (líderes de
    // un solo pedagogo), así que no pesa nada.
    return leaders
      .sort((a, b) => {
        const coordCompare = fullNameOf(a.coordinator?.person).localeCompare(fullNameOf(b.coordinator?.person));
        return coordCompare !== 0 ? coordCompare : fullNameOf(a.person).localeCompare(fullNameOf(b.person));
      })
      .map((l) => fieldLeader(l));
  }

  // Verifica que este líder esté asignado a este pedagogo EN esta ronda — sin
  // esto, cualquier pedagogo podría subir fotos de afiliados de cualquier
  // líder con solo saber su cédula, o ver el avance de una ronda ajena. También
  // bloquea una ronda ya superada por una más nueva del mismo líder (ver
  // getMaxRoundIdByLeader) para que nadie pueda tocar una ronda vieja.
  async assertPedagogoCanAccessLeaderInRound(pedagogoCedula: string, roundId: number, leaderCedula: string): Promise<void> {
    const assigned = await this.assignmentsRepository.existsBy({ pedagogoCedula, roundId, leaderCedula });
    if (!assigned) {
      throw new ForbiddenException('Ese líder no está asignado a ti en esta ronda');
    }
    const maxRoundId = (await this.getMaxRoundIdByLeader([leaderCedula])).get(leaderCedula) ?? roundId;
    if (roundId < maxRoundId) {
      throw new ForbiddenException('Este líder ya pasó a una ronda más nueva — esta ronda quedó bloqueada');
    }
  }

  // Afiliados de un líder, con si ya tienen foto EN ESTA RONDA — nunca se
  // mezcla con el estado de otras rondas, es justamente el "control total" que
  // pidió Jorge: un pedagogo en la Ronda 2 arranca en blanco para cada afiliado,
  // sin ver nada de lo que se hizo en la Ronda 1.
  // uploadedByName/uploadedByOther: quién subió la foto — si el Admin cambió de
  // Pedagogo a mitad de ronda, el nuevo ve las fotos del anterior, sabe que no
  // son suyas y que no las puede tocar (ver assertNotSomeoneElsesPhoto).
  // Con su dirección, barrio y celular: el Pedagogo va casa por casa y a veces
  // tiene que llamar antes para encontrarlo (null si no lo tiene).
  async getAffiliatesForLeader(leaderCedula: string, roundId: number, viewerCedula?: string): Promise<
    Array<{
      personCedula: string;
      person: { firstName: string; lastName: string; phone: string | null; address: string | null; neighborhood: string | null };
      hasPhoto: boolean;
      photoUrl: string | null;
      thumbUrl: string | null;
      uploadedAt: Date | null;
      uploadedByName: string | null;
      uploadedByOther: boolean;
      flagReason: PedagogyFlagReason | null;
      flagComment: string | null;
    }>
  > {
    const affiliates = await this.affiliatesRepository.find({
      where: { leaderCedula },
      relations: ['person'],
      order: { person: { firstName: 'ASC', lastName: 'ASC' } },
    });
    if (affiliates.length === 0) return [];

    const cedulas = affiliates.map((a) => a.personCedula);
    const photos = await this.photosRepository.find({ where: { roundId, affiliateCedula: In(cedulas) }, relations: ['pedagogo'] });
    const photoByCedula = new Map(photos.map((p) => [p.affiliateCedula, p]));

    return Promise.all(
      affiliates.map(async (a) => {
        const photo = photoByCedula.get(a.personCedula);
        return {
          personCedula: a.personCedula,
          person: {
            firstName: a.person.firstName,
            lastName: a.person.lastName,
            phone: a.person.phone || null,
            address: a.person.address || null,
            neighborhood: a.person.neighborhood || null,
          },
          hasPhoto: !!photo,
          photoUrl: photo ? await photoViewUrl(photo.photoPath, photo.uploadedAt) : null,
          thumbUrl: photo ? await photoThumbUrl(photo.photoPath, photo.uploadedAt) : null,
          uploadedAt: photo?.uploadedAt ?? null,
          uploadedByName: photo ? fullNameOf(photo.pedagogo) : null,
          uploadedByOther: !!photo && photo.pedagogoCedula !== viewerCedula,
          flagReason: a.pedagogyFlagReason,
          flagComment: a.pedagogyFlagComment,
        };
      }),
    );
  }

  // ---- Marcar/desmarcar "para eliminar" (Pedagogo, en campo) ----
  //
  // NO borra nada — deja la marca para que el Admin la revise y la descargue
  // en Excel (ver getFlaggedAffiliates). La eliminación real la hace Jorge a
  // mano en su Excel de carga de afiliados, fuera de la app.
  async flagAffiliate(
    affiliateCedula: string,
    roundId: number,
    pedagogoCedula: string,
    reason: PedagogyFlagReason,
    comment: string | null,
  ): Promise<{ flagged: true }> {
    if (!FLAG_REASONS.includes(reason)) {
      throw new BadRequestException('Motivo inválido');
    }
    // Con tope (n.º 63): sin él, cada nota podía ser de varios MB
    const trimmedComment = typeof comment === 'string' ? comment.trim() || null : null;
    if (trimmedComment && trimmedComment.length > FLAG_COMMENT_MAX) {
      throw new BadRequestException(`La explicación puede tener hasta ${FLAG_COMMENT_MAX} letras (tiene ${trimmedComment.length}).`);
    }
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: affiliateCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    await this.assertPedagogoCanAccessLeaderInRound(pedagogoCedula, roundId, affiliate.leaderCedula);
    if (affiliate.pedagogyFlaggedByCedula && affiliate.pedagogyFlaggedByCedula !== pedagogoCedula) {
      throw new ForbiddenException(FLAGGED_BY_OTHER);
    }

    const hasPhotoThisRound = await this.photosRepository.existsBy({ roundId, affiliateCedula });
    if (hasPhotoThisRound) {
      throw new BadRequestException('Ya tiene foto en esta ronda — no se puede marcar para eliminar');
    }

    const flaggedAt = new Date();
    // Solo si no tiene marca o es la suya, en el mismo guardado: si otro lo marcó mientras tanto, no se pisa
    const saved = await this.affiliatesRepository.update(
      [
        { personCedula: affiliateCedula, pedagogyFlaggedByCedula: IsNull() },
        { personCedula: affiliateCedula, pedagogyFlaggedByCedula: pedagogoCedula },
      ],
      {
        pedagogyFlagReason: reason,
        pedagogyFlagComment: trimmedComment,
        pedagogyFlaggedAt: flaggedAt,
        pedagogyFlaggedByCedula: pedagogoCedula,
        pedagogyFlaggedRoundId: roundId,
      },
    );
    if (!saved.affected) throw new ForbiddenException(FLAGGED_BY_OTHER);
    // Espejo en affiliate_pedagogy_flags (ver esa entidad) — sobrevive si el
    // Afiliado se borra, para que la marca se reconecte sola si esa cédula se
    // vuelve a subir (AffiliatesService.reconnectPedagogyFlags).
    await this.flagsRepository.upsert(
      { affiliateCedula, reason, comment: trimmedComment, flaggedAt, flaggedByCedula: pedagogoCedula, flaggedRoundId: roundId },
      ['affiliateCedula'],
    );
    return { flagged: true };
  }

  // El mismo Pedagogo puede deshacer su propia marca (un toque sin querer, se
  // arrepintió, etc.) — nadie más puede desmarcar desde el panel de campo.
  async unflagAffiliate(affiliateCedula: string, pedagogoCedula: string): Promise<{ unflagged: true }> {
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: affiliateCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    if (affiliate.pedagogyFlaggedByCedula !== pedagogoCedula) {
      throw new ForbiddenException('Solo el Pedagogo que lo marcó puede desmarcarlo');
    }
    await this.clearFlag(affiliateCedula, pedagogoCedula);
    return { unflagged: true };
  }

  // by: solo si la marca es de ese Pedagogo (al desmarcar); sin él, la que haya (al subir la foto, etc.)
  private async clearFlag(affiliateCedula: string, by?: string): Promise<void> {
    const cleared = await this.affiliatesRepository.update(
      by ? { personCedula: affiliateCedula, pedagogyFlaggedByCedula: by } : affiliateCedula,
      {
        pedagogyFlagReason: null,
        pedagogyFlagComment: null,
        pedagogyFlaggedAt: null,
        pedagogyFlaggedByCedula: null,
        pedagogyFlaggedRoundId: null,
      },
    );
    if (by && !cleared.affected) throw new ForbiddenException('Solo el Pedagogo que lo marcó puede desmarcarlo');
    // Se quita también el espejo — si no, una futura reconexión (ver
    // flagAffiliate) resucitaría una marca que ya se había quitado a propósito.
    await this.flagsRepository.delete(by ? { affiliateCedula, flaggedByCedula: by } : { affiliateCedula });
  }

  // ---- Admin: la lista de "marcados para eliminar" (filtrable) ----
  //
  // Fila plana Afiliado-Líder-Coordinador-Pedagogo-Motivo, para que el Admin
  // la vea en pantalla, la filtre como quiera y la descargue en Excel — la
  // usa como referencia para quitar a esa gente de su Excel de carga.
  async getFlaggedAffiliates(filters: {
    roundId?: number;
    leaderCedula?: string;
    coordinatorCedula?: string;
    pedagogoCedula?: string;
  }): Promise<
    Array<{
      personCedula: string;
      firstName: string;
      lastName: string;
      leaderCedula: string;
      leaderName: string;
      coordinatorCedula: string;
      coordinatorName: string;
      reason: PedagogyFlagReason;
      comment: string | null;
      flaggedAt: Date;
      flaggedByCedula: string;
      flaggedByName: string;
      roundId: number | null;
      roundName: string;
    }>
  > {
    const qb = this.affiliatesRepository
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.person', 'p')
      .innerJoinAndSelect('a.leader', 'leader')
      .innerJoinAndSelect('leader.person', 'leaderPerson')
      .leftJoinAndSelect('leader.coordinator', 'coordinator')
      .leftJoinAndSelect('coordinator.person', 'coordinatorPerson')
      .where('a."pedagogyFlagReason" IS NOT NULL');

    if (filters.roundId) qb.andWhere('a."pedagogyFlaggedRoundId" = :roundId', { roundId: filters.roundId });
    if (filters.leaderCedula) qb.andWhere('a."leaderCedula" = :leaderCedula', { leaderCedula: filters.leaderCedula });
    if (filters.coordinatorCedula) qb.andWhere('leader."coordinatorCedula" = :coordinatorCedula', { coordinatorCedula: filters.coordinatorCedula });
    // Quién lo marcó ES, por construcción, el Pedagogo asignado a ese líder en
    // esa ronda (assertPedagogoCanAccessLeaderInRound lo exige) — así que
    // filtrar por esto es exactamente "el territorio de tal Pedagogo".
    if (filters.pedagogoCedula) qb.andWhere('a."pedagogyFlaggedByCedula" = :pedagogoCedula', { pedagogoCedula: filters.pedagogoCedula });

    const affiliates = await qb.orderBy('a."pedagogyFlaggedAt"', 'DESC').getMany();
    if (affiliates.length === 0) return [];

    const pedagogoCedulas = [...new Set(affiliates.map((a) => a.pedagogyFlaggedByCedula).filter((c): c is string => !!c))];
    const roundIds = [...new Set(affiliates.map((a) => a.pedagogyFlaggedRoundId).filter((id): id is number => id != null))];
    const [pedagogos, rounds] = await Promise.all([
      pedagogoCedulas.length > 0 ? this.usersRepository.find({ where: { personCedula: In(pedagogoCedulas) }, relations: ['person'] }) : [],
      roundIds.length > 0 ? this.roundsRepository.findBy({ id: In(roundIds) }) : [],
    ]);
    const pedagogoByCedula = new Map(pedagogos.map((u) => [u.personCedula, u]));
    const roundById = new Map(rounds.map((r) => [r.id, r]));

    return affiliates.map((a) => ({
      personCedula: a.personCedula,
      firstName: a.person.firstName,
      lastName: a.person.lastName,
      leaderCedula: a.leaderCedula,
      leaderName: fullNameOf(a.leader?.person),
      coordinatorCedula: a.leader?.coordinatorCedula ?? '',
      coordinatorName: a.leader?.coordinator ? fullNameOf(a.leader.coordinator.person) : 'Sin coordinador',
      reason: a.pedagogyFlagReason as PedagogyFlagReason,
      comment: a.pedagogyFlagComment,
      flaggedAt: a.pedagogyFlaggedAt as Date,
      flaggedByCedula: a.pedagogyFlaggedByCedula ?? '',
      flaggedByName: a.pedagogyFlaggedByCedula ? fullNameOf(pedagogoByCedula.get(a.pedagogyFlaggedByCedula)?.person) : '—',
      roundId: a.pedagogyFlaggedRoundId,
      roundName: a.pedagogyFlaggedRoundId != null ? roundById.get(a.pedagogyFlaggedRoundId)?.name ?? `Ronda ${a.pedagogyFlaggedRoundId}` : '—',
    }));
  }

  // Admin: quita la marca sin borrar a nadie — "no, a este no lo voy a
  // eliminar" — para que no se quede para siempre en la lista de marcados.
  async adminClearFlag(affiliateCedula: string): Promise<{ cleared: true }> {
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: affiliateCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    await this.clearFlag(affiliateCedula);
    return { cleared: true };
  }

  // El Admin descarga la lista de marcados (getFlaggedAffiliates), decide a
  // quién SÍ quiere eliminar dejándolo en ese mismo Excel (y quita del
  // archivo a quien no), y lo vuelve a subir: quien SIGUE en el archivo se
  // borra; a quien el Admin quitó del archivo no se le toca nada — sigue como
  // sugerencia pendiente para la próxima vez. Mismos filtros que la lista que
  // se descargó, para no comparar contra marcados de otro pedagogo/ronda que
  // no tienen nada que ver con lo que el Admin estaba revisando.
  async confirmDeletions(
    filters: { roundId?: number; leaderCedula?: string; coordinatorCedula?: string; pedagogoCedula?: string },
    uploadedCedulas: string[],
    removedByName = 'Admin',
  ): Promise<{
    deleted: Array<{ personCedula: string; name: string }>;
    stillPending: Array<{ personCedula: string; name: string }>;
  }> {
    const flagged = await this.getFlaggedAffiliates(filters);
    const uploadedSet = new Set(uploadedCedulas);

    const toDelete = flagged.filter((f) => uploadedSet.has(f.personCedula));
    const stillPending = flagged.filter((f) => !uploadedSet.has(f.personCedula));

    // El rastro, con el motivo y la ronda de la marca y quién la puso
    await this.removals?.record(
      toDelete.map((f) => f.personCedula),
      'pedagogia',
      removedByName,
      {},
      new Map(
        toDelete.map((f) => [
          f.personCedula,
          { reason: f.reason, reasonNote: f.comment, roundName: f.roundName || null, flaggedByName: f.flaggedByName || null },
        ]),
      ),
    );
    for (const f of toDelete) {
      // Mismo rastro que deja AffiliatesService.remove() para una sola cédula.
      await this.claimAttemptsRepository.delete({ personCedula: f.personCedula });
      await this.affiliatesRepository.delete({ personCedula: f.personCedula });
    }

    return {
      deleted: toDelete.map((f) => ({ personCedula: f.personCedula, name: `${f.firstName} ${f.lastName}`.trim() })),
      stillPending: stillPending.map((f) => ({ personCedula: f.personCedula, name: `${f.firstName} ${f.lastName}`.trim() })),
    };
  }

  // La foto de un afiliado en una ronda que subió OTRO Pedagogo queda
  // bloqueada para el de hoy: no la puede quitar ni reemplazar — solo el Admin
  // la quita (Historial, o Rondas › Quitar fotos). Así el Admin tiene el
  // control de lo que ya se subió. Las suyas sí las puede corregir.
  private async assertNotSomeoneElsesPhoto(affiliateCedula: string, roundId: number, pedagogoCedula: string): Promise<AffiliatePedagogyPhoto | null> {
    const photo = await this.photosRepository.findOne({ where: { roundId, affiliateCedula }, relations: ['pedagogo'] });
    if (photo && photo.pedagogoCedula !== pedagogoCedula) {
      throw new ForbiddenException(`Esta foto la subió ${fullNameOf(photo.pedagogo)} — solo el Admin puede quitarla o cambiarla`);
    }
    return photo;
  }

  // GET .../upload-signature — mismo patrón que affiliates.controller.ts y
  // pedagogy.service.ts: permiso firmado y temporal para subir DIRECTO a
  // Amazon desde el navegador, sin pasar el archivo por este backend.
  // c<campaña>/pedagogia-afiliados/ronda-<ronda>/<cédula>.jpg
  async getUploadSignature(affiliateCedula: string, roundId: number, pedagogoCedula: string) {
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: affiliateCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    await this.assertPedagogoCanAccessLeaderInRound(pedagogoCedula, roundId, affiliate.leaderCedula);
    // Antes de firmar: la subida reemplaza la foto de esta ronda
    await this.assertNotSomeoneElsesPhoto(affiliateCedula, roundId, pedagogoCedula);
    return photoUploadTicket(roundPhotoKey(roundId, affiliateCedula));
  }

  async savePhoto(affiliateCedula: string, roundId: number, photoPath: string, pedagogoCedula: string): Promise<{ saved: true }> {
    // Solo la llave de este afiliado en esta ronda (la del permiso)
    if (!photoPath || photoPath !== roundPhotoKey(roundId, affiliateCedula)) {
      throw new BadRequestException('Foto inválida');
    }
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: affiliateCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    await this.assertPedagogoCanAccessLeaderInRound(pedagogoCedula, roundId, affiliate.leaderCedula);

    if (affiliate.pedagogyFlagReason) {
      throw new BadRequestException('Está marcado para eliminar — no se le puede subir foto');
    }

    const existing = await this.assertNotSomeoneElsesPhoto(affiliateCedula, roundId, pedagogoCedula);
    if (existing) {
      // uploadedAt nuevo: cambia la dirección firmada (ver photoViewUrl), y es la fecha que se ve
      await this.photosRepository.update(existing.id, { photoPath, pedagogoCedula, leaderCedula: affiliate.leaderCedula, uploadedAt: new Date() });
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

  // Por si el Pedagogo se equivocó de persona al tomar la foto — la quita y la
  // fila vuelve a quedar en blanco en esta ronda, lista para tomarla de nuevo.
  // Solo la suya: si la subió otro Pedagogo (ej. el Admin le pasó el líder a
  // otro), solo el Admin la puede quitar (ver assertNotSomeoneElsesPhoto).
  async removePhoto(affiliateCedula: string, roundId: number, pedagogoCedula: string): Promise<{ removed: true }> {
    const photo = await this.photosRepository.findOneBy({ roundId, affiliateCedula });
    if (!photo) {
      throw new NotFoundException('No hay foto para quitar en esta ronda');
    }
    // Con el líder de hoy del afiliado: es en esa lista donde el Pedagogo ve
    // la foto (getAffiliatesForLeader). Si el afiliado ya no existe, el de la foto.
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: affiliateCedula });
    await this.assertPedagogoCanAccessLeaderInRound(pedagogoCedula, roundId, affiliate?.leaderCedula ?? photo.leaderCedula);
    await this.assertNotSomeoneElsesPhoto(affiliateCedula, roundId, pedagogoCedula);
    await this.photosRepository.delete(photo.id);
    return { removed: true };
  }

  async getPhotoUrl(affiliateCedula: string, roundId: number, user: { role: string; personCedula: string }): Promise<{ url: string }> {
    const photo = await this.photosRepository.findOneBy({ roundId, affiliateCedula });
    if (!photo) {
      throw new NotFoundException('Esta ronda no tiene foto de este afiliado');
    }
    if (user.role === 'pedagogo_afiliados') {
      await this.assertPedagogoCanAccessLeaderInRound(user.personCedula, roundId, photo.leaderCedula);
    }
    const url = await photoViewUrl(photo.photoPath, photo.uploadedAt);
    if (!url) {
      throw new NotFoundException('Esta ronda no tiene foto de este afiliado');
    }
    return { url };
  }

  // ---- Admin: historial completo de un afiliado, ronda por ronda ----

  async searchAffiliates(query: string): Promise<Array<{ personCedula: string; person: { firstName: string; lastName: string } }>> {
    const q = query.trim();
    if (!q) return [];

    // Palabra por palabra, con el índice (ver person-search.ts)
    const { add, params } = namedParams();
    const rows = await this.affiliatesRepository
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.person', 'p')
      .where(personSearchCondition('p', q, add) ?? 'false', params)
      .orderBy('p."firstName"', 'ASC')
      .limit(SEARCH_LIMIT)
      .getMany();

    return rows.map((a) => ({ personCedula: a.personCedula, person: { firstName: a.person.firstName, lastName: a.person.lastName } }));
  }

  // Info básica del afiliado + su foto de CADA ronda (con quién la tomó) — para
  // el chequeo rápido de "¿es la misma persona?" al revisar el Progreso.
  // `affiliate` puede salir null si la base se borró y todavía no se ha vuelto
  // a subir el Excel — el historial de fotos igual se muestra (sobrevive al
  // borrado por diseño), solo que sin los datos de contacto por ahora.
  async getAffiliateHistory(affiliateCedula: string): Promise<{
    affiliate: { personCedula: string; firstName: string; lastName: string; phone: string | null; address: string | null; municipality: string | null } | null;
    history: Array<{ roundId: number; roundName: string; pedagogoName: string; uploadedAt: Date; url: string; thumbUrl: string }>;
  }> {
    const [affiliate, photos] = await Promise.all([
      this.affiliatesRepository.findOne({ where: { personCedula: affiliateCedula }, relations: ['person'] }),
      this.photosRepository.find({ where: { affiliateCedula }, relations: ['round', 'pedagogo'], order: { uploadedAt: 'ASC' } }),
    ]);

    const history = await Promise.all(
      photos.map(async (p) => ({
        roundId: p.roundId,
        roundName: p.round?.name ?? `Ronda ${p.roundId}`,
        pedagogoName: fullNameOf(p.pedagogo),
        uploadedAt: p.uploadedAt,
        url: (await photoViewUrl(p.photoPath, p.uploadedAt)) ?? '',
        thumbUrl: (await photoThumbUrl(p.photoPath, p.uploadedAt)) ?? '',
      })),
    );
    return {
      affiliate: affiliate
        ? {
            personCedula: affiliate.personCedula,
            firstName: affiliate.person.firstName,
            lastName: affiliate.person.lastName,
            phone: affiliate.person.phone ?? null,
            address: affiliate.person.address ?? null,
            municipality: affiliate.person.municipality ?? null,
          }
        : null,
      history,
    };
  }

  // ---- Admin: avance general, una fila por asignación (ronda + líder) ----
  //
  // Pensado para revisar TODO de un vistazo cuando hay muchos grupos a la vez
  // (a diferencia del Historial, que es afiliado por afiliado) — por eso son
  // solo conteos (no listas de afiliados), y se arma con un puñado de
  // consultas sin importar cuántos afiliados haya en total. Plana a propósito
  // (ver ProgressRow) para que el frontend la agrupe por Coordinador o por
  // Pedagogo sin pedir dos endpoints distintos.
  async getProgress(): Promise<ProgressRow[]> {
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

    return assignments.map((a) => {
      const leader = a.leader;
      return {
        roundId: a.roundId,
        roundName: a.round?.name ?? `Ronda ${a.roundId}`,
        coordinatorCedula: leader?.coordinatorCedula ?? 'sin-coordinador',
        coordinatorName: leader?.coordinator ? fullNameOf(leader.coordinator.person) : 'Sin coordinador',
        leaderCedula: a.leaderCedula,
        leaderName: leader ? fullNameOf(leader.person) : a.leaderCedula,
        pedagogoCedula: a.pedagogoCedula,
        pedagogoName: fullNameOf(a.pedagogo),
        totalAffiliates: totalByLeader.get(a.leaderCedula) ?? 0,
        withPhoto: photoCountByKey.get(`${a.roundId}-${a.leaderCedula}`) ?? 0,
      };
    });
  }

  // ---- Admin: sugerido de asignación por barrio ----
  //
  // "Estos 5 líderes tienen la mayoría de sus afiliados en tal barrio" — para
  // decidir a mano a qué Pedagogo conviene agrupárselos (le queda cerca), sin
  // asignar nada automático. Cuenta cuántos afiliados de cada líder coinciden
  // con la búsqueda de barrio, y cuántos tiene en total, para ver de un
  // vistazo si ese líder es "casi todo de ese barrio" o solo una minoría.
  async suggestLeadersByNeighborhood(
    query: string,
    roundId: number | null = null,
  ): Promise<{ leaders: NeighborhoodSuggestion[]; more: boolean }> {
    const q = query.trim();
    if (!q) return { leaders: [], more: false };
    const params: string[] = [];

    // Por líder: cuántos de sus afiliados viven en un barrio que coincide,
    // en cuál de esos barrios tiene más, y cuántos afiliados tiene en total.
    const rows: Array<{ leaderCedula: string; neighborhood: string; matching: string; total: string }> =
      await this.affiliatesRepository.manager.query(
        `WITH m AS (
           SELECT a."leaderCedula", p.neighborhood, COUNT(*) AS n
             FROM affiliates a
             JOIN persons p ON p.cedula = a."personCedula"
            WHERE ${personFieldCondition('p', 'p.neighborhood', q, numberedParams(params))}
            GROUP BY a."leaderCedula", p.neighborhood
         ), t AS (
           SELECT "leaderCedula", SUM(n) AS matching,
                  (array_agg(neighborhood ORDER BY n DESC, neighborhood))[1] AS neighborhood
             FROM m
            GROUP BY "leaderCedula"
         )
         SELECT t."leaderCedula" AS "leaderCedula", t.neighborhood, t.matching,
                (SELECT COUNT(*) FROM affiliates a2 WHERE a2."leaderCedula" = t."leaderCedula") AS total
           FROM t
          ORDER BY t.matching DESC, t."leaderCedula"
          LIMIT ${SUGGESTION_LIMIT + 1}`,
        params,
      );
    const more = rows.length > SUGGESTION_LIMIT;
    const shown = rows.slice(0, SUGGESTION_LIMIT);
    if (shown.length === 0) return { leaders: [], more: false };

    const leaderCedulas = shown.map((r) => r.leaderCedula);
    const [leaders, assignments, newer] = await Promise.all([
      this.leadersRepository.find({
        where: { personCedula: In(leaderCedulas) },
        relations: ['person', 'coordinator', 'coordinator.person'],
      }),
      roundId ? this.assignmentsRepository.find({ where: { roundId, leaderCedula: In(leaderCedulas) }, relations: ['pedagogo'] }) : [],
      roundId ? this.getNewerRounds(leaderCedulas, roundId) : new Map<string, ClosedBy>(),
    ]);
    const leaderByCedula = new Map(leaders.map((l) => [l.personCedula, l]));
    const assignmentByLeader = new Map(assignments.map((a) => [a.leaderCedula, a]));

    return {
      more,
      leaders: shown.map((r) => {
        const leader = leaderByCedula.get(r.leaderCedula);
        const assignment = assignmentByLeader.get(r.leaderCedula);
        return {
          leaderCedula: r.leaderCedula,
          leaderName: leader ? fullNameOf(leader.person) : r.leaderCedula,
          coordinatorCedula: leader?.coordinatorCedula ?? '',
          coordinatorName: leader?.coordinator ? fullNameOf(leader.coordinator.person) : '—',
          neighborhood: r.neighborhood,
          matching: Number(r.matching),
          total: Number(r.total),
          pedagogo: assignment ? { cedula: assignment.pedagogoCedula, name: fullNameOf(assignment.pedagogo) } : null,
          closedBy: newer.get(r.leaderCedula) ?? null,
        };
      }),
    };
  }
}
