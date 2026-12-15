import { Injectable, BadRequestException, ConflictException, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { EntryOptions, enteredByColumns, entryHow, fillMissingPersonFields } from '../shared/entry-options.js';
import { MovementsService } from '../movements/movements.service.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { affiliatePhotoKey, approvedKeyFor, copyPhoto, deletePhoto, isS3Key } from '../storage/photo-storage.js';
import { reconnectAffiliatePhotos } from './affiliate-photo-reconnect.js';
import { Affiliate } from './affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { namedParams, personSearchCondition } from '../people/person-search.js';
import { Leader } from '../leaders/leader.entity.js';
import { AffiliateClaimAttempt } from './affiliate-claim-attempt.entity.js';
import { AffiliatePhotoReview } from './affiliate-photo-review.entity.js';
import { AffiliatePedagogyFlag } from '../affiliate-pedagogy/affiliate-pedagogy-flag.entity.js';
import { toNoIngresados, toIngresados, toClaimConflicts, NoIngresadoRow, IngresadoRow, ClaimConflictRow } from './affiliate-claims.js';
import { cleanEmail, normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';
import { municipalityValue } from '../shared/municipalities.js';
import { cleanAddress, cleanPhone } from '../shared/address-format.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { orderByFor, toLeaderCounts, COUNTS_BY_LEADER_SQL, type AffiliatePageQuery, type LeaderAffiliateCounts } from './affiliate-page.js';
import { toReviewDecision, toReviewRow, toReviewSummaryRow, type ReviewDecisionView } from './affiliate-review.js';
import {
  compactReport,
  REPORT_COLUMNS,
  REPORT_DATA_SQL,
  REPORT_SETS,
  reportSetSql,
  reportSql,
  toReportRow,
  type CompactReport,
  type ReportScope,
  type ReportSet,
} from './affiliate-report-data.js';
import { neighborhoodValue } from '../neighborhoods/neighborhood-registry.js';
import { findInParts, sumInParts } from '../shared/in-parts.js';
import { TurnLeft, Turns, TurnsBusy } from '../shared/turns.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { AffiliateRemovalsService } from './affiliate-removals.service.js';
import type { RemovalReason, RemovalSource } from './affiliate-removal.entity.js';
import { safeError } from '../shared/safe-error.js';

interface CreateAffiliateInput {
  cedula: string;
  firstName: string;
  lastName: string;
  phone?: string;
  phone2?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  birthDate?: string;
  sex?: string;
  leaderCedula: string;
}

interface UpdateAffiliateInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  phone2?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  birthDate?: string;
  sex?: string;
  leaderCedula?: string; // presente = transferir a otro líder
}

const BATCH_SIZE = 2000;

// Informes por coordinadores (punto 68): cuántos se arman a la vez en este servidor; los demás esperan su turno.
// Con la base grande, 2 a la vez no hacen esperar a los demás más de un momento (hallazgo n.º 24, punto 72).
// Hallazgo n.º 65: los turnos se reparten entre campañas, lo de quien ya se fue no se arma, y esperan como mucho 40 (10
// de una misma campaña: una pantalla pide de a 100 coordinadores, así que alcanza para una campaña de 1.000).
export const SCOPED_REPORT_TURNS = new Turns(2, { waiting: 40, perOwner: 10 });
export const SCOPED_REPORT_BUSY = 'Hay muchos informes armándose en este momento. Intenta de nuevo en unos segundos.';

// Lo que puede decidir el Admin o el Revisor sobre una foto — 'uploaded' es
// "volver a por validar".
export type ReviewDecision = 'approved' | 'rejected' | 'uploaded';
const REVIEW_DECISIONS: ReviewDecision[] = ['approved', 'rejected', 'uploaded'];

// Lo que ven los Líderes de sus afiliados (y el Coordinador en el panel de
// sus líderes) según Configuración: sin los que no están en el censo, y/o
// solo los que según el censo votan en el municipio elegido.
export function visibleToLeaders(
  a: Pick<Affiliate, 'crossStatus' | 'votingMunicipality'>,
  setting: Pick<SystemSetting, 'hideNotFoundFromLeaders' | 'leadersMunicipality'> | null,
): boolean {
  if (setting?.hideNotFoundFromLeaders && a.crossStatus === 'not_found') return false;
  if (setting?.leadersMunicipality && a.votingMunicipality !== setting.leadersMunicipality) return false;
  return true;
}

// «Los líderes solo ven nombre y cédula» (Configuración, ver SystemSetting):
// lo que le llega al Líder de cada afiliado. Lo justo para subir el volante:
// nombre, cédula y el estado de la foto. Nada de teléfono, dirección, barrio,
// ciudad, puesto, mesa, zona ni quién lo digitó.
// Lo que le dice el servidor al líder que pide algo que el botón le cierra (el mapa)
export const LEADERS_ONLY_NAME_MESSAGE = 'Por ahora el admin dejó que los líderes vean solo el nombre y la cédula de sus afiliados.';

export function nameAndCedulaOnly(a: Affiliate) {
  return {
    personCedula: a.personCedula,
    leaderCedula: a.leaderCedula,
    crossStatus: a.crossStatus,
    photoPath: a.photoPath,
    photoStatus: a.photoStatus,
    uploadedAt: a.uploadedAt,
    reviewedAt: a.reviewedAt,
    person: { cedula: a.person?.cedula ?? a.personCedula, firstName: a.person?.firstName, lastName: a.person?.lastName },
    // Para que la pantalla del Líder no muestre «Pendiente de cruce» donde iba el puesto
    nameOnly: true as const,
  };
}

@Injectable()
export class AffiliatesService {
  constructor(
    @InjectRepository(Affiliate)
    private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(Person)
    private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Leader)
    private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(AffiliateClaimAttempt)
    private readonly claimAttemptsRepository: Repository<AffiliateClaimAttempt>,
    @InjectRepository(SystemSetting)
    private readonly settingsRepository: Repository<SystemSetting>,
    @InjectRepository(AffiliatePhotoReview)
    private readonly photoReviewsRepository: Repository<AffiliatePhotoReview>,
    @InjectRepository(AffiliatePedagogyFlag)
    private readonly pedagogyFlagsRepository: Repository<AffiliatePedagogyFlag>,
    // El rastro de los eliminados (ver affiliate-removals.service.ts)
    @Optional() private readonly removals?: AffiliateRemovalsService,
    // «Movimientos» de la campaña (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
  ) {}

  // Reconecta por cédula la foto del volante (y su decisión de Revisión de
  // Fotos) de los afiliados recién creados: ver affiliate-photo-reconnect.ts.
  private async reconnectPhotos(cedulas: string[]): Promise<void> {
    await reconnectAffiliatePhotos((sql, params) => this.affiliatesRepository.manager.query(sql, params), cedulas);
  }

  // Reconecta la marca de "para eliminar" de Pedagogía de Afiliados — mismo
  // motivo que reconnectPhotos: affiliate_pedagogy_flags
  // sobrevive aunque el Afiliado se borre (uno por uno, "Borrar TODO", o por
  // cédula — ver SystemService), así que si esa cédula se vuelve a subir, la
  // marca se restaura sola en vez de nacer "sin marca". Volumen chico
  // (afiliados marcados son decenas, no miles), así que un UPDATE por fila
  // alcanza sin necesitar el mismo batching en SQL de arriba.
  private async reconnectPedagogyFlags(cedulas: string[]): Promise<void> {
    if (cedulas.length === 0) return;

    // Por partes: una carga grande trae más cédulas nuevas de las que caben en una consulta
    const flags = await findInParts(cedulas, (part) => this.pedagogyFlagsRepository.findBy({ affiliateCedula: In(part) }));
    for (const flag of flags) {
      await this.affiliatesRepository.update(
        { personCedula: flag.affiliateCedula },
        {
          pedagogyFlagReason: flag.reason,
          pedagogyFlagComment: flag.comment,
          pedagogyFlaggedAt: flag.flaggedAt,
          pedagogyFlaggedByCedula: flag.flaggedByCedula,
          pedagogyFlaggedRoundId: flag.flaggedRoundId,
        },
      );
    }
  }

  // Cuántas decisiones de Revisión de Fotos hay guardadas para el chequeo de
  // "¿es la misma persona?" al reconectar — para mostrarlo ANTES de confirmar
  // el borrado definitivo (ver Configuración).
  async previewDeleteAllPhotoReviews(): Promise<{ count: number }> {
    const count = await this.photoReviewsRepository.count();
    return { count };
  }

  // Borra DE VERDAD el historial de decisiones de Revisión de Fotos — a
  // diferencia de "Borrar TODO" (que las conserva a propósito, para poder
  // reconectar), esto sí las elimina para siempre. Después de esto, cualquier
  // foto que se reconecte queda pendiente de revisar de cero.
  async deleteAllPhotoReviews(): Promise<{ deleted: number }> {
    const count = await this.photoReviewsRepository.count();
    await this.photoReviewsRepository.createQueryBuilder().delete().from(AffiliatePhotoReview).execute();
    return { deleted: count };
  }

  // Mismo borrado definitivo de arriba, pero acotado a los afiliados de UN
  // líder puntual — se busca por el líder ACTUAL de cada afiliado (la tabla
  // de decisiones no guarda el líder, solo la cédula del afiliado).
  async previewDeletePhotoReviewsForLeader(leaderCedula: string): Promise<{ count: number }> {
    const count = await this.photoReviewsRepository
      .createQueryBuilder('r')
      .where(`r."affiliateCedula" IN (SELECT "personCedula" FROM affiliates WHERE "leaderCedula" = :leaderCedula)`, { leaderCedula })
      .getCount();
    return { count };
  }

  async deletePhotoReviewsForLeader(leaderCedula: string): Promise<{ deleted: number }> {
    const result = await this.photoReviewsRepository
      .createQueryBuilder()
      .delete()
      .from(AffiliatePhotoReview)
      .where(`"affiliateCedula" IN (SELECT "personCedula" FROM affiliates WHERE "leaderCedula" = :leaderCedula)`, { leaderCedula })
      .execute();
    return { deleted: result.affected ?? 0 };
  }

  // Igual, acotado a TODOS los afiliados de todos los líderes de UN coordinador.
  async previewDeletePhotoReviewsForCoordinator(coordinatorCedula: string): Promise<{ count: number }> {
    const count = await this.photoReviewsRepository
      .createQueryBuilder('r')
      .where(
        `r."affiliateCedula" IN (
           SELECT a."personCedula" FROM affiliates a
           INNER JOIN leaders l ON l."personCedula" = a."leaderCedula"
           WHERE l."coordinatorCedula" = :coordinatorCedula
         )`,
        { coordinatorCedula },
      )
      .getCount();
    return { count };
  }

  async deletePhotoReviewsForCoordinator(coordinatorCedula: string): Promise<{ deleted: number }> {
    const result = await this.photoReviewsRepository
      .createQueryBuilder()
      .delete()
      .from(AffiliatePhotoReview)
      .where(
        `"affiliateCedula" IN (
           SELECT a."personCedula" FROM affiliates a
           INNER JOIN leaders l ON l."personCedula" = a."leaderCedula"
           WHERE l."coordinatorCedula" = :coordinatorCedula
         )`,
        { coordinatorCedula },
      )
      .execute();
    return { deleted: result.affected ?? 0 };
  }

  // Organización › Afiliados por páginas (ver affiliate-page.ts). Devuelve la
  // página pedida, cuántos coinciden con el filtro y cuántos hay en total.
  async findPage(query: AffiliatePageQuery): Promise<{ rows: Affiliate[]; total: number; grandTotal: number }> {
    const qb = this.affiliatesRepository
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.person', 'p')
      .leftJoin('a.leader', 'l')
      .leftJoin('l.person', 'lp');

    // Palabra por palabra, también por celular, correo, dirección o barrio, y
    // con el índice sin tildes (ver person-search.ts)
    const { add, params } = namedParams();
    const search = personSearchCondition('p', query.search, add);
    if (search) qb.andWhere(search, params);
    if (query.leaderCedula) qb.andWhere('a."leaderCedula" = :leaderCedula', { leaderCedula: query.leaderCedula });
    if (query.photoStatus) qb.andWhere('a."photoStatus" = :photoStatus', { photoStatus: query.photoStatus });

    orderByFor(query.sort).forEach((expr, i) => {
      // La cédula (desempate) siempre ascendente, para que el orden sea estable; al ordenar
      // por cédula (largo y cédula) los dos van en la dirección escogida
      const dir = i === 0 || query.sort === 'cedula' ? query.dir : 'ASC';
      if (i === 0) qb.orderBy(expr, dir);
      else qb.addOrderBy(expr, dir);
    });

    const [[rows, total], grandTotal] = await Promise.all([
      qb.offset(query.offset).limit(query.limit).getManyAndCount(),
      this.affiliatesRepository.count(),
    ]);
    return { rows, total, grandTotal };
  }

  // Cuántos afiliados tiene cada líder, por estado de censo y de foto — para
  // las tablas de Líderes y Coordinadores sin bajar los 40 mil afiliados.
  async countsByLeader(): Promise<LeaderAffiliateCounts[]> {
    const rows: Record<string, string | number>[] = await this.affiliatesRepository.manager.query(COUNTS_BY_LEADER_SQL);
    return rows.map(toLeaderCounts);
  }

  // Informes y Gráficas: tabla compacta de afiliados (ver affiliate-report-data.ts).
  // Más liviana (v2): textos repetidos una vez y fechas como número (ver
  // compactReport). La de antes (columns y rows) solo para una pantalla vieja
  // que siga abierta después de montar una versión nueva, hasta que recargue.
  async reportData(compact = true): Promise<CompactReport | { columns: readonly string[]; rows: unknown[][] }> {
    const rows: Record<string, unknown>[] = await this.affiliatesRepository.manager.query(REPORT_DATA_SQL);
    return compact ? compactReport(rows) : { columns: REPORT_COLUMNS, rows: rows.map(toReportRow) };
  }

  // Solo las columnas de un grupo de informes (ver REPORT_SETS, punto 58)
  async reportSetData(set: ReportSet): Promise<CompactReport> {
    const rows: Record<string, unknown>[] = await this.affiliatesRepository.manager.query(reportSetSql(set));
    return { ...compactReport(rows, REPORT_SETS[set]), set };
  }

  // Solo lo que va a ver un listado (punto 68): los afiliados de unos coordinadores, o solo los no encontrados.
  // Al día (sin la memoria compartida: cada pedido es distinto y chico). Se arman por turnos (hallazgo n.º 24).
  // `left`: se aborta si quien lo pidió se va (cerró la pantalla o la conexión); entonces no se arma (hallazgo n.º 65).
  async reportScopedData(scope: ReportScope, set: ReportSet | null, left?: AbortSignal): Promise<CompactReport> {
    const owner = String(tenantStorage.getStore()?.campaignId ?? '');
    try {
      return await SCOPED_REPORT_TURNS.run(
        async (signal) => {
          const columns = set ? REPORT_SETS[set] : REPORT_COLUMNS;
          const query = (coordinators?: string[]) => {
            if (signal?.aborted) throw new TurnLeft();
            const { sql, params } = reportSql(columns, { ...scope, coordinators });
            return this.affiliatesRepository.manager.query(sql, params) as Promise<Record<string, unknown>[]>;
          };
          const rows = scope.coordinators ? await findInParts(scope.coordinators, query) : await query();
          if (signal?.aborted) throw new TurnLeft();
          const data = compactReport(rows, columns);
          return set ? { ...data, set } : data;
        },
        { owner, signal: left },
      );
    } catch (err) {
      if (err instanceof TurnsBusy) throw new ConflictException(SCOPED_REPORT_BUSY);
      throw err;
    }
  }

  // ¿Son todos los coordinadores de la campaña? Entonces sirve lo de toda la campaña, armado una vez para todos
  // (hallazgo n.º 24). Una campaña sin coordinadores no cuenta como «todos».
  async coversAllCoordinators(cedulas: string[]): Promise<boolean> {
    const [row] = (await this.affiliatesRepository.manager.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE "personCedula" = ANY($1))::int AS picked FROM coordinators`,
      [cedulas],
    )) as Array<{ total: number; picked: number }>;
    return !!row && row.total > 0 && row.picked === row.total;
  }

  findAll(): Promise<Affiliate[]> {
    return this.affiliatesRepository.find({
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person', 'reviewedByPerson'],
    });
  }

  // Versión recortada de findAll() para Revisión de Fotos: solo los campos que
  // esa pantalla realmente pinta (ver PhotoReviewPanel.jsx). Menos por
  // rendimiento — es por no filtrar hacia el rol Revisor el teléfono, dirección,
  // email, etc. de cada Líder/Coordinador (y de quien haya revisado antes),
  // que ese rol no tiene por qué ver.
  async findAllForReview() {
    const affiliates = await this.affiliatesRepository.find({
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person', 'reviewedByPerson'],
    });
    return affiliates.map(toReviewRow);
  }

  // Revisión de Fotos, de UN líder (se pide al desplegarlo). Antes la pantalla
  // bajaba a todos los afiliados (findAllForReview, ~18 MB con 40 mil) cada 15 s.
  async findForReviewByLeader(leaderCedula: string) {
    const affiliates = await this.affiliatesRepository.find({
      where: { leaderCedula },
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person', 'reviewedByPerson'],
      order: { person: { firstName: 'ASC', lastName: 'ASC' } },
    });
    return affiliates.map(toReviewRow);
  }

  // Revisión de Fotos: avance de cada líder (aprobadas, rechazadas, por
  // validar, sin foto) con solo los NOMBRES de líder y coordinador — lo que la
  // pantalla necesita para pintar los grupos y los porcentajes sin bajar a
  // nadie. Mismas reglas de agrupación que antes ("Sin coordinador").
  async reviewSummary() {
    // Primero se cuenta por líder y después se le ponen los nombres (punto 58): antes se unían los
    // nombres a cada afiliado y luego se agrupaba; con 287 mil afiliados, 0,5–0,9 s cada 15 s por
    // cada persona con la pantalla abierta; así, 0,05 s.
    const rows: Record<string, string | null>[] = await this.affiliatesRepository.manager.query(`
      WITH counts AS (
        SELECT a."leaderCedula",
               COUNT(*) AS total,
               COUNT(*) FILTER (WHERE a."photoStatus" = 'approved') AS approved,
               COUNT(*) FILTER (WHERE a."photoStatus" = 'rejected') AS rejected,
               COUNT(*) FILTER (WHERE a."photoStatus" = 'uploaded') AS uploaded,
               COUNT(*) FILTER (WHERE a."photoStatus" = 'pending') AS "noPhoto"
          FROM affiliates a
         GROUP BY a."leaderCedula"
      )
      SELECT counts."leaderCedula" AS "leaderCedula",
             lp."firstName" AS "leaderFirstName", lp."lastName" AS "leaderLastName",
             l."coordinatorCedula" AS "coordinatorCedula",
             cp."firstName" AS "coordinatorFirstName", cp."lastName" AS "coordinatorLastName",
             counts.total, counts.approved, counts.rejected, counts.uploaded, counts."noPhoto"
        FROM counts
        LEFT JOIN leaders l ON l."personCedula" = counts."leaderCedula"
        LEFT JOIN persons lp ON lp.cedula = l."personCedula"
        LEFT JOIN coordinators c ON c."personCedula" = l."coordinatorCedula"
        LEFT JOIN persons cp ON cp.cedula = c."personCedula"`);
    return rows.map(toReviewSummaryRow);
  }

  // "Mis afiliados" — la usa tanto el Líder viendo los suyos como el Coordinador
  // viendo los de cada uno de sus líderes. Si el interruptor global
  // hideNotFoundFromLeaders está prendido, los que no aparecen en el censo se
  // quitan de esta vista (no se borran, solo se dejan de mostrar aquí) — Jorge
  // pidió esto para el día de elecciones: no tiene caso movilizar a alguien que
  // no tiene dónde votar. Igual con el municipio elegido (leadersMunicipality):
  // solo quedan los que según el censo votan ahí (ver visibleToLeaders).
  // Organización, Informes y Exportar siguen mostrando TODOS los registros
  // siempre, sin importar estos interruptores.
  // ¿Ese líder es de ese coordinador? (para que un Coordinador solo vea a su gente)
  async leaderBelongsToCoordinator(leaderCedula: string, coordinatorCedula: string): Promise<boolean> {
    const leader = await this.leadersRepository.findOneBy({ personCedula: leaderCedula });
    return leader?.coordinatorCedula === coordinatorCedula;
  }

  // forLeaders: lo pide el Líder o el Coordinador (sus paneles), y entonces se
  // aplican los interruptores. El Admin, el Supervisor y el Visor (Informes ›
  // «Fichas para imprimir») ven a todos, como en Organización y en Exportar.
  // byLeader: lo pide el Líder mismo (también el coordinador que entra como
  // líder): con «Los líderes solo ven nombre y cédula» prendido, cada afiliado
  // va solo con eso (ver nameAndCedulaOnly). El Coordinador en su panel lo ve todo.
  async findByLeader(
    leaderCedula: string,
    forLeaders = true,
    byLeader = false,
  ): Promise<Array<Affiliate | ReturnType<typeof nameAndCedulaOnly>>> {
    const affiliates = await this.affiliatesRepository.find({
      where: { leaderCedula },
      relations: ['person'],
      order: { person: { firstName: 'ASC', lastName: 'ASC' } },
    });
    if (!forLeaders) return affiliates;

    const setting = await this.settingsRepository.findOneBy({ id: 1 });
    const visible = affiliates.filter((a) => visibleToLeaders(a, setting));
    return byLeader && setting?.leadersOnlyNameAndCedula ? visible.map(nameAndCedulaOnly) : visible;
  }

  // Panel del Coordinador: cuántos afiliados tiene cada uno de sus líderes y
  // cuántos ya tienen foto, en UNA consulta. Antes el panel pedía los afiliados
  // de cada líder por separado (100 líderes = 101 peticiones, cada 15 s). Misma
  // regla que findByLeader: si "ocultar a los líderes los sin censo" está
  // prendido, esos no cuentan; si se eligió un municipio, solo los de ahí.
  async progressForCoordinator(coordinatorCedula: string): Promise<{ leaderCedula: string; total: number; uploaded: number }[]> {
    const setting = await this.settingsRepository.findOneBy({ id: 1 });
    const params: string[] = [coordinatorCedula];
    let filters = '';
    if (setting?.hideNotFoundFromLeaders) filters += ` AND a."crossStatus" <> 'not_found'`;
    if (setting?.leadersMunicipality) {
      params.push(setting.leadersMunicipality);
      filters += ` AND a."votingMunicipality" = $${params.length}`;
    }
    const rows: { leaderCedula: string; total: string; uploaded: string }[] = await this.affiliatesRepository.manager.query(
      `SELECT a."leaderCedula" AS "leaderCedula",
              COUNT(*) AS total,
              COUNT(*) FILTER (WHERE a."photoStatus" <> 'pending') AS uploaded
         FROM affiliates a
         JOIN leaders l ON l."personCedula" = a."leaderCedula"
        WHERE l."coordinatorCedula" = $1${filters}
        GROUP BY a."leaderCedula"`,
      params,
    );
    return rows.map((r) => ({ leaderCedula: r.leaderCedula, total: Number(r.total), uploaded: Number(r.uploaded) }));
  }

  findPendingReview(): Promise<Affiliate[]> {
    return this.affiliatesRepository.find({
      where: { photoStatus: 'uploaded' },
      relations: ['person', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
    });
  }

  findOne(personCedula: string): Promise<Affiliate | null> {
    return this.affiliatesRepository.findOneBy({ personCedula });
  }

  findManyByCedulas(cedulas: string[]): Promise<Affiliate[]> {
    return findInParts(cedulas, (part) => this.affiliatesRepository.find({ where: { personCedula: In(part) } }));
  }

  // Alta manual de UNO solo
  async create(data: CreateAffiliateInput, opts: EntryOptions = {}): Promise<{ affiliate: Affiliate; isNew: boolean; personExisted: boolean }> {
    const cedulaError = cedulaValidationError(data.cedula);
    if (cedulaError) {
      throw new BadRequestException(cedulaError);
    }
    if (!data.leaderCedula) {
      throw new BadRequestException('Falta el Líder — todo Afiliado debe pertenecer a un Líder');
    }
    const leader = await this.leadersRepository.findOneBy({ personCedula: data.leaderCedula });
    if (!leader) {
      throw new BadRequestException(`El Líder con cédula "${data.leaderCedula}" no existe`);
    }

    // Si la cédula ya es afiliado de OTRO líder, gana quien la tenía primero: no
    // se la quitamos. Queda el intento guardado para el reporte "Cruzado no
    // ingresado" y se avisa por qué no entró, en vez de robársela en silencio.
    const existingAffiliate = await this.affiliatesRepository.findOneBy({ personCedula: data.cedula });
    if (existingAffiliate && existingAffiliate.leaderCedula !== data.leaderCedula) {
      await this.claimAttemptsRepository.save(
        this.claimAttemptsRepository.create({ personCedula: data.cedula, attemptedLeaderCedula: data.leaderCedula }),
      );
      throw new BadRequestException(
        `Cruzado no ingresado: la cédula ${data.cedula} ya es afiliado de otro líder (cédula ${existingAffiliate.leaderCedula}) — se quedó con quien lo ingresó primero. Puedes verlo en el reporte de cruces de Organización.`,
      );
    }

    let person = await this.peopleRepository.findOneBy({ cedula: data.cedula });
    // Si ya era Persona pero NO afiliado de este líder (el caso "de otro líder" ya
    // se rechazó arriba), puede ser alguien nuevo para este rol, o un típo que
    // pisa el nombre de alguien que ya era Líder/Coordinador con esa cédula.
    const personExisted = !!person;

    if (!person) {
      person = this.peopleRepository.create({
        cedula: data.cedula,
        firstName: normalizeUpperRequired(data.firstName),
        lastName: normalizeUpperRequired(data.lastName),
        phone: cleanPhone(data.phone),
        phone2: cleanPhone(data.phone2),
        email: cleanEmail(data.email),
        address: cleanAddress(data.address),
        neighborhood: neighborhoodValue(data.neighborhood),
        municipality: municipalityValue(data.municipality),
        birthDate: data.birthDate,
        sex: normalizeUpper(data.sex),
      });
      await this.peopleRepository.save(person);
    } else if (opts.keepExistingPerson) {
      fillMissingPersonFields(person, data);
      await this.peopleRepository.save(person);
    } else {
      person.firstName = normalizeUpperRequired(data.firstName);
      person.lastName = normalizeUpperRequired(data.lastName);
      if (data.phone) person.phone = cleanPhone(data.phone) ?? data.phone;
      if (data.phone2) person.phone2 = cleanPhone(data.phone2) ?? data.phone2;
      if (data.email) person.email = cleanEmail(data.email) ?? person.email;
      person.address = cleanAddress(data.address) ?? person.address;
      person.neighborhood = neighborhoodValue(data.neighborhood) ?? person.neighborhood;
      person.municipality = municipalityValue(data.municipality) ?? person.municipality;
      if (data.birthDate) person.birthDate = data.birthDate;
      person.sex = normalizeUpper(data.sex) ?? person.sex;
      await this.peopleRepository.save(person);
    }

    // existingAffiliate, si existe, ya es de ESTE mismo líder (el caso contrario
    // se descartó arriba) — no hay nada que reasignar, solo guardar.
    const isNew = !existingAffiliate;
    const affiliate =
      existingAffiliate ??
      this.affiliatesRepository.create({
        personCedula: person.cedula,
        leaderCedula: data.leaderCedula,
        ...enteredByColumns(opts),
      });

    // Aquí NO se cruza contra el censo: hacerlo uno por uno marcaría 'not_found' a
    // todo afiliado nuevo y sería lentísimo con la base en la nube. El cruce va por
    // lotes desde POST /census/cross (CensusService), y el enlace con el puesto lo
    // pone npm run import:puestos.

    const saved = await this.affiliatesRepository.save(affiliate);

    if (isNew) {
      await this.reconnectPhotos([data.cedula]);
      await this.reconnectPedagogyFlags([data.cedula]);
      // Si se había eliminado, queda que volvió: lo de otro le sale al Admin en «Volvieron a entrar»
      await this.removals?.markReturned(
        [data.cedula],
        opts.enteredBy ? 'digitado' : 'admin',
        opts.enteredBy?.name ?? opts.adminName ?? 'Admin',
        new Date(),
        !opts.enteredBy || !!opts.seenByAdmin,
        opts.returnHow ?? (opts.enteredBy ? 'directo' : opts.via === 'visor' ? 'libreta' : 'manual'),
      );
      const how = entryHow(opts);
      if (how) await this.movements?.countEntry('affiliate', how, { added: 1 }, opts.enteredBy?.name ?? opts.adminName ?? null);
      const reconnected = await this.affiliatesRepository.findOneBy({ personCedula: data.cedula });
      return { affiliate: reconnected ?? saved, isNew, personExisted };
    }

    return { affiliate: saved, isNew, personExisted };
  }

  // ---- CARGA MASIVA: por LOTES, con SQL directo — ver explicación completa en
  // coordinators.service.ts. Este es el más importante de los 3: los Afiliados
  // son la mayoría de las filas en una carga real (40 mil de 40 mil).
  // adminName: quien sube el Excel (los que se habían eliminado quedan «volvieron a entrar», sin alerta)
  async bulkCreate(rows: CreateAffiliateInput[], adminName = 'Admin'): Promise<any[]> {
    const results: any[] = [];

    const leaderCedulasInRows = [...new Set(rows.map((r) => r.leaderCedula).filter(Boolean))];
    // Por partes, por si la columna LIDER trae de todo (ej. un archivo con las columnas corridas)
    const existingLeaders = await findInParts(leaderCedulasInRows, (part) => this.leadersRepository.find({ where: { personCedula: In(part) } }));
    const validLeaderCedulas = new Set(existingLeaders.map((l) => l.personCedula));

    const validRows: CreateAffiliateInput[] = [];
    for (const row of rows) {
      const cedulaError = cedulaValidationError(row.cedula);
      if (cedulaError) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: cedulaError,
        });
      } else if (!row.leaderCedula) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: 'Falta el Líder — todo Afiliado debe pertenecer a un Líder',
        });
      } else if (!validLeaderCedulas.has(row.leaderCedula)) {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: `El Líder con cédula "${row.leaderCedula}" no existe`,
        });
      } else {
        validRows.push(row);
      }
    }

    // Si la misma cédula aparece más de una vez EN EL MISMO ARCHIVO, hay que
    // distinguir dos casos — antes se trataban igual (quedarse con la ÚLTIMA
    // aparición sin más) y eso escondía un cruce real: si Elector encuentra el
    // afiliado repetido con el MISMO líder es "repetido" (dato redundante, se
    // deja el más reciente); si aparece con OTRO líder es un "cruzado" — el
    // mismo tipo de conflicto que ya se detectaba contra la base, pero como acá
    // pasaba ANTES de tocar la base, se resolvía en silencio: el líder que
    // perdía no quedaba en affiliate_claim_attempts ni en el reporte de Cruces,
    // como si nunca hubiera intentado registrar a esa persona. Se confirmó
    // comparando contra Elector: con un Excel ya sin filas idénticas duplicadas,
    // Elector seguía reportando 32 "cruzados" (cédulas repetidas con líder
    // distinto) mientras EVE mostraba 0 — los estaba descartando sin registrar.
    //
    // Regla: gana el líder que aparece PRIMERO en el archivo (misma idea de
    // "primero gana" que ya se usa contra la base); los demás líderes que
    // reclamen esa misma cédula quedan como intento perdido DENTRO del archivo.
    const groupsByCedula = new Map<string, Map<string, CreateAffiliateInput>>(); // cedula -> (leaderCedula -> última fila de esa pareja)
    const firstLeaderByCedula = new Map<string, string>(); // cedula -> líder de la PRIMERA aparición (ese gana)

    for (const row of validRows) {
      let leaderMap = groupsByCedula.get(row.cedula);
      if (!leaderMap) {
        leaderMap = new Map();
        groupsByCedula.set(row.cedula, leaderMap);
        firstLeaderByCedula.set(row.cedula, row.leaderCedula);
      }
      leaderMap.set(row.leaderCedula, row); // repetido con el MISMO líder: se queda con el más reciente
    }

    const dedupedRows: CreateAffiliateInput[] = [];
    const inFileConflicts: CreateAffiliateInput[] = [];
    for (const [cedula, leaderMap] of groupsByCedula) {
      const winningLeader = firstLeaderByCedula.get(cedula)!;
      dedupedRows.push(leaderMap.get(winningLeader)!);
      for (const [leaderCedula, row] of leaderMap) {
        if (leaderCedula !== winningLeader) inFileConflicts.push(row);
      }
    }

    // cedula -> líder que finalmente se quedó con ella (puede ser el ganador
    // dentro del archivo, o el dueño que ya existía en la base desde antes si
    // processBatch lo detecta) — hace falta para saber, después, contra quién
    // registrar los intentos que perdieron DENTRO del archivo.
    const finalOwnerByCedula = new Map<string, string>();

    for (let i = 0; i < dedupedRows.length; i += BATCH_SIZE) {
      const batch = dedupedRows.slice(i, i + BATCH_SIZE);
      await this.processBatch(batch, results, finalOwnerByCedula);
    }

    if (inFileConflicts.length > 0) {
      await this.saveInFileConflicts(inFileConflicts, finalOwnerByCedula, results);
    }

    // Reconectar fotos por cédula EN SEGUNDO PLANO (sin esperar) — con una
    // carga de 40 mil afiliados nuevos de verdad (instalación desde cero, sin
    // fotos que reconectar todavía), esperar esto aquí demoraría la carga por
    // gusto. Si el afiliado no tenía nada que reconectar, esto simplemente no
    // encuentra nada en Amazon y no cambia nada.
    const newCedulas = results.filter((r) => r.success && r.isNew).map((r) => r.cedula);
    // Los que se habían eliminado y el Admin vuelve a subir: «volvieron a entrar» en el resultado (sin alerta)
    if (this.removals && newCedulas.length > 0) {
      const returned = await this.removals.openFor(newCedulas);
      for (const r of results) if (r.success && r.isNew && returned.has(r.cedula)) r.returnedAfterRemoval = true;
      await this.removals.markReturned([...returned.keys()], 'admin', adminName, new Date(), true, 'excel');
    }
    this.reconnectPhotos(newCedulas).catch((err) => {
      console.warn('Reconectar fotos tras la carga masiva falló:', safeError(err));
    });
    this.reconnectPedagogyFlags(newCedulas).catch((err) => {
      console.warn('Reconectar marcas de Pedagogía de Afiliados tras la carga masiva falló:', safeError(err));
    });

    return results;
  }

  // Los líderes que perdieron el cruce DENTRO del mismo archivo (ver bulkCreate)
  // se registran igual que los que pierden contra la base — mismo formato de
  // mensaje, misma tabla — así el reporte de Cruces no distingue de dónde vino
  // el conflicto, que es justo lo que se quiere: para el usuario es el mismo caso.
  private async saveInFileConflicts(
    conflicts: CreateAffiliateInput[],
    finalOwnerByCedula: Map<string, string>,
    results: any[],
  ): Promise<void> {
    for (let i = 0; i < conflicts.length; i += BATCH_SIZE) {
      const batch = conflicts.slice(i, i + BATCH_SIZE);
      const claimValues: any[] = [];
      const claimPlaceholders = batch.map((row, j) => {
        claimValues.push(row.cedula, row.leaderCedula);
        return `($${j * 2 + 1}, $${j * 2 + 2})`;
      });

      await this.claimAttemptsRepository.manager.query(
        `INSERT INTO affiliate_claim_attempts ("personCedula", "attemptedLeaderCedula")
         VALUES ${claimPlaceholders.join(', ')}`,
        claimValues,
      );

      batch.forEach((row) => {
        results.push({
          cedula: row.cedula,
          firstName: row.firstName,
          lastName: row.lastName,
          success: false,
          message: `Cruzado no ingresado: ya es afiliado del líder con cédula ${finalOwnerByCedula.get(row.cedula)} — se quedó con quien lo ingresó primero.`,
        });
      });
    }
  }

  // batch ya viene sin líderes inválidos y sin cédulas repetidas (bulkCreate lo
  // resuelve una sola vez sobre TODO el archivo) — aquí solo falta cruzar contra
  // lo que YA había en la base antes de esta carga.
  private async processBatch(batch: CreateAffiliateInput[], results: any[], finalOwnerByCedula: Map<string, string>): Promise<void> {
    if (batch.length === 0) return;

    const cedulas = batch.map((r) => r.cedula);

    // Dueño actual de cada cédula que ya era afiliado (si lo era) — con esto,
    // no solo si existe, decidimos abajo quién se queda con cada una.
    const existing = await this.affiliatesRepository
      .createQueryBuilder('a')
      .select(['a.personCedula AS "personCedula"', 'a.leaderCedula AS "leaderCedula"'])
      .where('a.personCedula IN (:...cedulas)', { cedulas })
      .getRawMany();
    const ownerByCedula = new Map<string, string>(existing.map((e) => [e.personCedula, e.leaderCedula]));
    const existingSet = new Set(ownerByCedula.keys());

    // Primero gana: si la cédula ya es de OTRO líder, esta fila queda como
    // intento perdido (se guarda en affiliate_claim_attempts) y NO toca la
    // tabla affiliates. Si es nueva o ya era de este mismo líder, se guarda normal.
    const rowsToUpsert: CreateAffiliateInput[] = [];
    const claimConflicts: CreateAffiliateInput[] = [];
    for (const row of batch) {
      const owner = ownerByCedula.get(row.cedula);
      if (owner && owner !== row.leaderCedula) claimConflicts.push(row);
      else rowsToUpsert.push(row);
    }

    // Los datos de la persona solo cambian con las filas que entran: la que
    // pierde el cruce no toca a la persona (antes le pisaba el nombre y la
    // fecha de nacimiento, y le llenaba lo vacío, aunque siguiera con su líder)
    const personValues: any[] = [];
    const personPlaceholders = rowsToUpsert.map((row, i) => {
      const b = i * 10;
      personValues.push(
        row.cedula,
        normalizeUpperRequired(row.firstName),
        normalizeUpperRequired(row.lastName),
        cleanPhone(row.phone) ?? null,
        cleanPhone(row.phone2) ?? null,
        cleanEmail(row.email) ?? null,
        cleanAddress(row.address) ?? null,
        neighborhoodValue(row.neighborhood, 'excel') ?? null,
        municipalityValue(row.municipality) ?? null,
        normalizeUpper(row.sex) ?? null,
      );
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10})`;
    });

    if (rowsToUpsert.length > 0) await this.peopleRepository.manager.query(
      `INSERT INTO persons (cedula, "firstName", "lastName", phone, phone2, email, address, neighborhood, municipality, sex)
       VALUES ${personPlaceholders.join(', ')}
       ON CONFLICT (cedula) DO UPDATE SET
         "firstName" = EXCLUDED."firstName",
         "lastName" = EXCLUDED."lastName",
         phone = COALESCE(EXCLUDED.phone, persons.phone),
         phone2 = COALESCE(EXCLUDED.phone2, persons.phone2),
         email = COALESCE(EXCLUDED.email, persons.email),
         address = COALESCE(EXCLUDED.address, persons.address),
         neighborhood = COALESCE(EXCLUDED.neighborhood, persons.neighborhood),
         municipality = COALESCE(EXCLUDED.municipality, persons.municipality),
         sex = COALESCE(EXCLUDED.sex, persons.sex)`,
      personValues,
    );

    // birthDate aparte, igual que en coordinators/leaders.service.ts: como es
    // tipo 'date', un valor vacío puede romper el INSERT si se manda como texto vacío.
    const rowsWithBirthDate = rowsToUpsert.filter((r) => r.birthDate);
    if (rowsWithBirthDate.length > 0) {
      const bdValues: any[] = [];
      const bdPlaceholders = rowsWithBirthDate.map((row, i) => {
        bdValues.push(row.cedula, row.birthDate);
        return `($${i * 2 + 1}, $${i * 2 + 2}::date)`;
      });
      await this.peopleRepository.manager.query(
        `UPDATE persons SET "birthDate" = v.bd
         FROM (VALUES ${bdPlaceholders.join(', ')}) AS v(cedula, bd)
         WHERE persons.cedula = v.cedula`,
        bdValues,
      );
    }

    // Ojo: solo tocamos personCedula y leaderCedula — así NUNCA se pisan los
    // campos del cruce de censo ni el estado de la foto (photoStatus, crossStatus,
    // votingPlace, etc.) de un afiliado que ya existía, aunque se vuelva a subir
    // el mismo Excel de nuevo.
    if (rowsToUpsert.length > 0) {
      const affiliateValues: any[] = [];
      const affiliatePlaceholders = rowsToUpsert.map((row, i) => {
        affiliateValues.push(row.cedula, row.leaderCedula);
        return `($${i * 2 + 1}, $${i * 2 + 2})`;
      });

      await this.affiliatesRepository.manager.query(
        `INSERT INTO affiliates ("personCedula", "leaderCedula")
         VALUES ${affiliatePlaceholders.join(', ')}
         ON CONFLICT ("personCedula") DO UPDATE SET
           "leaderCedula" = EXCLUDED."leaderCedula"`,
        affiliateValues,
      );
    }

    // Los que perdieron el cruce quedan registrados — sin esto no hay de dónde
    // sacar el reporte "Cruzado no ingresado" (ver affiliate-claims.ts).
    if (claimConflicts.length > 0) {
      const claimValues: any[] = [];
      const claimPlaceholders = claimConflicts.map((row, i) => {
        claimValues.push(row.cedula, row.leaderCedula);
        return `($${i * 2 + 1}, $${i * 2 + 2})`;
      });

      await this.claimAttemptsRepository.manager.query(
        `INSERT INTO affiliate_claim_attempts ("personCedula", "attemptedLeaderCedula")
         VALUES ${claimPlaceholders.join(', ')}`,
        claimValues,
      );
    }

    rowsToUpsert.forEach((row) => {
      finalOwnerByCedula.set(row.cedula, row.leaderCedula);
      results.push({
        cedula: row.cedula,
        firstName: row.firstName,
        lastName: row.lastName,
        success: true,
        isNew: !existingSet.has(row.cedula),
      });
    });

    claimConflicts.forEach((row) => {
      finalOwnerByCedula.set(row.cedula, ownerByCedula.get(row.cedula)!);
      results.push({
        cedula: row.cedula,
        firstName: row.firstName,
        lastName: row.lastName,
        success: false,
        message: `Cruzado no ingresado: ya es afiliado del líder con cédula ${ownerByCedula.get(row.cedula)} — se quedó con quien lo ingresó primero.`,
      });
    });
  }

  // byLeader: la subió el Líder; con «Los líderes solo ven nombre y cédula» prendido, la
  // respuesta le llega recortada igual que su lista (ver nameAndCedulaOnly).
  // uploadedKey: donde subió con su permiso (affiliateUploadKey; el controlador ya revisó que sea de esta cédula
  // y que el afiliado sea suyo). Solo aquí pasa a la foto vigente, c<campaña>/afiliados/<cédula>.jpg: un permiso
  // pedido antes de pasar el afiliado a otro líder solo escribe en un camino al que nadie apunta (hallazgo n.º 104).
  async uploadPhoto(
    personCedula: string,
    uploadedKey: string,
    byLeader = false,
  ): Promise<Affiliate | ReturnType<typeof nameAndCedulaOnly> | null> {
    const photoPath = affiliatePhotoKey(personCedula);
    let arrived: boolean;
    try {
      arrived = await copyPhoto(uploadedKey, photoPath);
    } catch (err) {
      console.warn(`No se pudo guardar la foto de un afiliado: ${safeError(err)}`);
      throw new ServiceUnavailableException('No se pudo guardar la foto. Intenta otra vez en un momento.');
    }
    if (!arrived) throw new BadRequestException('La foto no llegó. Vuelve a subirla.');
    // La subida ya está copiada: si Amazon falla al borrarla, queda sola, sin que nadie la use
    await deletePhoto(uploadedKey).catch((err) => console.warn('No se pudo borrar la subida de una foto:', safeError(err)));
    await this.affiliatesRepository.update(
      { personCedula },
      { photoPath, photoStatus: 'uploaded', uploadedAt: new Date() },
    );

    const affiliate = await this.affiliatesRepository.findOne({
      where: { personCedula },
      relations: ['person'],
    });
    if (!affiliate || !byLeader) return affiliate;
    const setting = await this.settingsRepository.findOneBy({ id: 1 });
    return setting?.leadersOnlyNameAndCedula ? nameAndCedulaOnly(affiliate) : affiliate;
  }

  // El Líder quita la foto de un afiliado suyo (no validada — eso lo revisa el
  // controlador): queda sin foto, como si nunca la hubiera subido. Sin decisión
  // de Revisión de Fotos guardada y sin la foto en Amazon, para que no vuelva
  // sola si el afiliado se borra y se sube de nuevo (ver reconnectPhotos).
  async removePhoto(personCedula: string): Promise<{ removed: true }> {
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    if (!affiliate.photoPath || affiliate.photoStatus === 'pending') {
      throw new BadRequestException('Este afiliado no tiene foto');
    }

    await this.affiliatesRepository.update(
      { personCedula },
      {
        photoPath: null as unknown as string,
        photoStatus: 'pending',
        uploadedAt: null as unknown as Date,
        reviewedAt: null as unknown as Date,
        reviewedByCedula: null,
      },
    );
    await this.photoReviewsRepository.delete({ affiliateCedula: personCedula });
    // Best-effort: si Amazon falla, el afiliado ya quedó sin foto, que es lo que ve el Líder
    if (isS3Key(affiliate.photoPath)) {
      await deletePhoto(affiliate.photoPath).catch((err) => console.warn('No se pudo borrar la foto en Amazon:', safeError(err)));
    }
    return { removed: true };
  }

  // Al aprobar, la foto del volante se copia a su propio camino (approvedKeyFor): el líder sube siempre a
  // c<campaña>/afiliados/<cédula>.jpg con un permiso que vale 10 minutos, y con uno pedido antes de la aprobación
  // podía cambiar en Amazon la foto ya aprobada (hallazgo n.º 42). Devuelve el camino nuevo, o null si la foto no
  // está en el camino del líder (no hace falta: a ese otro camino no sube nadie).
  private async freezeApprovedPhoto(affiliate: Affiliate): Promise<string | null> {
    const to = approvedKeyFor(affiliate.photoPath);
    if (!to) return null;
    let copied: boolean;
    try {
      copied = await copyPhoto(affiliate.photoPath, to);
    } catch (err) {
      console.warn(`No se pudo guardar la foto aprobada de un afiliado: ${safeError(err)}`);
      throw new ServiceUnavailableException('No se pudo guardar la foto aprobada. Intenta otra vez en un momento.');
    }
    if (!copied) throw new BadRequestException('La foto ya no está. Pídele al líder que la vuelva a subir.');
    return to;
  }

  // decision 'uploaded' = volver a "por validar" (deshacer una decisión tomada
  // por error). Se puede cambiar una decisión cuantas veces haga falta: queda
  // quién tomó la última y cuándo.
  async reviewPhoto(personCedula: string, decision: ReviewDecision, reviewedByCedula: string | null): Promise<ReviewDecisionView | null> {
    if (!REVIEW_DECISIONS.includes(decision)) {
      throw new BadRequestException('Decisión inválida');
    }
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula });
    if (!affiliate) {
      throw new NotFoundException('Afiliado no encontrado');
    }
    if (affiliate.photoStatus === 'pending') {
      throw new BadRequestException('Este afiliado no tiene foto para revisar');
    }

    if (decision === 'uploaded') {
      await this.affiliatesRepository.update({ personCedula }, { photoStatus: 'uploaded', reviewedAt: null as unknown as Date, reviewedByCedula: null });
      // Sin decisión no hay nada que reconectar si la cédula se vuelve a subir.
      await this.photoReviewsRepository.delete({ affiliateCedula: personCedula });
      return this.reviewDecision(personCedula);
    }

    // Aprobada: pasa a su propio camino, al que no apunta ningún permiso de subida (hallazgo n.º 42)
    const frozen = decision === 'approved' ? await this.freezeApprovedPhoto(affiliate) : null;
    await this.affiliatesRepository.update(
      { personCedula },
      { photoStatus: decision, reviewedAt: new Date(), reviewedByCedula, ...(frozen ? { photoPath: frozen } : {}) },
    );
    // La que subió el líder ya no se usa (si con un permiso de antes la vuelve a subir, nadie la mira)
    if (frozen) await deletePhoto(affiliate.photoPath).catch(() => undefined);

    // Guardado APARTE de la fila del afiliado (sobrevive a "Borrar TODO" a
    // propósito) — así, si esta cédula se borra y se vuelve a subir más
    // adelante, reconnectPhotos() puede restaurar esta misma
    // decisión en vez de dejarla pendiente de revisar otra vez.
    if (reviewedByCedula) {
      await this.photoReviewsRepository.manager.query(
        `INSERT INTO affiliate_photo_reviews ("affiliateCedula", decision, "reviewedByCedula", "reviewedAt")
         VALUES ($1, $2, $3, now())
         ON CONFLICT ("affiliateCedula") DO UPDATE SET
           decision = EXCLUDED.decision,
           "reviewedByCedula" = EXCLUDED."reviewedByCedula",
           "reviewedAt" = EXCLUDED."reviewedAt"`,
        [personCedula, decision, reviewedByCedula],
      );
    }

    return this.reviewDecision(personCedula);
  }

  // Lo que vuelve al decidir: solo estado, cuándo y quién, sin la ficha del afiliado (hallazgo n.º 106)
  private async reviewDecision(personCedula: string): Promise<ReviewDecisionView | null> {
    return toReviewDecision(await this.affiliatesRepository.findOne({ where: { personCedula }, relations: ['reviewedByPerson'] }));
  }

  // Reporte para la tarjeta de UN líder en Organización.
  async findClaimsForLeader(leaderCedula: string) {
    const noIngresadosRows: NoIngresadoRow[] = await this.affiliatesRepository.manager.query(
      `SELECT aca."personCedula" AS cedula, p."firstName", p."lastName", aca."attemptedAt",
              a."leaderCedula" AS "ownerCedula", lp."firstName" AS "ownerFirstName", lp."lastName" AS "ownerLastName",
              cp."firstName" AS "ownerCoordinatorFirstName", cp."lastName" AS "ownerCoordinatorLastName"
         FROM affiliate_claim_attempts aca
         JOIN persons p ON p.cedula = aca."personCedula"
         JOIN affiliates a ON a."personCedula" = aca."personCedula"
         LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
         LEFT JOIN persons lp ON lp.cedula = l."personCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
        WHERE aca."attemptedLeaderCedula" = $1
        ORDER BY aca."attemptedAt" DESC`,
      [leaderCedula],
    );

    const ingresadosRows: IngresadoRow[] = await this.affiliatesRepository.manager.query(
      `SELECT a."personCedula" AS cedula, p."firstName", p."lastName",
              aca."attemptedLeaderCedula" AS "otherLeaderCedula",
              olp."firstName" AS "otherLeaderFirstName", olp."lastName" AS "otherLeaderLastName", aca."attemptedAt"
         FROM affiliates a
         JOIN persons p ON p.cedula = a."personCedula"
         JOIN affiliate_claim_attempts aca ON aca."personCedula" = a."personCedula"
         LEFT JOIN persons olp ON olp.cedula = aca."attemptedLeaderCedula"
        WHERE a."leaderCedula" = $1
        ORDER BY p."lastName", aca."attemptedAt" DESC`,
      [leaderCedula],
    );

    return { ingresados: toIngresados(ingresadosRows), noIngresados: toNoIngresados(noIngresadosRows) };
  }

  // Mismo reporte pero sumado sobre TODOS los líderes de un coordinador.
  async findClaimsForCoordinator(coordinatorCedula: string) {
    const noIngresadosRows: NoIngresadoRow[] = await this.affiliatesRepository.manager.query(
      `SELECT aca."personCedula" AS cedula, p."firstName", p."lastName", aca."attemptedAt",
              a."leaderCedula" AS "ownerCedula", lp."firstName" AS "ownerFirstName", lp."lastName" AS "ownerLastName",
              cp."firstName" AS "ownerCoordinatorFirstName", cp."lastName" AS "ownerCoordinatorLastName"
         FROM affiliate_claim_attempts aca
         JOIN leaders al ON al."personCedula" = aca."attemptedLeaderCedula"
         JOIN persons p ON p.cedula = aca."personCedula"
         JOIN affiliates a ON a."personCedula" = aca."personCedula"
         LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
         LEFT JOIN persons lp ON lp.cedula = l."personCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
        WHERE al."coordinatorCedula" = $1
        ORDER BY aca."attemptedAt" DESC`,
      [coordinatorCedula],
    );

    const ingresadosRows: IngresadoRow[] = await this.affiliatesRepository.manager.query(
      `SELECT a."personCedula" AS cedula, p."firstName", p."lastName",
              a."leaderCedula", lp."firstName" AS "leaderFirstName", lp."lastName" AS "leaderLastName",
              aca."attemptedLeaderCedula" AS "otherLeaderCedula",
              olp."firstName" AS "otherLeaderFirstName", olp."lastName" AS "otherLeaderLastName", aca."attemptedAt"
         FROM affiliates a
         JOIN leaders l ON l."personCedula" = a."leaderCedula"
         JOIN persons p ON p.cedula = a."personCedula"
         JOIN persons lp ON lp.cedula = a."leaderCedula"
         JOIN affiliate_claim_attempts aca ON aca."personCedula" = a."personCedula"
         LEFT JOIN persons olp ON olp.cedula = aca."attemptedLeaderCedula"
        WHERE l."coordinatorCedula" = $1
        ORDER BY lp."lastName", p."lastName"`,
      [coordinatorCedula],
    );

    return { ingresados: toIngresados(ingresadosRows), noIngresados: toNoIngresados(noIngresadosRows) };
  }

  // Reporte del sistema completo, para Informes → Cruces: una fila por intento,
  // con los dos lados a la vez (quién ganó y quién perdió), lista para exportar.
  async findAllClaims() {
    const rows: ClaimConflictRow[] = await this.affiliatesRepository.manager.query(
      `SELECT aca."personCedula" AS cedula, p."firstName", p."lastName", aca."attemptedAt",
              a."leaderCedula" AS "winnerCedula", lp."firstName" AS "winnerFirstName", lp."lastName" AS "winnerLastName",
              l."coordinatorCedula" AS "winnerCoordinatorCedula", cp."firstName" AS "winnerCoordinatorFirstName", cp."lastName" AS "winnerCoordinatorLastName",
              aca."attemptedLeaderCedula" AS "loserCedula", alp."firstName" AS "loserFirstName", alp."lastName" AS "loserLastName",
              al."coordinatorCedula" AS "loserCoordinatorCedula", acp."firstName" AS "loserCoordinatorFirstName", acp."lastName" AS "loserCoordinatorLastName"
         FROM affiliate_claim_attempts aca
         JOIN persons p ON p.cedula = aca."personCedula"
         JOIN affiliates a ON a."personCedula" = aca."personCedula"
         LEFT JOIN leaders l ON l."personCedula" = a."leaderCedula"
         LEFT JOIN persons lp ON lp.cedula = l."personCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
         JOIN leaders al ON al."personCedula" = aca."attemptedLeaderCedula"
         JOIN persons alp ON alp.cedula = aca."attemptedLeaderCedula"
         LEFT JOIN persons acp ON acp.cedula = al."coordinatorCedula"
        ORDER BY aca."attemptedAt" DESC`,
    );

    return toClaimConflicts(rows);
  }

  // Editar datos y/o TRANSFERIR a otro líder (única forma de reasignar un
  // afiliado ahora que la carga masiva ya no lo hace sola por detrás — ver create/processBatch).
  async update(personCedula: string, data: UpdateAffiliateInput): Promise<Affiliate> {
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula });
    if (!affiliate) {
      throw new BadRequestException(`No existe un afiliado con cédula "${personCedula}"`);
    }

    if (data.leaderCedula && data.leaderCedula !== affiliate.leaderCedula) {
      const leader = await this.leadersRepository.findOneBy({ personCedula: data.leaderCedula });
      if (!leader) {
        throw new BadRequestException(`El Líder con cédula "${data.leaderCedula}" no existe`);
      }
      affiliate.leaderCedula = data.leaderCedula;
      await this.affiliatesRepository.save(affiliate);
    }

    const person = await this.peopleRepository.findOneBy({ cedula: personCedula });
    if (person) {
      if (data.firstName) person.firstName = normalizeUpperRequired(data.firstName);
      if (data.lastName) person.lastName = normalizeUpperRequired(data.lastName);
      if (data.phone !== undefined) person.phone = data.phone ? (cleanPhone(data.phone) ?? data.phone) : data.phone;
      if (data.phone2 !== undefined) person.phone2 = data.phone2 ? (cleanPhone(data.phone2) ?? data.phone2) : data.phone2;
      if (data.email !== undefined) person.email = data.email ? (cleanEmail(data.email) ?? data.email) : data.email;
      if (data.address !== undefined) person.address = cleanAddress(data.address) ?? person.address;
      if (data.neighborhood !== undefined) person.neighborhood = neighborhoodValue(data.neighborhood) ?? person.neighborhood;
      if (data.municipality !== undefined) person.municipality = municipalityValue(data.municipality) ?? person.municipality;
      if (data.birthDate !== undefined) person.birthDate = data.birthDate;
      if (data.sex !== undefined) person.sex = normalizeUpper(data.sex) ?? person.sex;
      await this.peopleRepository.save(person);
    }

    return this.affiliatesRepository.findOne({ where: { personCedula }, relations: ['person'] }) as Promise<Affiliate>;
  }

  // Un afiliado no tiene nada "debajo" — se puede borrar directo. Limpiamos
  // también su rastro en affiliate_claim_attempts, para no dejar filas huérfanas.
  // Queda el rastro de que se eliminó (con el motivo, si lo pusieron): si lo
  // vuelven a digitar, el verificador y el Admin lo ven.
  async remove(
    personCedula: string,
    removal: { byName?: string; reason?: RemovalReason | null; reasonNote?: string | null; source?: RemovalSource } = {},
  ): Promise<void> {
    const affiliate = await this.affiliatesRepository.findOneBy({ personCedula });
    if (!affiliate) {
      throw new BadRequestException(`No existe un afiliado con cédula "${personCedula}"`);
    }
    await this.removals?.record([personCedula], removal.source ?? 'ficha', removal.byName ?? 'Admin', {
      reason: removal.reason ?? null,
      reasonNote: removal.reasonNote ?? null,
    });
    await this.claimAttemptsRepository.delete({ personCedula });
    await this.affiliatesRepository.delete({ personCedula });
    await this.movements?.countEntry('affiliate', 'ficha', { removed: 1 }, removal.byName ?? null);
  }

  // «Eliminar otra vez» a varios desde Validación › Eliminados (punto 77). Solo los que hoy son afiliados y
  // tienen rastro de eliminados (los demás se saltan: ya no están o nunca se eliminaron). Cada uno deja otro
  // rastro: con el motivo de su última vez (same) o con el que se escogió para todos. Lo que tenían por revisar
  // queda visto. El código de seguridad y el respaldo los pone la ruta; Movimientos e Historial, el respaldo.
  async removeAgainMany(
    cedulas: string[],
    byName: string,
    motive: { same: boolean; reason: RemovalReason | null; reasonNote: string | null },
  ): Promise<{ removed: number; skipped: number }> {
    const unique = [...new Set(cedulas.filter(Boolean))];
    const current = await findInParts(unique, (part) =>
      this.affiliatesRepository.find({ select: { personCedula: true }, where: { personCedula: In(part) } }),
    );
    const latest = (await this.removals?.latestFor(current.map((a) => a.personCedula))) ?? new Map();
    const targets = current.map((a) => a.personCedula).filter((c) => latest.has(c));
    if (targets.length === 0) return { removed: 0, skipped: unique.length };
    const byCedula = motive.same
      ? new Map(targets.map((c) => [c, { reason: latest.get(c)?.reason ?? null, reasonNote: latest.get(c)?.reasonNote ?? null }]))
      : new Map();
    await this.removals?.record(targets, 'otra_vez', byName, motive.same ? {} : { reason: motive.reason, reasonNote: motive.reasonNote }, byCedula);
    await sumInParts(targets, async (part) => (await this.claimAttemptsRepository.delete({ personCedula: In(part) }))?.affected);
    const removed = await sumInParts(targets, async (part) => (await this.affiliatesRepository.delete({ personCedula: In(part) }))?.affected);
    await this.removals?.closeReturnsFor(targets);
    return { removed, skipped: unique.length - targets.length };
  }
}