import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { SystemSetting } from '../system/system-setting.entity.js';
import { cleanRequiredFieldsChange, ownFieldsText, readRequiredFields, type OwnFields, type RequiredFields } from './required-fields.rules.js';
import { RequiredFieldsService } from './required-fields.service.js';
import { oneAtATimeInQuota } from './digitizer-quota-lock.js';
import { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Group } from '../groups/group.entity.js';
import { AffiliatesService } from '../affiliates/affiliates.service.js';
import { LeadersService } from '../leaders/leaders.service.js';
import { CoordinatorsService } from '../coordinators/coordinators.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { schemaFor } from '../tenancy/entities.js';
import type { Campaign } from '../tenancy/campaign.entity.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { cleanEmail, normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';
import { municipalityValue } from '../shared/municipalities.js';
import { cleanAddress, cleanPhone } from '../shared/address-format.js';
import type { EntryOptions } from '../shared/entry-options.js';
import { existingPersonMessage, personRoles, rolesText, type PersonRole } from '../shared/person-roles.js';
import { DigitizerAssignment } from './digitizer-assignment.entity.js';
import { DigitizerRequest } from './digitizer-request.entity.js';
import { DigitizerAlert } from './digitizer-alert.entity.js';
import { RATE_LIMITS, RateLimiter, type RateKind } from './digitizer-rate.js';
import { DigitizerSheetsService } from './digitizer-sheets.service.js';
import { PersonPhotoService } from '../people/person-photo.service.js';
import {
  DigitizerScope,
  assignmentData,
  cleanIds,
  cleanRequest,
  cleanUndo,
  colombiaDayStart,
  looseCoveredBy,
  parseScope,
  planMove,
  quotaAfterApproval,
  scopeText,
  MAX_REQUEST,
  type AssignmentData,
} from './digitizer-rules.js';
import { neighborhoodValue } from '../neighborhoods/neighborhood-registry.js';
import { assembleDigitizerDays, DIGITIZER_DAYS_SQL, DIGITIZER_TYPED_SQL, FROM_SHEET, REGISTERED_INSTANT, syncDigitizerPeriods } from './digitizer-activity.js';
import { plazoList } from './coordinator-activity.js';
import {
  cleanHistoryFilters,
  dayText,
  DIGITIZER_KINDS,
  DIGITIZER_STATE_TEXT,
  digitizerHistorySql,
  historyFileName,
  HISTORY_EXPORT_PART,
  HISTORY_PAGE,
  hourText,
  inRange,
  isoDayText,
  rangeSql,
  searchSql,
  WHAT_TEXT,
  workbook,
  type HistoryFilters,
} from './activity-history.js';
import { colombiaDay, digitizerMode } from './digitizer-sheets.rules.js';
import { readSheet, SMALL_LIMITS, type SheetSource } from '../shared/spreadsheet-reader.js';
import {
  EXCEL_SHEET,
  IMPORT_CHUNK,
  MAX_EXCEL_ROWS,
  applyFileOrder,
  cellphoneError,
  cleanImportRows,
  excelRows,
  leaderCedulaOf,
  placeAffiliate,
  type RowCheck,
} from './digitizer-excel.rules.js';

// Digitadores: ayudantes que el Admin de una campaña (Edil o Concejal) crea
// para que le digiten su base — casa a casa o desde la casa —, dentro del
// cupo que le aprueba el Super Admin.
//
// - El Admin pide ("Pedir digitadores") y el Super Admin aprueba o no
//   (DigitizerRequest, en public). Aprobar suma al cupo de la campaña.
// - El Admin crea a cada digitador, escoge qué puede digitar (afiliados por
//   defecto; líderes o coordinadores si hace falta) y le asigna coordinadores
//   completos o líderes sueltos (DigitizerAssignment).
// - El digitador solo ve esos líderes y digita sus afiliados — los que sean.
//   Nunca pisa los datos de alguien que ya estaba, no repite una cédula y
//   corrige solo lo suyo. Lo que digita queda con su nombre ("Digitado por").

export interface CurrentUser {
  username: string;
  personCedula: string;
  role: string;
}

export interface PersonInput {
  cedula?: string;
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
}

const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');
const MIN_ACCESS_MS = 59 * 60 * 1000;

// La fecha de registro como instante, y si un afiliado entró por una planilla
// suya: ver digitizer-activity.ts (los usa también el calendario de actividad)

// El cruce del Excel del digitador al subirlo: sin el nombre del dueño (ver addAffiliate)
const CROSS_WITHOUT_OWNER = 'Es de otro líder: queda anotado como cruce';

@Injectable()
export class DigitizersService {
  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Person) private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Leader) private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(Coordinator) private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(AffiliateClaimAttempt) private readonly claimAttemptsRepository: Repository<AffiliateClaimAttempt>,
    @InjectRepository(Group) private readonly groupsRepository: Repository<Group>,
    @InjectRepository(DigitizerAssignment) private readonly assignmentsRepository: Repository<DigitizerAssignment>,
    @InjectRepository(DigitizerRequest) private readonly requestsRepository: Repository<DigitizerRequest>,
    @InjectRepository(DigitizerAlert) private readonly alertsRepository: Repository<DigitizerAlert>,
    private readonly usersService: UsersService,
    private readonly affiliatesService: AffiliatesService,
    private readonly leadersService: LeadersService,
    private readonly coordinatorsService: CoordinatorsService,
    private readonly sheets: DigitizerSheetsService,
    private readonly tenancy: TenancyService,
    private readonly main: DataSource,
    private readonly personPhotos: PersonPhotoService,
    // Al final y opcional: las pruebas que arman el servicio a mano no cambian (ver requiredFields)
    @Optional() @InjectRepository(SystemSetting) private readonly settingsRepository?: Repository<SystemSetting>,
    // Lo de cada persona «a su medida» (punto 92); opcional por lo mismo
    @Optional() private readonly requiredFieldsService?: RequiredFieldsService,
  ) {}

  // Freno a «revisar cédula», «anotar cruce» y revisar su Excel (ver digitizer-rate.ts)
  private readonly rate = new RateLimiter();

  private async limit(user: User, kind: RateKind) {
    const out = this.rate.hit(`${this.tenancy.currentCampaignId() ?? 0}:${user.username}:${kind}`, RATE_LIMITS[kind]);
    if (out.ok) return;
    if (out.firstBlock) await this.alertsRepository.save(this.alertsRepository.create({ username: user.username, kind }));
    throw new HttpException(RATE_LIMITS[kind].message, HttpStatus.TOO_MANY_REQUESTS);
  }

  // Los coordinadores que verifica cada digitador (ver CoordinatorDigitService).
  // Lo pendiente se cuenta de una sola pasada y se reparte por coordinador (antes
  // era una cuenta por coordinador: con 300 y 250 mil afiliados, 1,1 s → 0,02 s).
  // username: solo el de ese digitador (su calendario).
  private async verifyLoad(
    now: Date,
    username?: string,
  ): Promise<Map<string, { coordinators: Array<{ cedula: string; name: string }>; toVerify: number; today: number }>> {
    const [coordinators, today]: [Array<Record<string, any>>, Array<{ verifiedBy: string; n: number }>] = await Promise.all([
      this.coordinatorsRepository.query(
        `SELECT c.verifier, c."personCedula" AS cedula, p."firstName", p."lastName", coalesce(t.n, 0)::int AS "toVerify"
           FROM coordinators c
           LEFT JOIN persons p ON p.cedula = c."personCedula"
           LEFT JOIN (SELECT s."fromCoordinator" AS cedula, count(*) AS n
                        FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
                       WHERE d.pending AND d."verifyStatus" = 'pending' AND s."fromCoordinator" IS NOT NULL
                       GROUP BY 1) t ON t.cedula = c."personCedula"
          WHERE c.verifier IS NOT NULL ${username ? 'AND c.verifier = $1' : ''}
          ORDER BY p."firstName", p."lastName"`,
        username ? [username] : [],
      ),
      this.coordinatorsRepository.query(
        `SELECT "verifiedBy", count(*)::int AS n FROM digitizer_drafts
          WHERE "verifiedAt" >= $1 AND "verifiedBy" IS NOT NULL ${username ? 'AND "verifiedBy" = $2' : ''} GROUP BY "verifiedBy"`,
        username ? [colombiaDayStart(now), username] : [colombiaDayStart(now)],
      ),
    ]);
    const out = new Map<string, { coordinators: Array<{ cedula: string; name: string }>; toVerify: number; today: number }>();
    const entry = (username: string) => {
      if (!out.has(username)) out.set(username, { coordinators: [], toVerify: 0, today: 0 });
      return out.get(username)!;
    };
    for (const c of coordinators) {
      const e = entry(c.verifier);
      e.coordinators.push({ cedula: c.cedula, name: fullName(c.firstName, c.lastName) || c.cedula });
      e.toVerify += c.toVerify;
    }
    for (const t of today) entry(t.verifiedBy).today = t.n;
    return out;
  }

  // Las veces que el freno paró a cada digitador en los últimos 7 días (su tarjeta)
  private async alertsByUsername(): Promise<Map<string, { count: number; lastAt: Date }>> {
    const rows: Array<{ username: string; count: number; lastAt: Date }> = await this.alertsRepository.query(
      `SELECT username, count(*)::int AS count, max(at) AS "lastAt" FROM digitizer_alerts WHERE at > now() - interval '7 days' GROUP BY username`,
    );
    return new Map(rows.map((r) => [r.username, { count: r.count, lastAt: r.lastAt }]));
  }

  // ================= El Admin de la campaña =================

  private currentCampaign(): Campaign {
    const id = this.tenancy.currentCampaignId();
    const campaign = id === undefined ? undefined : this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('No se encontró la campaña');
    return campaign;
  }

  private async digitizerUsers(): Promise<User[]> {
    return this.usersRepository.find({ where: { role: 'digitador' }, relations: ['person'] });
  }

  // Lo que hace cada digitador: cuántos hoy y en total (afiliados, líderes y coordinadores).
  // username: solo los de él (su pantalla lo pide en cada guardado; así va por
  // los índices de enteredBy y no recorre lo de todos).
  private async countsByUsername(now = new Date(), username?: string): Promise<Map<string, { today: number; total: number }>> {
    const who = (alias: string) => (username ? `${alias}."enteredBy" = $2` : `${alias}."enteredBy" IS NOT NULL`);
    // Con lo que lleva en planillas (modo planilla), a la hora en que lo digitó
    const rows: Array<{ enteredBy: string; today: number; total: number }> = await this.usersRepository.query(
      `SELECT x."enteredBy", count(*)::int AS total, (count(*) FILTER (WHERE x.at >= $1::timestamptz))::int AS today
         FROM (SELECT a."enteredBy", ${REGISTERED_INSTANT('a')} AS at FROM affiliates a WHERE ${who('a')} AND NOT ${FROM_SHEET('a')}
               UNION ALL SELECT l."enteredBy", ${REGISTERED_INSTANT('l')} FROM leaders l WHERE ${who('l')}
               UNION ALL SELECT c."enteredBy", ${REGISTERED_INSTANT('c')} FROM coordinators c WHERE ${who('c')}
               UNION ALL SELECT d."enteredBy", d."createdAt" FROM digitizer_drafts d${username ? ` WHERE ${who('d')}` : ''}) x
        GROUP BY x."enteredBy"`,
      username ? [colombiaDayStart(now).toISOString(), username] : [colombiaDayStart(now).toISOString()],
    );
    return new Map(rows.map((r) => [r.enteredBy, { today: r.today, total: r.total }]));
  }

  private async assignmentRows(digitizerCedulas?: string[]) {
    const rows: Array<Record<string, any>> = await this.assignmentsRepository.query(
      `SELECT da.id, da."digitizerCedula", da."coordinatorCedula", da."leaderCedula",
              cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
              l."coordinatorCedula" AS "leaderCoordinator", lcp."firstName" AS "lcFirst", lcp."lastName" AS "lcLast",
              (CASE WHEN da."coordinatorCedula" IS NOT NULL
                    THEN (SELECT count(*) FROM leaders x WHERE x."coordinatorCedula" = da."coordinatorCedula") END)::int AS leaders,
              (CASE WHEN da."coordinatorCedula" IS NOT NULL
                    THEN (SELECT count(*) FROM affiliates a JOIN leaders l3 ON l3."personCedula" = a."leaderCedula"
                           WHERE l3."coordinatorCedula" = da."coordinatorCedula" AND a."enteredBy" = u.username)
                         + (SELECT count(*) FROM digitizer_drafts d JOIN leaders l4 ON l4."personCedula" = d."leaderCedula"
                             WHERE l4."coordinatorCedula" = da."coordinatorCedula" AND d."enteredBy" = u.username AND d.result IS DISTINCT FROM 'new')
                    ELSE (SELECT count(*) FROM affiliates a WHERE a."leaderCedula" = da."leaderCedula" AND a."enteredBy" = u.username)
                         + (SELECT count(*) FROM digitizer_drafts d
                             WHERE d."leaderCedula" = da."leaderCedula" AND d."enteredBy" = u.username AND d.result IS DISTINCT FROM 'new') END)::int AS typed
         FROM digitizer_assignments da
         JOIN users u ON u."personCedula" = da."digitizerCedula" AND u.role = 'digitador'
         LEFT JOIN coordinators c ON c."personCedula" = da."coordinatorCedula"
         LEFT JOIN persons cp ON cp.cedula = da."coordinatorCedula"
         LEFT JOIN leaders l ON l."personCedula" = da."leaderCedula"
         LEFT JOIN persons lp ON lp.cedula = da."leaderCedula"
         LEFT JOIN persons lcp ON lcp.cedula = l."coordinatorCedula"
        WHERE (da."coordinatorCedula" IS NULL OR c."personCedula" IS NOT NULL)
          AND (da."leaderCedula" IS NULL OR l."personCedula" IS NOT NULL)
          ${digitizerCedulas ? 'AND da."digitizerCedula" = ANY($1)' : ''}
        ORDER BY da."createdAt", da.id`,
      digitizerCedulas ? [digitizerCedulas] : [],
    );
    return rows.map((r) =>
      r.coordinatorCedula
        ? {
            id: r.id,
            digitizerCedula: r.digitizerCedula,
            kind: 'coordinator' as const,
            coordinatorCedula: r.coordinatorCedula,
            name: fullName(r.coordFirst, r.coordLast),
            leaders: r.leaders,
            typed: r.typed,
          }
        : {
            id: r.id,
            digitizerCedula: r.digitizerCedula,
            kind: 'leader' as const,
            leaderCedula: r.leaderCedula,
            name: fullName(r.leaderFirst, r.leaderLast),
            coordinatorCedula: r.leaderCoordinator,
            coordinatorName: fullName(r.lcFirst, r.lcLast),
            typed: r.typed,
          },
    );
  }

  private requestView(r: DigitizerRequest | null) {
    if (!r) return null;
    return {
      id: r.id,
      status: r.status,
      count: r.count,
      approvedCount: r.approvedCount,
      until: r.until,
      reason: r.reason,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt,
      decidedAt: r.decidedAt,
    };
  }

  // Cada líder que le toca a cada digitador (por su coordinador completo o suelto), sin repetir
  private static readonly ALL_LEADERS = `
    SELECT da."digitizerCedula", l."personCedula" AS "leaderCedula" FROM digitizer_assignments da
      JOIN leaders l ON l."coordinatorCedula" = da."coordinatorCedula"
    UNION
    SELECT da."digitizerCedula", l."personCedula" FROM digitizer_assignments da
      JOIN leaders l ON l."personCedula" = da."leaderCedula"`;

  // Por digitador: cuántos líderes le tocan y en cuántos ya digitó algo
  // (afiliados o planillas), igual que «Empezado» en su pantalla
  private async leaderCoverage(): Promise<Map<string, { leaders: number; started: number }>> {
    const rows: Array<{ digitizerCedula: string; leaders: number; started: number }> = await this.assignmentsRepository.query(
      `SELECT m."digitizerCedula", count(*)::int AS leaders,
              (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM affiliates a WHERE a."leaderCedula" = m."leaderCedula" AND a."enteredBy" = u.username)
                                   OR EXISTS (SELECT 1 FROM digitizer_drafts d WHERE d."leaderCedula" = m."leaderCedula" AND d."enteredBy" = u.username)))::int AS started
         FROM (${DigitizersService.ALL_LEADERS}) m
         JOIN users u ON u."personCedula" = m."digitizerCedula" AND u.role = 'digitador'
        GROUP BY m."digitizerCedula"`,
    );
    return new Map(rows.map((r) => [r.digitizerCedula, { leaders: r.leaders, started: r.started }]));
  }

  // Cargas › Digitadores (y la tarjeta de Manual): cupo, la última solicitud y el equipo
  async overview(me?: CurrentUser, now = new Date()) {
    const campaign = this.currentCampaign();
    const [users, counts, assignments, lastRequest, admin, pendingByUser, coverage, alerts, verifying] = await Promise.all([
      this.digitizerUsers(),
      this.countsByUsername(now),
      this.assignmentRows(),
      this.requestsRepository.findOne({ where: { campaignId: campaign.id }, order: { createdAt: 'DESC', id: 'DESC' } }),
      me ? this.usersRepository.findOne({ where: { username: me.username } }) : null,
      this.sheets.openByDigitizer(),
      this.leaderCoverage(),
      this.alertsByUsername(),
      this.verifyLoad(now),
    ]);
    // Los campos obligatorios a su medida (punto 92)
    const own = this.requiredFieldsService
      ? await this.requiredFieldsService.ownMap('digitizer', users.map((u) => u.personCedula))
      : new Map<string, OwnFields>();
    const digitizers = users
      .map((u) => ({
        personCedula: u.personCedula,
        username: u.username,
        name: fullName(u.person?.firstName, u.person?.lastName),
        firstName: u.person?.firstName ?? '',
        lastName: u.person?.lastName ?? '',
        scope: parseScope(u.digitizerScope),
        suspended: !!u.suspendedAt,
        accessUntil: u.accessUntil,
        lastSeenAt: u.lastSeenAt,
        today: counts.get(u.username)?.today ?? 0,
        total: counts.get(u.username)?.total ?? 0,
        assignments: assignments.filter((a) => a.digitizerCedula === u.personCedula),
        // «Le toca»: cuántos líderes (sin repetir) y en cuántos ya digitó algo
        leaders: coverage.get(u.personCedula)?.leaders ?? 0,
        started: coverage.get(u.personCedula)?.started ?? 0,
        // Modo planilla: lo que tiene sin revisar (se avisa antes de quitarlo)
        pending: pendingByUser.get(u.username) ?? { sheets: 0, affiliates: 0 },
        // Las veces que consultó más rápido de lo humano esta semana (ver digitizer-rate.ts)
        alerts: alerts.get(u.username) ?? { count: 0, lastAt: null },
        // Con el permiso «Verificar»: los coordinadores que le tocan, cuánto le falta y cuántos lleva hoy
        verifying: verifying.get(u.username) ?? { coordinators: [], toVerify: 0, today: 0 },
        own: own.get(u.personCedula) ?? {},
        ownText: ownFieldsText(own.get(u.personCedula) ?? {}),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const sheets = this.sheets.settings();
    return {
      quota: campaign.digitizerQuota ?? 0,
      used: digitizers.length,
      requestsEnabled: campaign.digitizerRequestsEnabled !== false,
      // Modo planilla: si está habilitado, el modo, las columnas del Excel y cuántas hay por revisar
      // (aunque lo hayan apagado: lo que quedó pendiente se sigue revisando)
      // fromCoordinators: planillas de coordinadores que digitan (van siempre a planillas, aunque el modo esté apagado)
      sheets: { ...sheets, open: await this.sheets.openCount(), fromCoordinators: await this.sheets.coordinatorSheetsCount() },
      request: this.requestView(lastRequest),
      digitizers,
      cardDismissed: admin?.digitizerCardDismissed ?? null,
    };
  }

  // La × de la tarjeta de Cargas › Manual (key null = "Deshacer")
  async dismissCard(me: CurrentUser, keyInput: unknown) {
    const key = typeof keyInput === 'string' && keyInput.trim() ? keyInput.trim().slice(0, 60) : null;
    await this.usersRepository.update({ username: me.username }, { digitizerCardDismissed: key });
    return { cardDismissed: key };
  }

  // Coordinadores y líderes para asignar (livianos). Quién tiene qué lo arma
  // la pantalla con las asignaciones de cada digitador (overview).
  async assignable() {
    const [coordinators, leaders] = await Promise.all([
      this.coordinatorsRepository.query(
        `SELECT c."personCedula" AS cedula, p."firstName", p."lastName",
                (SELECT count(*) FROM leaders l WHERE l."coordinatorCedula" = c."personCedula")::int AS leaders
           FROM coordinators c LEFT JOIN persons p ON p.cedula = c."personCedula"`,
      ),
      this.leadersRepository.query(
        `SELECT l."personCedula" AS cedula, p."firstName", p."lastName", l."coordinatorCedula"
           FROM leaders l LEFT JOIN persons p ON p.cedula = l."personCedula"`,
      ),
    ]);
    return {
      coordinators: coordinators
        .map((c: any) => ({ cedula: c.cedula, name: fullName(c.firstName, c.lastName), leaders: c.leaders }))
        .sort((a: any, b: any) => a.name.localeCompare(b.name, 'es')),
      leaders: leaders
        .map((l: any) => ({ cedula: l.cedula, name: fullName(l.firstName, l.lastName), coordinatorCedula: l.coordinatorCedula }))
        .sort((a: any, b: any) => a.name.localeCompare(b.name, 'es')),
    };
  }

  private parseAccessUntil(input: unknown, now: Date): Date | null {
    if (input === null || input === undefined || input === '') return null;
    const until = new Date(String(input));
    if (Number.isNaN(until.getTime())) throw new BadRequestException('Esa fecha no es válida');
    if (until.getTime() < now.getTime() + MIN_ACCESS_MS) throw new BadRequestException('El plazo mínimo es 1 hora desde ahora');
    return until;
  }

  async createDigitizer(input: { firstName?: string; lastName?: string; scope?: unknown; accessUntil?: unknown }, now = new Date()) {
    const firstName = String(input.firstName ?? '').trim();
    const lastName = String(input.lastName ?? '').trim();
    if (!firstName || !lastName) throw new BadRequestException('Escribe el nombre y el apellido');
    const scope = scopeText(input.scope);
    if (!scope) throw new BadRequestException('Marca qué puede digitar');
    const accessUntil = this.parseAccessUntil(input.accessUntil, now);

    const campaign = this.currentCampaign();
    // Contar y crear, de a uno por campaña (ver digitizer-quota-lock.ts)
    const credentials = await oneAtATimeInQuota(this.main, campaign.id, async () => {
      const used = await this.usersRepository.count({ where: { role: 'digitador' } });
      const quota = campaign.digitizerQuota ?? 0;
      if (used >= quota) {
        throw new BadRequestException(
          quota === 0 ? 'Todavía no tienes digitadores aprobados. Pídelos primero.' : `Ya creaste los ${quota} digitadores aprobados. Pide más.`,
        );
      }
      const created = await this.usersService.createDigitizer(normalizeUpperRequired(firstName), normalizeUpperRequired(lastName));
      await this.usersRepository.update({ personCedula: created.personCedula }, { digitizerScope: scope, accessUntil });
      return created;
    });
    await syncDigitizerPeriods(this.usersRepository, now);
    return { ...credentials, scope: parseScope(scope), accessUntil };
  }

  private async digitizerByCedula(cedula: string): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { personCedula: cedula, role: 'digitador' }, relations: ['person'] });
    if (!user) throw new NotFoundException('Ese digitador no existe');
    return user;
  }

  async updateDigitizer(cedula: string, input: { firstName?: string; lastName?: string; scope?: unknown; accessUntil?: unknown }, now = new Date()) {
    const user = await this.digitizerByCedula(cedula);
    if (input.firstName !== undefined || input.lastName !== undefined) {
      const firstName = String(input.firstName ?? user.person?.firstName ?? '').trim();
      const lastName = String(input.lastName ?? user.person?.lastName ?? '').trim();
      if (!firstName || !lastName) throw new BadRequestException('Escribe el nombre y el apellido');
      await this.peopleRepository.update({ cedula }, { firstName: normalizeUpperRequired(firstName), lastName: normalizeUpperRequired(lastName) });
    }
    const patch: Partial<User> = {};
    if (input.scope !== undefined) {
      const scope = scopeText(input.scope);
      if (!scope) throw new BadRequestException('Marca qué puede digitar');
      patch.digitizerScope = scope;
    }
    if (input.accessUntil !== undefined) patch.accessUntil = this.parseAccessUntil(input.accessUntil, now);
    if (Object.keys(patch).length) await this.usersRepository.update({ personCedula: cedula }, patch);
    if ('accessUntil' in patch) await syncDigitizerPeriods(this.usersRepository, now);
    return { ok: true };
  }

  async setSuspended(cedula: string, suspend: boolean) {
    await this.digitizerByCedula(cedula);
    return this.usersService.setSuspended([cedula], suspend);
  }

  async resetPassword(cedula: string) {
    await this.digitizerByCedula(cedula);
    return this.usersService.resetPassword(cedula);
  }

  // El calendario de actividad de un digitador (📅 en Equipo): los plazos de
  // su cuenta y lo de cada día de toda la campaña (ver digitizer-activity.ts)
  async activityOf(cedula: string, now = new Date()) {
    const user = await this.digitizerByCedula(cedula);
    await syncDigitizerPeriods(this.usersRepository, now);
    const [rows, periods, coordinators, waiting, settings]: [any[], any[], Array<{ cedula: string; name: string }>, Array<{ n: number }>, any[]] =
      await Promise.all([
        this.usersRepository.query(DIGITIZER_DAYS_SQL, [user.username]),
        this.usersRepository.query(`SELECT id, "startedAt", until, "endedAt", inferred FROM digitizer_periods WHERE username = $1 ORDER BY "startedAt", id`, [
          user.username,
        ]),
        this.usersRepository.query(
          `SELECT DISTINCT ca."coordinatorCedula" AS cedula, trim(coalesce(p."firstName", '') || ' ' || coalesce(p."lastName", '')) AS name
             FROM coordinator_activity ca LEFT JOIN persons p ON p.cedula = ca."coordinatorCedula"
            WHERE ca."actorUsername" = $1 AND ca."actorRole" = 'verifier'`,
          [user.username],
        ),
        // Lo de sus planillas que espera que el admin lo integre
        this.usersRepository.query(
          `SELECT count(*)::int AS n FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
            WHERE d."enteredBy" = $1 AND s."fromCoordinator" IS NULL AND d.pending AND s.status = 'open'`,
          [user.username],
        ),
        this.usersRepository.query(`SELECT "loginDaysSince" AS since FROM system_settings WHERE id = 1`),
      ]);
    const names = new Map(coordinators.map((c) => [c.cedula, c.name || c.cedula]));
    // Las campañas que verificó antes de integrarlas, por su nombre
    const sources: Array<{ sourceId: number }> = await this.usersRepository.query(
      `SELECT DISTINCT "sourceId" FROM campaign_verify_activity WHERE username = $1`,
      [user.username],
    );
    for (const s of sources) names.set(`campaign:${s.sourceId}`, this.tenancy.findCampaign(s.sourceId)?.name ?? 'otra campaña');
    const verifying = (await this.verifyLoad(now, user.username)).get(user.username);
    return {
      digitizer: {
        cedula,
        username: user.username,
        name: fullName(user.person?.firstName, user.person?.lastName) || user.username,
        scope: parseScope(user.digitizerScope),
        suspended: !!user.suspendedAt,
        accessUntil: user.accessUntil ?? null,
        verifying: verifying?.coordinators ?? [],
        waiting: waiting[0]?.n ?? 0,
      },
      plazos: plazoList(periods, now),
      days: assembleDigitizerDays(rows, names),
      since: settings[0]?.since ?? null,
      today: colombiaDay(now),
    };
  }

  // «Ver los 84»: lo que digitó ese día (de a 100), con en qué va cada uno
  async typedOn(cedula: string, dayInput: unknown, offsetInput: unknown) {
    const user = await this.digitizerByCedula(cedula);
    const day = typeof dayInput === 'string' ? dayInput.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('Ese día no es válido');
    const offset = Math.max(0, Math.trunc(Number(offsetInput) || 0));
    const [rows, counted]: [Array<Record<string, any>>, Array<{ total: number }>] = await Promise.all([
      this.usersRepository.query(DIGITIZER_TYPED_SQL(false), [user.username, day, offset]),
      this.usersRepository.query(DIGITIZER_TYPED_SQL(true), [user.username, day]),
    ]);
    return {
      total: counted[0]?.total ?? 0,
      items: rows.map((r) => ({ cedula: r.cedula, name: fullName(r.firstName, r.lastName) || r.cedula, kind: r.kind, at: r.at, state: r.state })),
    };
  }

  // «Historial» (junto al calendario): todo lo que digitó y lo que verificó, lo más nuevo primero, de a
  // HISTORY_PAGE, con cuántos hay de cada cosa (con los mismos filtros, sin el de qué hizo)
  async historyOf(cedula: string, query: Record<string, unknown> = {}) {
    const user = await this.digitizerByCedula(cedula);
    const f = cleanHistoryFilters(query);
    const { sql, params } = await this.historySql(user.username, f);
    const kind = f.kind && (DIGITIZER_KINDS as readonly string[]).includes(f.kind) ? f.kind : null;
    const [counted, rows] = await Promise.all([
      this.usersRepository.query(`SELECT x.kind, count(*)::int AS n FROM (${sql}) x GROUP BY 1`, params) as Promise<Array<{ kind: string; n: number }>>,
      this.historyRows(sql, params, kind, HISTORY_PAGE, f.offset),
    ]);
    const counts = { typed: counted.find((c) => c.kind === 'typed')?.n ?? 0, verified: counted.find((c) => c.kind === 'verified')?.n ?? 0 };
    return { total: kind ? counts[kind as 'typed' | 'verified'] : counts.typed + counts.verified, counts: { all: counts.typed + counts.verified, ...counts }, page: HISTORY_PAGE, items: rows };
  }

  // «Descargar» › Excel: «Por día», «Todo lo que digitó» y «Lo que verificó» (por partes) y «Plazos»
  async historyExcel(cedula: string, query: Record<string, unknown> = {}) {
    const f = cleanHistoryFilters(query);
    const activity = await this.activityOf(cedula);
    const days = activity.days.filter((d) => inRange(d.day, f.from, f.to));
    const perDay = days.map((d) => ({
      Día: isoDayText(d.day),
      Digitó: d.typed,
      Afiliados: d.affiliates,
      Líderes: d.leaders,
      Coordinadores: d.coordinators,
      'A la base': d.inBase,
      'Ya eran de otro líder': d.crossed,
      'Verificó: aprobó': d.approved,
      'Verificó: no entra': d.notIn,
      'Verificó: devolvió': d.returned,
      'De otra campaña': d.otherCampaign,
      'Entró a la app': d.login ? 'Sí' : 'No',
      'Primera hora': hourText(d.firstAt),
      'Última hora': hourText(d.lastAt),
    }));
    const { sql, params } = await this.historySql(activity.digitizer.username, { ...f, q: '' });
    const typed: Array<Record<string, unknown>> = [];
    const verified: Array<Record<string, unknown>> = [];
    for (const kind of ['typed', 'verified'] as const) {
      for (let offset = 0; ; offset += HISTORY_EXPORT_PART) {
        const part = await this.historyRows(sql, params, kind, HISTORY_EXPORT_PART, offset);
        for (const r of part)
          (kind === 'typed' ? typed : verified).push({
            Día: dayText(r.at),
            Hora: hourText(r.at),
            Cédula: r.cedula,
            Nombre: r.name,
            Qué: WHAT_TEXT[r.what] ?? r.what,
            ...(kind === 'verified' ? { De: r.place ?? '' } : {}),
            'Cómo va': DIGITIZER_STATE_TEXT[r.state] ?? r.state,
          });
        if (part.length < HISTORY_EXPORT_PART) break;
      }
    }
    const plazos = activity.plazos
      .filter((p) => (!f.to || p.from <= f.to) && (!f.from || !p.to || p.to >= f.from))
      .map((p) => {
        const inside = activity.days.filter((d) => d.day >= p.from && (!p.to || d.day <= p.to));
        return {
          Desde: isoDayText(p.from),
          Hasta: p.to ? isoDayText(p.to) : 'Sin fecha de cierre',
          Estado: p.open ? 'Abierto' : 'Cerrado',
          'Días que digitó': inside.filter((d) => d.typed > 0).length,
          Digitó: inside.reduce((sum, d) => sum + d.typed, 0),
          Verificó: inside.reduce((sum, d) => sum + d.approved + d.notIn + d.returned, 0),
        };
      });
    return {
      buffer: workbook([
        { name: 'Por día', rows: perDay },
        { name: 'Todo lo que digitó', rows: typed },
        { name: 'Lo que verificó', rows: verified },
        { name: 'Plazos', rows: plazos },
      ]),
      fileName: historyFileName(activity.digitizer.name, f.from, f.to),
    };
  }

  // Las campañas cuya gente se ve en lo que verificaron los digitadores de esta: las que HOY se verifican para entrar a
  // esta, con la verificación prendida y la campaña de origen activa. Si el Super Admin la apaga o suspende la campaña
  // de origen, sus cédulas y nombres ya no se ven aquí; el calendario sigue con los números (hallazgo n.º 81)
  private async verifiedSources(campaignId: number | undefined): Promise<Array<{ id: number; name: string }>> {
    const sources: Array<{ sourceId: number }> = await this.main.query(
      `SELECT "sourceId" FROM public.campaign_verify_setups WHERE "destinationId" = $1 AND enabled`,
      [campaignId ?? null],
    );
    return sources
      .map((s) => ({ id: s.sourceId, campaign: this.tenancy.findCampaign(s.sourceId) }))
      .filter((s) => Number.isInteger(s.id) && s.campaign?.active && s.campaign.name)
      .map((s) => ({ id: s.id, name: s.campaign!.name }));
  }

  // La lista de todo (ver digitizerHistorySql) con la búsqueda y las fechas
  private async historySql(username: string, f: HistoryFilters) {
    const params: unknown[] = [username];
    // Lo verificado de otra campaña: solo de las que HOY se verifican para entrar a esta, y solo lo decidido para
    // esta. Si el Super Admin pasó esa verificación a otro destino, su gente ya no se ve aquí (hallazgo n.º 10)
    const campaignId = this.tenancy.currentCampaignId();
    const union = digitizerHistorySql(await this.verifiedSources(campaignId), params, campaignId);
    const where = rangeSql('x.at', params, f.from, f.to);
    const search = searchSql(f.q, params, 'x.cedula', 'x."firstName"', 'x."lastName"');
    if (search) where.push(search);
    return { sql: `SELECT * FROM (${union}) x${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`, params };
  }

  private async historyRows(sql: string, params: unknown[], kind: string | null, limit: number, offset: number) {
    const all = [...params];
    let filtered = sql;
    if (kind) {
      all.push(kind);
      filtered = `SELECT * FROM (${sql}) k WHERE k.kind = $${all.length}`;
    }
    const rows: Array<Record<string, any>> = await this.usersRepository.query(
      `${filtered} ORDER BY at DESC NULLS LAST, cedula LIMIT ${Math.trunc(limit)} OFFSET ${Math.trunc(offset)}`,
      all,
    );
    return rows.map((r) => ({
      kind: r.kind as string,
      what: r.what as string,
      cedula: r.cedula as string,
      name: fullName(r.firstName, r.lastName) || r.cedula,
      at: r.at as Date | null,
      state: r.state as string,
      place: (r.place as string | null) ?? null,
    }));
  }

  // «Ver los N» de lo que verificó un día de otra campaña (antes de
  // integrarla en esta): cada persona con lo que quedó decidido. Se lee de la
  // campaña de origen; solo de una que se verifica para entrar a esta.
  async verifiedOn(cedula: string, dayInput: unknown, sourceIdInput: unknown, offsetInput: unknown) {
    const user = await this.digitizerByCedula(cedula);
    const day = typeof dayInput === 'string' ? dayInput.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('Ese día no es válido');
    const sourceId = Math.trunc(Number(sourceIdInput));
    const campaignId = this.tenancy.currentCampaignId();
    // Solo mientras se verifica (prendida y con la campaña de origen activa; hallazgo n.º 81)
    if (!Number.isInteger(sourceId) || !(await this.verifiedSources(campaignId)).some((s) => s.id === sourceId))
      throw new NotFoundException('Esa campaña no se verifica para entrar a esta');
    const offset = Math.max(0, Math.trunc(Number(offsetInput) || 0));
    const S = `"campaign_${sourceId}"`;
    const where = `FROM ${S}.campaign_verify_records v JOIN ${S}.persons p ON p.cedula = v.cedula
                   WHERE v."decidedBy" = $1 AND v.status <> 'pending' AND (v."decidedAt" AT TIME ZONE 'America/Bogota')::date = $2::date
                     AND v."destinationId" = ${Math.trunc(Number(campaignId))}`;
    const [rows, counted]: [Array<Record<string, any>>, Array<{ total: number }>] = await Promise.all([
      this.main.query(`SELECT v.cedula, p."firstName", p."lastName", v.status, v."decidedAt" ${where} ORDER BY v."decidedAt", v.cedula LIMIT 100 OFFSET $3`, [
        user.username,
        day,
        offset,
      ]),
      this.main.query(`SELECT count(*)::int AS total ${where}`, [user.username, day]),
    ]);
    return {
      total: counted[0]?.total ?? 0,
      items: rows.map((r) => ({ cedula: r.cedula, name: fullName(r.firstName, r.lastName) || r.cedula, status: r.status, at: r.decidedAt })),
    };
  }

  // Quitar a un digitador libera su cupo. Lo que digitó se queda (con su nombre).
  // Queda en «Eliminados» con sus asignaciones guardadas, que se le quitan (ver
  // RemovedAccountsService.archive) y vuelven si se recupera (punto 49).
  async removeDigitizer(cedula: string) {
    await this.digitizerByCedula(cedula);
    const result = await this.usersService.deleteByPersonCedula(cedula);
    if (!result.recoverable) await this.assignmentsRepository.delete({ digitizerCedula: cedula });
    return result;
  }

  // Le asigna coordinadores completos y/o líderes sueltos. Dos digitadores
  // pueden tener lo mismo; se salta lo que ese mismo digitador ya tiene.
  async assign(cedula: string, coordinatorCedulas: unknown, leaderCedulas: unknown) {
    const clean = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map((c) => String(c).trim()).filter(Boolean))];
    const coords = clean(coordinatorCedulas);
    const leaders = clean(leaderCedulas);
    if (coords.length + leaders.length === 0) throw new BadRequestException('Escoge un coordinador o un líder');
    const user = await this.digitizerByCedula(cedula);
    const scope = parseScope(user.digitizerScope);
    if (!scope.affiliates && !scope.leaders) {
      throw new BadRequestException('Este digitador solo digita coordinadores: no necesita asignaciones');
    }

    const [existing, coordinatorRows, leaderRows] = await Promise.all([
      this.assignmentsRepository.find({ where: { digitizerCedula: cedula } }),
      coords.length ? this.coordinatorsRepository.find({ where: { personCedula: In(coords) }, relations: ['person'] }) : [],
      leaders.length ? this.leadersRepository.find({ where: { personCedula: In(leaders) }, relations: ['person'] }) : [],
    ]);
    const hasCoordinator = new Set(existing.filter((a) => a.coordinatorCedula).map((a) => a.coordinatorCedula));
    const hasLeader = new Set(existing.filter((a) => a.leaderCedula).map((a) => a.leaderCedula));
    const skipped: Array<{ cedula: string; name: string; reason: string }> = [];
    const toCreate: Array<Partial<DigitizerAssignment>> = [];

    const coordByCedula = new Map(coordinatorRows.map((c) => [c.personCedula, c]));
    for (const c of coords) {
      const row = coordByCedula.get(c);
      const name = row ? fullName(row.person?.firstName, row.person?.lastName) : c;
      if (!row) skipped.push({ cedula: c, name, reason: 'no es coordinador' });
      else if (hasCoordinator.has(c)) skipped.push({ cedula: c, name, reason: 'ya lo tiene' });
      else {
        hasCoordinator.add(c);
        toCreate.push({ digitizerCedula: cedula, coordinatorCedula: c, leaderCedula: null });
      }
    }
    if (!scope.affiliates && leaders.length) {
      for (const l of leaders) skipped.push({ cedula: l, name: l, reason: 'digita líderes: se le asignan coordinadores' });
    } else {
      const leaderByCedula = new Map(leaderRows.map((l) => [l.personCedula, l]));
      for (const l of leaders) {
        const row = leaderByCedula.get(l);
        const name = row ? fullName(row.person?.firstName, row.person?.lastName) : l;
        if (!row) skipped.push({ cedula: l, name, reason: 'no es líder' });
        else if (hasLeader.has(l)) skipped.push({ cedula: l, name, reason: 'ya lo tiene' });
        else if (hasCoordinator.has(row.coordinatorCedula)) skipped.push({ cedula: l, name, reason: 'ya tiene a su coordinador completo' });
        else {
          hasLeader.add(l);
          toCreate.push({ digitizerCedula: cedula, coordinatorCedula: null, leaderCedula: l });
        }
      }
    }
    // Si le llega un coordinador completo, sobran sus sueltos de ese coordinador
    const newCoordinators = toCreate.flatMap((r) => (r.coordinatorCedula ? [r.coordinatorCedula] : []));
    let covered: number[] = [];
    if (newCoordinators.length) {
      const coordinatorOf = await this.coordinatorOfLeaders(existing.flatMap((a) => (a.leaderCedula ? [a.leaderCedula] : [])));
      covered = looseCoveredBy(existing, cedula, newCoordinators, (l) => coordinatorOf.get(l));
    }
    if (toCreate.length || covered.length) {
      await this.tenancy.currentDataSource().transaction(async (m) => {
        const repo = m.getRepository(DigitizerAssignment);
        if (covered.length) await repo.delete({ id: In(covered) });
        if (toCreate.length) await repo.save(toCreate.map((row) => repo.create(row)));
      });
    }
    return { assigned: toCreate.length, skipped };
  }

  // El coordinador de cada líder (para no dejar sueltos que ya cubre un coordinador completo)
  private async coordinatorOfLeaders(leaderCedulas: string[]): Promise<Map<string, string>> {
    if (leaderCedulas.length === 0) return new Map();
    const rows = await this.leadersRepository.find({ where: { personCedula: In([...new Set(leaderCedulas)]) }, select: { personCedula: true, coordinatorCedula: true } });
    return new Map(rows.map((l) => [l.personCedula, l.coordinatorCedula]));
  }

  // «Quitar marcados» (o uno): devuelve en `undo` cómo volver a ponerlos
  async removeAssignments(idsInput: unknown) {
    const ids = cleanIds(idsInput);
    if (!ids) throw new BadRequestException('Marca lo que quieres quitar');
    const rows = await this.assignmentsRepository.find({ where: { id: In(ids) } });
    if (rows.length) await this.assignmentsRepository.delete({ id: In(rows.map((r) => r.id)) });
    return { removed: rows.length, undo: { remove: [], add: rows.map(assignmentData) } };
  }

  // «Pasar a otro digitador» (ver planMove). Lo que ya digitó cada uno queda
  // a su nombre. Devuelve en `undo` cómo dejarlo como estaba.
  async moveAssignments(idsInput: unknown, toInput: unknown) {
    const ids = cleanIds(idsInput);
    if (!ids) throw new BadRequestException('Marca lo que quieres pasar');
    const target = await this.digitizerByCedula(typeof toInput === 'string' ? toInput.trim() : '');
    const scope = parseScope(target.digitizerScope);
    if (!scope.affiliates && !scope.leaders) throw new BadRequestException('Ese digitador solo digita coordinadores: no necesita asignaciones');
    const rows = await this.assignmentsRepository.find({ where: [{ id: In(ids) }, { digitizerCedula: target.personCedula }] });
    const coordinatorOf = await this.coordinatorOfLeaders(rows.flatMap((r) => (r.leaderCedula ? [r.leaderCedula] : [])));
    const plan = planMove(rows, ids, target.personCedula, (l) => coordinatorOf.get(l), scope.affiliates);
    const removing = new Set(plan.removeIds);
    const removed = rows.filter((r) => removing.has(r.id));
    const created = await this.tenancy.currentDataSource().transaction(async (m) => {
      const repo = m.getRepository(DigitizerAssignment);
      if (plan.removeIds.length) await repo.delete({ id: In(plan.removeIds) });
      return plan.add.length ? repo.save(plan.add.map((row) => repo.create(row))) : [];
    });
    return { moved: plan.moved, skipped: plan.skipped.length, undo: { remove: created.map((r) => r.id), add: removed.map(assignmentData) } };
  }

  // «Deshacer» después de quitar o pasar: borra lo que se creó y vuelve a
  // poner lo que se quitó (si el digitador, el coordinador o el líder siguen ahí)
  async undoAssignments(input: unknown) {
    const plan = cleanUndo(input);
    if (!plan) throw new BadRequestException('No hay nada que deshacer');
    const coordinatorCedulas = [...new Set(plan.add.flatMap((r) => (r.coordinatorCedula ? [r.coordinatorCedula] : [])))];
    const leaderCedulas = [...new Set(plan.add.flatMap((r) => (r.leaderCedula ? [r.leaderCedula] : [])))];
    const [users, coordinators, leaders] = await Promise.all([
      this.digitizerUsers(),
      coordinatorCedulas.length ? this.coordinatorsRepository.find({ where: { personCedula: In(coordinatorCedulas) }, select: { personCedula: true } }) : [],
      leaderCedulas.length ? this.leadersRepository.find({ where: { personCedula: In(leaderCedulas) }, select: { personCedula: true } }) : [],
    ]);
    const isDigitizer = new Set(users.map((u) => u.personCedula));
    const isCoordinator = new Set(coordinators.map((c) => c.personCedula));
    const isLeader = new Set(leaders.map((l) => l.personCedula));
    const valid = plan.add.filter(
      (r) => isDigitizer.has(r.digitizerCedula) && (r.coordinatorCedula ? isCoordinator.has(r.coordinatorCedula) : isLeader.has(r.leaderCedula ?? '')),
    );
    const key = (r: AssignmentData) => `${r.digitizerCedula}|${r.coordinatorCedula ?? ''}|${r.leaderCedula ?? ''}`;
    const restored = await this.tenancy.currentDataSource().transaction(async (m) => {
      const repo = m.getRepository(DigitizerAssignment);
      if (plan.remove.length) await repo.delete({ id: In(plan.remove) });
      if (valid.length === 0) return 0;
      const existing = await repo.find({ where: { digitizerCedula: In([...new Set(valid.map((r) => r.digitizerCedula))]) } });
      const have = new Set(existing.map(key));
      const fresh = valid.filter((r) => !have.has(key(r)) && have.add(key(r)));
      if (fresh.length) await repo.save(fresh.map((r) => repo.create(r)));
      return fresh.length;
    });
    return { restored };
  }

  // Descarga «líderes por digitador» (Excel/PDF de Asignaciones): una fila
  // por cada líder que le toca a cada uno, con el contacto de su coordinador.
  async assignmentRoster() {
    const rows: Array<Record<string, any>> = await this.assignmentsRepository.query(
      `SELECT m."digitizerCedula", l."personCedula" AS "leaderCedula", lp."firstName", lp."lastName",
              lp.phone AS "leaderPhone", lp.neighborhood AS "leaderNeighborhood",
              cp."firstName" AS "cFirst", cp."lastName" AS "cLast", cp.phone AS "coordinatorPhone",
              (SELECT count(*) FROM affiliates a WHERE a."leaderCedula" = l."personCedula" AND a."personCedula" <> l."personCedula")::int AS affiliates,
              ((SELECT count(*) FROM affiliates a WHERE a."leaderCedula" = l."personCedula" AND a."enteredBy" = u.username)
               + (SELECT count(*) FROM digitizer_drafts d
                   WHERE d."leaderCedula" = l."personCedula" AND d."enteredBy" = u.username AND d.result IS DISTINCT FROM 'new'))::int AS typed
         FROM (${DigitizersService.ALL_LEADERS}) m
         JOIN users u ON u."personCedula" = m."digitizerCedula" AND u.role = 'digitador'
         JOIN leaders l ON l."personCedula" = m."leaderCedula"
         LEFT JOIN persons lp ON lp.cedula = l."personCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"`,
    );
    return rows
      .map((r) => ({
        digitizerCedula: r.digitizerCedula as string,
        leaderCedula: r.leaderCedula as string,
        leaderName: fullName(r.firstName, r.lastName),
        leaderPhone: (r.leaderPhone as string | null) ?? null,
        leaderNeighborhood: (r.leaderNeighborhood as string | null) ?? null,
        coordinatorName: fullName(r.cFirst, r.cLast),
        coordinatorPhone: (r.coordinatorPhone as string | null) ?? null,
        affiliates: r.affiliates as number,
        typed: r.typed as number,
      }))
      .sort((a, b) => a.coordinatorName.localeCompare(b.coordinatorName, 'es') || a.leaderName.localeCompare(b.leaderName, 'es'));
  }

  async unassign(id: number) {
    const result = await this.assignmentsRepository.delete({ id });
    return { deleted: (result.affected ?? 0) > 0 };
  }

  // "Pedir digitadores": una solicitud esperando a la vez
  async createRequest(input: { count?: unknown; until?: unknown; reason?: unknown }, me: CurrentUser, now = new Date()) {
    const cleaned = cleanRequest(input, now);
    if ('error' in cleaned) throw new BadRequestException(cleaned.error);
    const campaign = this.currentCampaign();
    if (campaign.digitizerRequestsEnabled === false) throw new ForbiddenException('Por ahora esta opción no está habilitada para tu campaña');
    const pending = await this.requestsRepository.findOne({ where: { campaignId: campaign.id, status: 'pending' } });
    if (pending) throw new BadRequestException('Ya tienes una solicitud esperando respuesta');
    const user = await this.usersRepository.findOne({ where: { username: me.username }, relations: ['person'] });
    const saved = await this.requestsRepository.save(
      this.requestsRepository.create({
        campaignId: campaign.id,
        requestedBy: me.username,
        requestedByName: fullName(user?.person?.firstName, user?.person?.lastName) || null,
        count: cleaned.count,
        until: cleaned.until,
        reason: cleaned.reason,
        status: 'pending',
      }),
    );
    return this.requestView(saved);
  }

  // ================= El Super Admin =================

  // Cuántos digitadores tiene y cuántos afiliados, campaña por campaña
  // Por campaña: cuántos digitadores tiene, sus afiliados y cuánto digitaron hoy
  private async campaignStats(ids: number[], now = new Date()): Promise<Map<number, { digitizers: number; affiliates: number; today: number }>> {
    const known = ids.filter((id) => this.tenancy.findCampaign(id));
    if (known.length === 0) return new Map();
    const sql = known
      .map((id) => {
        const s = `"${schemaFor(id)}"`;
        const todayIn = (table: string, extra = '') =>
          `(SELECT count(*)::int FROM ${s}.${table} x WHERE x."enteredBy" IS NOT NULL AND ${REGISTERED_INSTANT('x')} >= $1::timestamptz ${extra})`;
        // Lo de las planillas cuenta a la hora en que se digitó (ver FROM_SHEET)
        const draftsToday = `(SELECT count(*)::int FROM ${s}.digitizer_drafts d WHERE d."createdAt" >= $1::timestamptz)`;
        return `SELECT ${id} AS id, (SELECT count(*)::int FROM ${s}.users WHERE role = 'digitador') AS digitizers,
                       (SELECT count(*)::int FROM ${s}.affiliates) AS affiliates,
                       ${todayIn('affiliates', `AND NOT ${FROM_SHEET('x', `${s}.`)}`)} + ${todayIn('leaders')} + ${todayIn('coordinators')} + ${draftsToday} AS today`;
      })
      .join(' UNION ALL ');
    const rows: Array<{ id: number; digitizers: number; affiliates: number; today: number }> = await this.main.query(sql, [
      colombiaDayStart(now).toISOString(),
    ]);
    return new Map(rows.map((r) => [Number(r.id), { digitizers: r.digitizers, affiliates: r.affiliates, today: r.today }]));
  }

  async listRequests() {
    await this.tenancy.refreshCampaigns();
    const [pending, decided] = await Promise.all([
      this.requestsRepository.find({ where: { status: 'pending' }, order: { createdAt: 'ASC', id: 'ASC' } }),
      this.requestsRepository.find({ where: { status: In(['approved', 'rejected']) }, order: { decidedAt: 'DESC', id: 'DESC' }, take: 20 }),
    ]);
    const campaigns = this.tenancy.listCampaigns();
    const stats = await this.campaignStats(campaigns.map((c) => c.id));
    const view = (r: DigitizerRequest) => {
      const campaign = this.tenancy.findCampaign(r.campaignId);
      return {
        ...this.requestView(r),
        requestedBy: r.requestedBy,
        requestedByName: r.requestedByName,
        campaign: campaign
          ? { id: campaign.id, name: campaign.name, type: campaign.type, quota: campaign.digitizerQuota ?? 0, ...stats.get(campaign.id) }
          : null,
      };
    };
    return {
      pendingCount: pending.length,
      pending: pending.map(view),
      decided: decided.map(view),
      // Cada campaña con lo suyo de digitación (Super Admin › Digitación)
      campaigns: campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        active: c.active,
        quota: c.digitizerQuota ?? 0,
        requestsEnabled: c.digitizerRequestsEnabled !== false,
        sheetsEnabled: !!c.digitizerSheetsEnabled,
        // Cómo entra lo digitado hoy (el Super Admin lo ve; punto 77)
        mode: digitizerMode(c),
        digitizers: stats.get(c.id)?.digitizers ?? 0,
        today: stats.get(c.id)?.today ?? 0,
      })),
    };
  }

  private async pendingRequest(id: number): Promise<DigitizerRequest> {
    const request = await this.requestsRepository.findOneBy({ id });
    if (!request) throw new NotFoundException('Esa solicitud no existe');
    if (request.status !== 'pending') throw new BadRequestException('Esa solicitud ya se respondió');
    return request;
  }

  async approve(id: number, countInput: unknown, now = new Date()) {
    const request = await this.pendingRequest(id);
    const count = countInput === undefined || countInput === null || countInput === '' ? request.count : Number(countInput);
    if (!Number.isInteger(count) || count < 1 || count > MAX_REQUEST) throw new BadRequestException(`Aprueba entre 1 y ${MAX_REQUEST}`);
    await this.tenancy.refreshCampaigns();
    const campaign = this.tenancy.findCampaign(request.campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña ya no existe');
    const quota = quotaAfterApproval(campaign.digitizerQuota ?? 0, count);
    await this.tenancy.updateCampaign(campaign.id, { digitizerQuota: quota });
    request.status = 'approved';
    request.approvedCount = count;
    request.decidedAt = now;
    await this.requestsRepository.save(request);
    return { ...this.requestView(request), quota };
  }

  async reject(id: number, noteInput: unknown, now = new Date()) {
    const request = await this.pendingRequest(id);
    request.status = 'rejected';
    request.decisionNote = typeof noteInput === 'string' && noteInput.trim() ? noteInput.trim().slice(0, 500) : null;
    request.decidedAt = now;
    await this.requestsRepository.save(request);
    return this.requestView(request);
  }

  // El cupo de una campaña, sin que lo pida (nunca menos de los que ya creó)
  async setQuota(campaignId: number, quotaInput: unknown) {
    await this.tenancy.refreshCampaigns();
    const campaign = this.tenancy.findCampaign(campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    const quota = Number(quotaInput);
    if (!Number.isInteger(quota) || quota < 0 || quota > MAX_REQUEST) throw new BadRequestException(`El cupo va de 0 a ${MAX_REQUEST}`);
    const used = (await this.campaignStats([campaignId])).get(campaignId)?.digitizers ?? 0;
    if (quota < used) {
      const created = used === 1 ? '1 digitador creado' : `${used} digitadores creados`;
      throw new BadRequestException(`Esa campaña ya tiene ${created}: para bajar el cupo, primero quita a alguno`);
    }
    await this.tenancy.updateCampaign(campaignId, { digitizerQuota: quota });
    return { quota, used };
  }
  // ---- Super Admin: los usuarios de digitación de una campaña ----

  private platformCampaign(campaignId: number): Campaign {
    const campaign = this.tenancy.findCampaign(campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    return campaign;
  }

  // Apagar o prender la invitación (y la solicitud) para esa campaña
  async setRequestsEnabled(campaignId: number, enabled: unknown) {
    this.platformCampaign(campaignId);
    if (typeof enabled !== 'boolean') throw new BadRequestException('Falta decir si se prende o se apaga');
    await this.tenancy.updateCampaign(campaignId, { digitizerRequestsEnabled: enabled });
    return { requestsEnabled: enabled };
  }

  // Sus digitadores, con lo que lleva cada uno (sin asignaciones: eso es del Admin)
  async campaignDigitizers(campaignId: number) {
    this.platformCampaign(campaignId);
    return this.tenancy.run(campaignId, async () => {
      const { quota, used, requestsEnabled, digitizers } = await this.overview();
      return {
        quota,
        used,
        requestsEnabled,
        digitizers: digitizers.map(({ personCedula, username, name, suspended, accessUntil, lastSeenAt, today, total }) => ({
          personCedula,
          username,
          name,
          suspended,
          accessUntil,
          lastSeenAt,
          today,
          total,
        })),
      };
    });
  }

  async platformSetSuspended(campaignId: number, cedula: string, suspend: boolean) {
    this.platformCampaign(campaignId);
    return this.tenancy.run(campaignId, () => this.setSuspended(cedula, suspend));
  }

  // Quitarlo libera el cupo; lo que digitó se queda en la base de la campaña
  async platformRemove(campaignId: number, cedula: string) {
    this.platformCampaign(campaignId);
    return this.tenancy.run(campaignId, () => this.removeDigitizer(cedula));
  }


  // ================= El Digitador =================

  private async meUser(me: CurrentUser): Promise<User & { scope: DigitizerScope }> {
    const user = await this.usersRepository.findOne({ where: { username: me.username, role: 'digitador' }, relations: ['person'] });
    if (!user) throw new ForbiddenException('Tu cuenta ya no es de digitador');
    return Object.assign(user, { scope: parseScope(user.digitizerScope) });
  }

  // roles: los de la persona si ya estaba en la base (ver personRoles). Sus
  // datos solo se protegen si tiene algún rol; sin rol (p. ej. un afiliado que
  // se eliminó), queda con lo que escribió el digitador.
  private entryOptions(user: User, roles: PersonRole[] | null = null): EntryOptions {
    return {
      keepExistingPerson: !!roles?.length,
      enteredBy: { username: user.username, name: fullName(user.person?.firstName, user.person?.lastName) || user.username },
    };
  }

  async me(me: CurrentUser, now = new Date()) {
    const user = await this.meUser(me);
    const counts = (await this.countsByUsername(now, user.username)).get(user.username) ?? { today: 0, total: 0 };
    return {
      username: user.username,
      name: fullName(user.person?.firstName, user.person?.lastName),
      scope: user.scope,
      today: counts.today,
      total: counts.total,
      campaign: this.tenancy.findCampaign(this.tenancy.currentCampaignId() ?? -1)?.name ?? null,
      // 'sheets': sus afiliados van a planillas que el Admin revisa; columns: las del Excel que descarga
      mode: this.sheets.mode(),
      columns: this.sheets.settings().columns,
      // Si ya tiene planillas (aunque el Admin haya vuelto al modo directo), ve «Mi trabajo»
      hasSheets: await this.sheets.hasSheets(user.username),
      // Los campos del afiliado que no puede dejar vacíos (punto 86; los pide la pantalla)
      // (con lo suyo, si el Admin le puso campos a su medida: punto 92)
      requiredFields: this.requiredFieldsService
        ? await this.requiredFieldsService.effective('digitizer', user.personCedula)
        : (await this.requiredFields()).digitizer,
    };
  }

  // ---- «Campos obligatorios al digitar afiliados» (punto 86, ver required-fields.rules.ts) ----

  async requiredFields(): Promise<RequiredFields> {
    const setting = await this.settingsRepository?.findOneBy({ id: 1 });
    return readRequiredFields(setting?.requiredAffiliateFields ?? null);
  }

  // body: { coordinator?, leader?, digitizer? } con la lista completa de cada grupo (la ruta pide el código de seguridad)
  async updateRequiredFields(body: unknown): Promise<RequiredFields> {
    if (!this.settingsRepository) throw new BadRequestException('No se pudo guardar');
    const next = cleanRequiredFieldsChange(body, await this.requiredFields());
    if ('error' in next) throw new BadRequestException(next.error);
    let setting = await this.settingsRepository.findOneBy({ id: 1 });
    if (!setting) setting = this.settingsRepository.create({ id: 1 });
    setting.requiredAffiliateFields = { coordinator: [...next.coordinator], leader: [...next.leader], digitizer: [...next.digitizer] };
    await this.settingsRepository.save(setting);
    return next;
  }

  // SQL con los líderes que le tocan (de sus coordinadores completos o sueltos). $1 = su cédula.
  private static readonly MY_LEADERS = `
    SELECT l."personCedula" FROM leaders l
      JOIN digitizer_assignments da ON da."coordinatorCedula" = l."coordinatorCedula" AND da."digitizerCedula" = $1
    UNION
    SELECT da."leaderCedula" FROM digitizer_assignments da
      JOIN leaders l ON l."personCedula" = da."leaderCedula"
     WHERE da."digitizerCedula" = $1`;

  // Sus líderes con sus cifras, en una sola pasada por tabla (con 1.000
  // líderes y meses de trabajo, contar líder por líder tardaba segundos)
  async myLeaders(me: CurrentUser) {
    const user = await this.meUser(me);
    if (!user.scope.affiliates) return [];
    const rows: Array<Record<string, any>> = await this.leadersRepository.query(
      `WITH m AS (${DigitizersService.MY_LEADERS}),
            coord AS (SELECT x."coordinatorCedula", count(*)::int AS n FROM leaders x
                       WHERE x."coordinatorCedula" IN (SELECT l."coordinatorCedula" FROM leaders l JOIN m ON m."personCedula" = l."personCedula")
                       GROUP BY 1),
            aff AS (SELECT a."leaderCedula", (count(*) FILTER (WHERE a."personCedula" <> a."leaderCedula"))::int AS n
                      FROM affiliates a JOIN m ON m."personCedula" = a."leaderCedula" GROUP BY 1),
            mine AS (SELECT a."leaderCedula", count(*)::int AS n, max(${REGISTERED_INSTANT('a')}) FILTER (WHERE NOT ${FROM_SHEET('a')}) AS "lastAt"
                       FROM affiliates a JOIN m ON m."personCedula" = a."leaderCedula" WHERE a."enteredBy" = $2 GROUP BY 1),
            drafts AS (SELECT d."leaderCedula", (count(*) FILTER (WHERE d.result IS DISTINCT FROM 'new'))::int AS n, max(d."createdAt") AS "lastAt"
                         FROM digitizer_drafts d JOIN m ON m."personCedula" = d."leaderCedula" WHERE d."enteredBy" = $2 GROUP BY 1)
       SELECT l."personCedula" AS cedula, lp."firstName", lp."lastName", l."coordinatorCedula",
              cp."firstName" AS "cFirst", cp."lastName" AS "cLast",
              coalesce(coord.n, 0) AS "coordinatorLeaders",
              coalesce(aff.n, 0) AS affiliates,
              coalesce(mine.n, 0) + coalesce(drafts.n, 0) AS mine,
              GREATEST(mine."lastAt", drafts."lastAt") AS "lastAt",
              NOT EXISTS (SELECT 1 FROM digitizer_assignments d2 WHERE d2."digitizerCedula" = $1 AND d2."coordinatorCedula" = l."coordinatorCedula") AS loose
         FROM leaders l
         JOIN m ON m."personCedula" = l."personCedula"
         LEFT JOIN coord ON coord."coordinatorCedula" = l."coordinatorCedula"
         LEFT JOIN aff ON aff."leaderCedula" = l."personCedula"
         LEFT JOIN mine ON mine."leaderCedula" = l."personCedula"
         LEFT JOIN drafts ON drafts."leaderCedula" = l."personCedula"
         LEFT JOIN persons lp ON lp.cedula = l."personCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"`,
      [user.personCedula, user.username],
    );
    return rows
      .map((r) => ({
        cedula: r.cedula,
        name: fullName(r.firstName, r.lastName),
        coordinatorCedula: r.coordinatorCedula,
        coordinatorName: fullName(r.cFirst, r.cLast),
        // Cuántos líderes tiene su coordinador (para «10 de sus 18»)
        coordinatorLeaders: r.coordinatorLeaders,
        affiliates: r.affiliates,
        mine: r.mine,
        lastAt: r.lastAt,
        loose: r.loose,
      }))
      .sort((a, b) => a.coordinatorName.localeCompare(b.coordinatorName, 'es') || a.name.localeCompare(b.name, 'es'));
  }

  async myCoordinators(me: CurrentUser) {
    const user = await this.meUser(me);
    if (!user.scope.leaders) return [];
    const rows: Array<Record<string, any>> = await this.coordinatorsRepository.query(
      `SELECT c."personCedula" AS cedula, p."firstName", p."lastName",
              (SELECT count(*) FROM leaders l WHERE l."coordinatorCedula" = c."personCedula")::int AS leaders,
              (SELECT count(*) FROM leaders l WHERE l."coordinatorCedula" = c."personCedula" AND l."enteredBy" = $2)::int AS mine
         FROM coordinators c
         JOIN digitizer_assignments da ON da."coordinatorCedula" = c."personCedula" AND da."digitizerCedula" = $1
         LEFT JOIN persons p ON p.cedula = c."personCedula"`,
      [user.personCedula, user.username],
    );
    return rows
      .map((r) => ({ cedula: r.cedula, name: fullName(r.firstName, r.lastName), leaders: r.leaders, mine: r.mine }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async myGroups(me: CurrentUser) {
    const user = await this.meUser(me);
    if (!user.scope.coordinators) return [];
    const groups = await this.groupsRepository.find();
    return groups.map((g) => ({ code: g.code, name: g.name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  private async assertLeaderInScope(user: User, leaderCedula: string) {
    const rows: unknown[] = await this.leadersRepository.query(
      `SELECT 1 FROM (${DigitizersService.MY_LEADERS}) m WHERE m."personCedula" = $2 LIMIT 1`,
      [user.personCedula, leaderCedula],
    );
    if (rows.length === 0) throw new ForbiddenException('Ese líder no está entre los tuyos');
  }

  private async assertCoordinatorInScope(user: User, coordinatorCedula: string) {
    const found = await this.assignmentsRepository.findOne({ where: { digitizerCedula: user.personCedula, coordinatorCedula } });
    if (!found) throw new ForbiddenException('Ese coordinador no está entre los tuyos');
  }

  // Lo digitado en una planilla (afiliados de un líder): lo suyo completo,
  // lo de otros solo el nombre (no ve datos de gente que no digitó).
  async leaderEntries(me: CurrentUser, leaderCedula: string) {
    const user = await this.meUser(me);
    if (!user.scope.affiliates) throw new ForbiddenException('No digitas afiliados');
    await this.assertLeaderInScope(user, leaderCedula);
    const rows: Array<Record<string, any>> = await this.affiliatesRepository.query(
      `SELECT a."personCedula" AS cedula, p."firstName", p."lastName", p.phone, p.address, p.neighborhood, p.municipality,
              a."enteredBy", a."enteredByName", ${REGISTERED_INSTANT('a')} AS "registeredAt"
         FROM affiliates a LEFT JOIN persons p ON p.cedula = a."personCedula"
        WHERE a."leaderCedula" = $1 AND a."personCedula" <> $1
        ORDER BY a."registeredAt" DESC`,
      [leaderCedula],
    );
    return rows.map((r) => this.entryView(r, user.username));
  }

  // Modo planilla: lo pendiente de un líder (ver DigitizerSheetsService)
  async leaderDrafts(me: CurrentUser, leaderCedula: string) {
    const user = await this.meUser(me);
    if (!user.scope.affiliates) throw new ForbiddenException('No digitas afiliados');
    await this.assertLeaderInScope(user, leaderCedula);
    return this.sheets.leaderDrafts(user.username, leaderCedula);
  }

  // Los líderes de un coordinador (para quien digita líderes): igual
  async coordinatorEntries(me: CurrentUser, coordinatorCedula: string) {
    const user = await this.meUser(me);
    if (!user.scope.leaders) throw new ForbiddenException('No digitas líderes');
    await this.assertCoordinatorInScope(user, coordinatorCedula);
    const rows: Array<Record<string, any>> = await this.leadersRepository.query(
      `SELECT l."personCedula" AS cedula, p."firstName", p."lastName", p.phone, p.phone2, p.email, p.address, p.neighborhood,
              p.municipality, to_char(p."birthDate", 'YYYY-MM-DD') AS "birthDate", p.sex, l."enteredBy", l."enteredByName", ${REGISTERED_INSTANT('l')} AS "registeredAt"
         FROM leaders l LEFT JOIN persons p ON p.cedula = l."personCedula"
        WHERE l."coordinatorCedula" = $1
        ORDER BY l."registeredAt" DESC`,
      [coordinatorCedula],
    );
    return rows.map((r) => this.entryView(r, user.username));
  }

  // Los coordinadores que él digitó (para quien digita coordinadores)
  async myCoordinatorEntries(me: CurrentUser) {
    const user = await this.meUser(me);
    if (!user.scope.coordinators) throw new ForbiddenException('No digitas coordinadores');
    const rows: Array<Record<string, any>> = await this.coordinatorsRepository.query(
      `SELECT c."personCedula" AS cedula, p."firstName", p."lastName", p.phone, p.phone2, p.email, p.address, p.neighborhood,
              p.municipality, to_char(p."birthDate", 'YYYY-MM-DD') AS "birthDate", p.sex, c."groupCode", g.name AS "groupName", c."enteredBy", c."enteredByName",
              ${REGISTERED_INSTANT('c')} AS "registeredAt"
         FROM coordinators c LEFT JOIN persons p ON p.cedula = c."personCedula" LEFT JOIN groups g ON g.code = c."groupCode"
        WHERE c."enteredBy" = $1
        ORDER BY c."registeredAt" DESC`,
      [user.username],
    );
    return rows.map((r) => ({ ...this.entryView(r, user.username), groupName: r.groupName ?? null }));
  }

  private entryView(r: Record<string, any>, username: string) {
    const mine = r.enteredBy === username;
    const base = { name: fullName(r.firstName, r.lastName), mine, by: mine ? null : (r.enteredByName ?? null), registeredAt: r.registeredAt };
    if (!mine) return base;
    return {
      ...base,
      cedula: r.cedula,
      firstName: r.firstName,
      lastName: r.lastName,
      phone: r.phone ?? null,
      phone2: r.phone2 ?? null,
      email: r.email ?? null,
      address: r.address ?? null,
      neighborhood: r.neighborhood ?? null,
      municipality: r.municipality ?? null,
      birthDate: r.birthDate ?? null,
      sex: r.sex ?? null,
    };
  }

  // Al escribir la cédula, antes de llenar lo demás: ¿ya está con este líder
  // (o coordinador)? ¿es de otro? Si es nueva no hay nada que decir.
  async check(me: CurrentUser, kind: string, cedulaInput: string, parent: string) {
    const user = await this.meUser(me);
    await this.limit(user, 'check');
    const cedula = String(cedulaInput ?? '').trim();
    const invalid = cedulaValidationError(cedula);
    if (invalid) return { status: 'invalid', message: invalid };

    if (kind === 'affiliate') {
      if (!user.scope.affiliates) throw new ForbiddenException('No digitas afiliados');
      await this.assertLeaderInScope(user, parent);
      const existing = await this.affiliatesRepository.findOne({ where: { personCedula: cedula } });
      if (existing) {
        if (existing.leaderCedula === parent) return { status: 'same', mine: existing.enteredBy === user.username, by: existing.enteredByName ?? null };
        const leader = await this.peopleRepository.findOneBy({ cedula: existing.leaderCedula });
        return { status: 'other', parentName: fullName(leader?.firstName, leader?.lastName) };
      }
      // En una planilla pendiente (modo planilla): suya o de otro digitador
      const pending = await this.sheets.pendingFor(cedula);
      if (!pending) return this.newCheck(cedula);
      const mine = pending.enteredBy === user.username;
      return {
        status: pending.leaderCedula === parent ? 'pending-same' : 'pending-other',
        mine,
        by: mine ? null : pending.by,
        parentName: pending.leaderName,
      };
    }
    if (kind === 'leader') {
      if (!user.scope.leaders) throw new ForbiddenException('No digitas líderes');
      await this.assertCoordinatorInScope(user, parent);
      const existing = await this.leadersRepository.findOne({ where: { personCedula: cedula } });
      if (!existing) return this.newCheck(cedula);
      if (existing.coordinatorCedula === parent) return { status: 'same', mine: existing.enteredBy === user.username, by: existing.enteredByName ?? null };
      const coordinator = await this.peopleRepository.findOneBy({ cedula: existing.coordinatorCedula });
      return { status: 'other', parentName: fullName(coordinator?.firstName, coordinator?.lastName) };
    }
    if (kind === 'coordinator') {
      if (!user.scope.coordinators) throw new ForbiddenException('No digitas coordinadores');
      const existing = await this.coordinatorsRepository.findOne({ where: { personCedula: cedula }, relations: ['group'] });
      if (!existing) return this.newCheck(cedula);
      return { status: 'same', mine: existing.enteredBy === user.username, by: existing.enteredByName ?? null, parentName: existing.group?.name ?? null };
    }
    throw new BadRequestException('Tipo inválido');
  }

  private personData(input: PersonInput) {
    return {
      cedula: String(input.cedula ?? '').trim(),
      firstName: String(input.firstName ?? '').trim(),
      lastName: String(input.lastName ?? '').trim(),
      phone: input.phone || undefined,
      phone2: input.phone2 || undefined,
      email: cleanEmail(input.email),
      address: input.address || undefined,
      neighborhood: input.neighborhood || undefined,
      municipality: input.municipality || undefined,
      birthDate: input.birthDate || undefined,
      sex: input.sex || undefined,
    };
  }

  private requireNames(data: { firstName: string; lastName: string }) {
    if (!data.firstName || !data.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
  }

  // kept: ya estaba en la base con otro rol y sus datos no cambiaron. Va el
  // nombre que de verdad tiene, para que la pantalla no muestre el que se escribió
  private async keptResult(cedula: string): Promise<{ kept: true; name?: string }> {
    const person = await this.peopleRepository.findOneBy({ cedula });
    return { kept: true, name: fullName(person?.firstName, person?.lastName) || undefined };
  }

  // «Nueva» para el aviso de la cédula: si ya está en la base con algún rol,
  // se avisa antes de escribir que sus datos no cambian
  private async newCheck(cedula: string) {
    const roles = await personRoles(this.peopleRepository.manager, cedula);
    return roles?.length ? { status: 'new', existingAs: rolesText(roles) } : { status: 'new' };
  }

  async createAffiliate(me: CurrentUser, input: PersonInput & { leaderCedula?: string }) {
    const user = await this.meUser(me);
    if (!user.scope.affiliates) throw new ForbiddenException('No digitas afiliados');
    const out = await this.addAffiliate(user, input, undefined, 'brake');
    // kind: si ya estaba o es cruce, para lo que se digitó sin señal y se sube después (ver offlineQueue.js)
    if (out.kind === 'same' || out.kind === 'cross') {
      throw new ConflictException({ statusCode: 409, error: 'Conflict', message: out.message, kind: out.kind });
    }
    const cedula = String(input.cedula ?? '').trim();
    const kept = out.kept ? await this.keptResult(cedula) : {};
    // cedula / draftId: para subir enseguida la foto (opcional), a la persona o al registro de la planilla
    return out.kind === 'pending'
      ? { ok: true, pending: true, message: out.message, cedula, draftId: out.draftId, ...kept }
      : { ok: true, message: out.message, cedula, ...kept };
  }

  // Un afiliado en la planilla de un líder (desde la app o desde su Excel sin
  // internet). Datos o líder mal: excepción. Si ya estaba o es de otro líder,
  // lo dice el resultado (ver placeAffiliate) y el cruce queda anotado: gana
  // quien la tenía primero.
  // Guardar una cédula de otro líder también contesta «¿de quién es?» (hallazgo
  // n.º 102), así que el cruce sale según reveal: 'brake', el digitador desde la
  // app, dentro del freno de «anotar cruce» (ver digitizer-rate.ts); 'nameless',
  // su Excel, sin el nombre del dueño (ya lo vio al revisar el archivo, con su
  // freno); 'full', el Admin subiéndolo a nombre de un digitador.
  private async addAffiliate(
    user: User,
    input: PersonInput & { leaderCedula?: string },
    // 'excel': viene de su Excel sin internet (así sale en «Movimientos»)
    via: 'excel' | undefined,
    reveal: 'brake' | 'nameless' | 'full',
  ): Promise<
    { kind: 'created' | 'pending'; message: string | null; kept: boolean; draftId?: number } | { kind: 'same' | 'cross'; message: string; kept?: undefined }
  > {
    const leaderCedula = String(input.leaderCedula ?? '').trim();
    await this.assertLeaderInScope(user, leaderCedula);
    const data = this.personData(input);
    const invalid = cedulaValidationError(data.cedula);
    if (invalid) throw new BadRequestException(invalid);
    this.requireNames(data);

    const inSheets = this.sheets.mode() === 'sheets';
    const existing = await this.affiliatesRepository.findOne({ where: { personCedula: data.cedula } });
    const owner = existing && existing.leaderCedula !== leaderCedula ? await this.peopleRepository.findOneBy({ cedula: existing.leaderCedula }) : null;
    const place = placeAffiliate({
      leaderCedula,
      username: user.username,
      inSheets,
      existing: existing
        ? { leaderCedula: existing.leaderCedula, enteredBy: existing.enteredBy ?? null, ownerName: fullName(owner?.firstName, owner?.lastName) }
        : null,
      // En una planilla pendiente (suya o de otro digitador): no se repite
      pending: existing ? null : await this.sheets.pendingFor(data.cedula),
    });
    if (place.kind === 'cross') {
      if (reveal === 'brake') await this.limit(user, 'cross');
      await this.claimCross(data.cedula, leaderCedula);
      if (reveal === 'nameless') return { kind: 'cross', message: CROSS_WITHOUT_OWNER };
    }
    if (place.kind !== 'new') return place;

    const roles = await personRoles(this.peopleRepository.manager, data.cedula);
    // Modo planilla: a la planilla de hoy; entra a la base cuando el Admin la
    // integre (y ahí se miran otra vez sus roles, ver DigitizerSheetsService.integrate)
    if (inSheets) {
      const draft = await this.sheets.saveDraft(this.entryOptions(user).enteredBy!, leaderCedula, data);
      return { kind: 'pending', message: existingPersonMessage(roles, 'afiliado', true), kept: !!roles?.length, draftId: draft.id };
    }
    await this.affiliatesService.create({ ...data, leaderCedula }, { ...this.entryOptions(user, roles), ...(via ? { via } : {}) });
    return { kind: 'created', message: existingPersonMessage(roles, 'afiliado'), kept: !!roles?.length };
  }

  private async claimCross(personCedula: string, attemptedLeaderCedula: string) {
    await this.claimAttemptsRepository.save(this.claimAttemptsRepository.create({ personCedula, attemptedLeaderCedula }));
  }

  // «Anotar como cruce»: en la planilla de este líder viene una cédula que ya
  // es afiliada de otro (o está en la planilla de otro líder, en modo
  // planilla). No se mueve: queda el intento, y para este líder sale en
  // «Cruzado no ingresado». Solo la cédula, el líder y la fecha (los datos de
  // la persona son los que ya están). Si ya estaba anotado, no se repite.
  async recordCross(me: CurrentUser, input: { cedula?: unknown; leaderCedula?: unknown }) {
    const user = await this.meUser(me);
    if (!user.scope.affiliates) throw new ForbiddenException('No digitas afiliados');
    await this.limit(user, 'cross');
    const leaderCedula = typeof input.leaderCedula === 'string' ? input.leaderCedula.trim() : '';
    await this.assertLeaderInScope(user, leaderCedula);
    const cedula = typeof input.cedula === 'string' ? input.cedula.trim() : '';
    const invalid = cedulaValidationError(cedula);
    if (invalid) throw new BadRequestException(invalid);

    const existing = await this.affiliatesRepository.findOne({ where: { personCedula: cedula } });
    let ownerName: string;
    if (existing) {
      if (existing.leaderCedula === leaderCedula) throw new ConflictException('Ya está con este líder: no es un cruce');
      const owner = await this.peopleRepository.findOneBy({ cedula: existing.leaderCedula });
      ownerName = fullName(owner?.firstName, owner?.lastName);
    } else {
      const pending = await this.sheets.pendingFor(cedula);
      if (!pending) throw new BadRequestException('Esa cédula no es de otro líder: digítala normal');
      if (pending.leaderCedula === leaderCedula) throw new ConflictException('Ya está en una planilla de este líder: no es un cruce');
      ownerName = pending.leaderName;
    }
    const already = (await this.claimAttemptsRepository.count({ where: { personCedula: cedula, attemptedLeaderCedula: leaderCedula } })) > 0;
    if (!already) await this.claimCross(cedula, leaderCedula);
    return { ok: true, already, ownerName };
  }

  // ================= Digitar sin internet (su Excel) =================
  // La plantilla la arma la pantalla (con sus líderes, los barrios y las
  // ciudades). Aquí: revisar el Excel lleno (sin guardar nada) y subir lo
  // revisado de a IMPORT_CHUNK filas, con las mismas reglas de la app y
  // «Digitado por» ese digitador. who: el digitador que entró, o el que el
  // Admin escoge para subirlo a su nombre.

  private async excelUser(who: { me: CurrentUser } | { digitizerCedula: string }): Promise<User & { scope: DigitizerScope }> {
    const user =
      'me' in who
        ? await this.meUser(who.me)
        : await this.digitizerByCedula(who.digitizerCedula).then((u) => Object.assign(u, { scope: parseScope(u.digitizerScope) }));
    if (!user.scope.affiliates) throw new ForbiddenException('Este digitador no digita afiliados');
    return user;
  }

  // Sus líderes con nombre (para leer la columna LIDER)
  private async leaderNames(user: User): Promise<Array<{ cedula: string; name: string }>> {
    const rows: Array<Record<string, any>> = await this.leadersRepository.query(
      `SELECT m."personCedula" AS cedula, p."firstName", p."lastName"
         FROM (${DigitizersService.MY_LEADERS}) m LEFT JOIN persons p ON p.cedula = m."personCedula"`,
      [user.personCedula],
    );
    return rows.map((r) => ({ cedula: r.cedula as string, name: fullName(r.firstName, r.lastName) }));
  }

  // El Admin: los líderes de un digitador (para su plantilla «a su nombre»)
  async digitizerLeaders(cedula: string) {
    const user = await this.excelUser({ digitizerCedula: cedula });
    return this.myLeaders({ username: user.username, personCedula: user.personCedula, role: 'digitador' });
  }

  // «Revisar»: qué pasa con cada fila (entra, ya estaba, cruce o error), sin
  // guardar nada; y las filas que hay que mandar para subir (con su líder).
  async excelCheck(who: { me: CurrentUser } | { digitizerCedula: string }, file?: SheetSource) {
    const empty = !file || (Buffer.isBuffer(file) ? file.length === 0 : !file.path && !file.buffer?.length);
    if (empty) throw new BadRequestException('No se recibió ningún archivo');
    const user = await this.excelUser(who);
    // El digitador: hasta 10 archivos por hora (ver digitizer-rate.ts); el Admin, a su nombre, sin freno
    if ('me' in who) await this.limit(user, 'excel');
    // En un proceso aparte, con límites (ver spreadsheet-reader.ts)
    const sheet = await readSheet(file, { preferSheet: EXCEL_SHEET, defval: '', limits: SMALL_LIMITS });
    const rows = excelRows(sheet.rows);
    if (rows.length === 0) throw new BadRequestException(`El archivo no tiene filas para subir: llena la hoja «${EXCEL_SHEET}» de la plantilla.`);
    if (rows.length > MAX_EXCEL_ROWS) throw new BadRequestException(`Son ${rows.length} filas: máximo ${MAX_EXCEL_ROWS} por archivo. Pártelo en varios.`);
    const leaders = await this.leaderNames(user);
    const mine = new Set(leaders.map((l) => l.cedula));
    const own = 'me' in who;

    const prepared = rows.map((row) => {
      const leaderCedula = leaderCedulaOf(row.leader, leaders);
      const error = !row.leader
        ? 'Falta el líder (columna LIDER)'
        : !leaderCedula
          ? 'Ese líder no se reconoce: escógelo de la lista'
          : !mine.has(leaderCedula)
            ? own
              ? 'Ese líder no te toca'
              : 'Ese líder no le toca a este digitador'
            : (cedulaValidationError(row.cedula) ??
              (!row.firstName || !row.lastName ? 'Faltan los nombres o los apellidos' : null) ??
              cellphoneError(row.phone));
      const check: RowCheck = {
        line: row.line,
        cedula: row.cedula,
        name: `${row.firstName} ${row.lastName}`.trim().toUpperCase(),
        kind: error ? 'error' : 'new',
        message: error ?? '',
      };
      return { row, leaderCedula, check };
    });

    // Contra la base y las planillas pendientes, de una vez
    const cedulas = [...new Set(prepared.filter((p) => p.check.kind === 'new').map((p) => p.row.cedula))];
    const [existing, pending] = await Promise.all([
      cedulas.length ? this.affiliatesRepository.find({ where: { personCedula: In(cedulas) } }) : Promise.resolve([]),
      this.sheets.pendingForMany(cedulas),
    ]);
    const ownerCedulas = [...new Set(existing.map((e) => e.leaderCedula))];
    const owners = ownerCedulas.length ? await this.peopleRepository.find({ where: { cedula: In(ownerCedulas) } }) : [];
    const ownerName = new Map(owners.map((p) => [p.cedula, fullName(p.firstName, p.lastName)]));
    const existingBy = new Map(existing.map((e) => [e.personCedula, e]));
    const inSheets = this.sheets.mode() === 'sheets';
    for (const p of prepared) {
      if (p.check.kind !== 'new') continue;
      const e = existingBy.get(p.row.cedula);
      const place = placeAffiliate({
        leaderCedula: p.leaderCedula!,
        username: user.username,
        inSheets,
        existing: e ? { leaderCedula: e.leaderCedula, enteredBy: e.enteredBy ?? null, ownerName: ownerName.get(e.leaderCedula) ?? '' } : null,
        pending: e ? null : (pending.get(p.row.cedula) ?? null),
      });
      if (place.kind !== 'new') p.check = { ...p.check, kind: place.kind, message: place.message };
    }
    const results = applyFileOrder(prepared.map((p) => ({ ...p.check, leaderCedula: p.leaderCedula ?? undefined })));

    // Para subir: las nuevas y los cruces (así quedan anotados), en el orden del archivo
    const toImport = prepared
      .filter((_, i) => results[i].kind === 'new' || results[i].kind === 'cross')
      .map(({ row, leaderCedula }) => ({
        line: row.line,
        leaderCedula: leaderCedula!,
        cedula: row.cedula,
        firstName: row.firstName,
        lastName: row.lastName,
        phone: row.phone,
        address: row.address,
        neighborhood: row.neighborhood,
        municipality: row.municipality,
      }));
    const count = (kind: RowCheck['kind']) => results.filter((r) => r.kind === kind).length;
    return {
      digitizer: fullName(user.person?.firstName, user.person?.lastName) || user.username,
      mode: inSheets ? 'sheets' : 'direct',
      counts: { new: count('new'), same: count('same'), cross: count('cross'), error: count('error') },
      results,
      rows: toImport,
      // Las filas con error tal como venían, para bajarlas en un Excel y corregirlas
      errors: prepared.flatMap(({ row }, i) => (results[i].kind === 'error' ? [{ ...row, message: results[i].message }] : [])),
    };
  }

  // «Subir»: lo revisado, de a IMPORT_CHUNK filas, cada una con las mismas
  // reglas de la app (por si algo cambió desde la revisión). Queda «Digitado
  // por» el digitador (también si lo sube el Admin a su nombre).
  async excelImport(who: { me: CurrentUser } | { digitizerCedula: string }, input: unknown) {
    const rows = cleanImportRows(input);
    if (!rows) throw new BadRequestException(`Manda de 1 a ${IMPORT_CHUNK} filas`);
    const user = await this.excelUser(who);
    const results: Array<Omit<RowCheck, 'kind'> & { kind: 'created' | 'pending' | 'same' | 'cross' | 'error' }> = [];
    for (const row of rows) {
      const base = { line: row.line, cedula: row.cedula, name: `${row.firstName} ${row.lastName}`.trim().toUpperCase() };
      const phoneError = cellphoneError(row.phone);
      if (phoneError) {
        results.push({ ...base, kind: 'error', message: phoneError });
        continue;
      }
      try {
        const out = await this.addAffiliate(user, row, 'excel', 'me' in who ? 'nameless' : 'full');
        results.push({ ...base, kind: out.kind, message: out.message ?? '' });
      } catch (err) {
        if (!(err instanceof HttpException)) throw err;
        results.push({ ...base, kind: 'error', message: err.message });
      }
    }
    return { results };
  }

  async createLeader(me: CurrentUser, input: PersonInput & { coordinatorCedula?: string }) {
    const user = await this.meUser(me);
    if (!user.scope.leaders) throw new ForbiddenException('No digitas líderes');
    const coordinatorCedula = String(input.coordinatorCedula ?? '').trim();
    await this.assertCoordinatorInScope(user, coordinatorCedula);
    const data = this.personData(input);
    const invalid = cedulaValidationError(data.cedula);
    if (invalid) throw new BadRequestException(invalid);
    this.requireNames(data);

    const existing = await this.leadersRepository.findOne({ where: { personCedula: data.cedula } });
    if (existing && existing.coordinatorCedula === coordinatorCedula) {
      throw new ConflictException(existing.enteredBy === user.username ? 'Ya lo digitaste con este coordinador' : 'Ya está con este coordinador');
    }
    if (existing) {
      // Dice de qué coordinador es: dentro del freno de «revisar cédula», como la revisión (hallazgo n.º 102)
      await this.limit(user, 'check');
      const coordinator = await this.peopleRepository.findOneBy({ cedula: existing.coordinatorCedula });
      throw new ConflictException(`Ya es líder de otro coordinador: ${fullName(coordinator?.firstName, coordinator?.lastName)}`);
    }
    const roles = await personRoles(this.peopleRepository.manager, data.cedula);
    await this.leadersService.create({ ...data, coordinatorCedula }, this.entryOptions(user, roles));
    return { ok: true, message: existingPersonMessage(roles, 'líder'), cedula: data.cedula, ...(roles?.length ? await this.keptResult(data.cedula) : {}) };
  }

  async createCoordinator(me: CurrentUser, input: PersonInput & { groupCode?: string }) {
    const user = await this.meUser(me);
    if (!user.scope.coordinators) throw new ForbiddenException('No digitas coordinadores');
    const groupCode = String(input.groupCode ?? '').trim();
    if (!groupCode) throw new BadRequestException('Escoge el grupo');
    const data = this.personData(input);
    const invalid = cedulaValidationError(data.cedula);
    if (invalid) throw new BadRequestException(invalid);
    this.requireNames(data);

    const existing = await this.coordinatorsRepository.findOne({ where: { personCedula: data.cedula } });
    if (existing) throw new ConflictException(existing.enteredBy === user.username ? 'Ya lo digitaste' : 'Ya es coordinador');
    const roles = await personRoles(this.peopleRepository.manager, data.cedula);
    await this.coordinatorsService.create({ ...data, groupCode }, this.entryOptions(user, roles));
    return { ok: true, message: existingPersonMessage(roles, 'coordinador'), cedula: data.cedula, ...(roles?.length ? await this.keptResult(data.cedula) : {}) };
  }

  // La foto de la persona que acaba de digitar (opcional, ver PersonPhotoService):
  // solo de alguien que él digitó (afiliado, líder o coordinador) y solo si
  // no tiene foto. Después solo el Admin la cambia. En modo planilla la foto
  // va con el registro (ver DigitizerSheetsService.saveDraftPhoto).
  private async assertMyPerson(me: CurrentUser, cedulaInput: unknown) {
    const user = await this.meUser(me);
    const cedula = String(cedulaInput ?? '').trim();
    const where = { personCedula: cedula, enteredBy: user.username };
    const found =
      !!cedula &&
      ((await this.affiliatesRepository.exists({ where })) ||
        (await this.leadersRepository.exists({ where })) ||
        (await this.coordinatorsRepository.exists({ where })));
    if (!found) throw new ForbiddenException('Solo puedes poner la foto de alguien que tú digitaste');
    return { user, cedula };
  }

  async personPhotoTicket(me: CurrentUser, cedulaInput: unknown) {
    const { cedula } = await this.assertMyPerson(me, cedulaInput);
    return this.personPhotos.ticket(cedula, { onlyIfEmpty: true });
  }

  async savePersonPhoto(me: CurrentUser, cedulaInput: unknown, key: unknown) {
    const { user, cedula } = await this.assertMyPerson(me, cedulaInput);
    const name = fullName(user.person?.firstName, user.person?.lastName) || user.username;
    return this.personPhotos.save(cedula, key, { name, role: 'digitador', cedula: user.personCedula ?? null }, { replace: false });
  }

  // Corregir lo suyo: solo una persona que él mismo digitó (y que no sea
  // también un registro de otro), sin cambiar su cédula ni de quién es.
  async correct(me: CurrentUser, cedula: string, input: PersonInput) {
    const user = await this.meUser(me);
    const [affiliate, leader, coordinator] = await Promise.all([
      this.affiliatesRepository.findOne({ where: { personCedula: cedula } }),
      this.leadersRepository.findOne({ where: { personCedula: cedula } }),
      this.coordinatorsRepository.findOne({ where: { personCedula: cedula } }),
    ]);
    const records = [affiliate, leader, coordinator].filter(Boolean) as Array<{ enteredBy: string | null; personCedula: string; leaderCedula?: string }>;
    // El auto-registro de un líder como su propio afiliado no cuenta como "de otro"
    const others = records.filter((r) => r.enteredBy !== user.username && !(r === affiliate && affiliate?.leaderCedula === cedula && leader));
    const mine = records.some((r) => r.enteredBy === user.username);
    if (!mine || others.length) throw new ForbiddenException('Solo puedes corregir lo que tú digitaste');

    const person = await this.peopleRepository.findOneBy({ cedula });
    if (!person) throw new NotFoundException('No se encontró esa persona');
    if (input.firstName !== undefined) person.firstName = normalizeUpperRequired(String(input.firstName));
    if (input.lastName !== undefined) person.lastName = normalizeUpperRequired(String(input.lastName));
    if (!person.firstName || !person.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
    if (input.phone !== undefined) person.phone = cleanPhone(input.phone) ?? (null as unknown as string);
    if (input.phone2 !== undefined) person.phone2 = cleanPhone(input.phone2) ?? (null as unknown as string);
    if (input.email !== undefined) person.email = (cleanEmail(input.email) ?? null) as unknown as string;
    if (input.address !== undefined) person.address = cleanAddress(input.address) ?? (null as unknown as string);
    if (input.neighborhood !== undefined) person.neighborhood = neighborhoodValue(input.neighborhood) ?? (null as unknown as string);
    if (input.municipality !== undefined) person.municipality = municipalityValue(input.municipality) ?? (null as unknown as string);
    if (input.birthDate !== undefined) person.birthDate = (input.birthDate || null) as unknown as string;
    if (input.sex !== undefined) person.sex = normalizeUpper(input.sex) ?? (null as unknown as string);
    await this.peopleRepository.save(person);
    return { ok: true };
  }
}
