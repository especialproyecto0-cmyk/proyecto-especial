import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { AffiliatesService } from '../affiliates/affiliates.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { personRoles } from '../shared/person-roles.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { copyPhoto, deletePhoto, draftSavedKey, draftUploadKey, photoThumbUrl, photoUploadTicket, photoViewUrl, thumbKeyOf } from '../storage/photo-storage.js';
import { DigitizerSheet } from './digitizer-sheet.entity.js';
import { DigitizerDraft } from './digitizer-draft.entity.js';
import { DigitizerSheetsService, LEFT_OUT, LEFT_OUT_TEXT, draftColumns, type DraftData } from './digitizer-sheets.service.js';
import { colombiaDayStart, parseScope } from './digitizer-rules.js';
import { colombiaDay } from './digitizer-sheets.rules.js';
import { RATE_LIMITS, RateLimiter } from './digitizer-rate.js';
import {
  ADMIN_VERIFIER_NAME,
  alreadyDecidedText,
  cleanAccessChange,
  cleanDecision,
  cleanReturn,
  digitState,
  rejectText,
  RETURN_MAX,
  returnText,
  type Verifier,
  verifierScope,
  helperPhotoProblem,
  cleanIds,
  mergeFixes,
  VERIFY_FIX_FIELDS,
  type VerifyFixField,
} from './coordinator-digit.rules.js';
import { findInParts, sumInParts } from '../shared/in-parts.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { effectiveFields, ownFieldsText, readOwnFields, readRequiredFields } from './required-fields.rules.js';
import { RequiredFieldsService } from './required-fields.service.js';
import {
  AlertRow,
  AlertSettings,
  alertSummary,
  analyzeCoordinatorRows,
  cleanAlertSettings,
  DEFAULT_ALERT_SETTINGS,
  GROUP_KINDS,
  isAlert,
  publicAlert,
  type AlertKind,
} from './coordinator-alerts.js';
import { PersonPhotoService, type PhotoBy } from '../people/person-photo.service.js';
import { AffiliateRemovalsService, removalText } from '../affiliates/affiliate-removals.service.js';
import { assembleDays, fillActivityHistory, plazoList, recordActivity, SYNC_PERIODS_SQL, verifierHistory } from './coordinator-activity.js';
import { syncDigitizerPeriods } from './digitizer-activity.js';
import {
  cleanHistoryFilters,
  COORD_STATE_SQL,
  COORD_STATE_TEXT,
  COORD_STATES,
  dayText,
  historyFileName,
  HISTORY_EXPORT_PART,
  HISTORY_PAGE,
  hourText,
  inRange,
  isoDayText,
  rangeSql,
  searchSql,
  workbook,
  type HistoryFilters,
} from './activity-history.js';
import { normText, numberedParams, wordsCondition } from '../people/person-search.js';
import { helperLabel, helperShortName } from './coordinator-helpers.rules.js';
import { correctedByOf, ownOnly, teamScope, typedByOf, typistRows } from './coordinator-team.rules.js';
import { isLeaderSheet, leaderDigitAccess, leaderDigitState, leaderSheetName, leaderStateSql, type LeaderDigitRow } from './leader-digit.rules.js';

// Coordinadores que digitan los afiliados de sus propios líderes, con su
// cuenta de coordinador. El Admin decide, coordinador por coordinador (o a
// varios a la vez), en Cargas › Digitadores › Coordinadores:
// - si digita y hasta cuándo (pasada la fecha, se cierra solo);
// - si ve lo que no entró y por qué (el motivo se guarda siempre);
// - si ve «Mis Líderes» (apagado, el servidor no le entrega nada de eso:
//   ver coordinatorRouteAllowed en RolesGuard);
// - quién le verifica: un digitador con el permiso «Verificar».
//
// Lo que digita va siempre a planillas (aunque la campaña digite directo) y
// cada registro pasa por el verificador antes de poder integrarse: ✓ entra,
// ⚠ entra para verificar después, ✗ no entra (con su motivo; para corregirlo,
// el coordinador lo vuelve a digitar completo y pasa otra vez por lo mismo).
// El coordinador no ve de quién es una cédula que ya está con otro líder.
//
// Con «Foto obligatoria para digitar» (prendida desde el comienzo), la
// pantalla le pide primero su foto y la de cada líder (ver PersonPhotoService):
// solo si no tienen; después solo el Admin la cambia.

export interface CurrentUser {
  username: string;
  role: string;
  personCedula: string;
  // El Ayudante: el coordinador para quien digita (ver CoordinatorHelpersService)
  helperOf?: string | null;
}

// Quien digita: el coordinador, uno de sus ayudantes o el líder que digita su propia gente
// (punto 91). Así queda en la planilla y en el calendario.
interface Typist {
  username: string;
  name: string;
  role: 'coordinator' | 'helper' | 'leader';
}

// El líder que entra a digitar su propia gente: él es el único líder al que digita
interface LeaderSelf {
  cedula: string;
  name: string;
  hasPhoto: boolean;
  person: Pick<Person, 'photoPath' | 'photoAt' | 'photoByName' | 'photoByRole'> & { phone: string | null; address: string | null };
}

// Lo digitado por un ayudante se reconoce por el nombre de su planilla (ver typist):
// «MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ» o «AYUDANTE 2 DE CARLOS RUIZ»
// (o el líder que digitó su propia gente: «PEDRO GÓMEZ, LÍDER», punto 91)
const typedByHelper = (sheetName: string | null | undefined) =>
  sheetName && (/\bAYUDANTE\b/i.test(sheetName) || isLeaderSheet(sheetName)) ? sheetName : null;

type PersonInput = Partial<Record<keyof DraftData, unknown>> & { leaderCedula?: unknown };

const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');
const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === '23505';
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

// El 409 que entiende la fila de «sin señal» (kind: ya estaba o es de otro líder)
const conflict = (kind: 'same' | 'cross', message: string) => new ConflictException({ statusCode: 409, error: 'Conflict', message, kind });

// "15 nov 2026", en Colombia
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const shortDate = (at: Date | string) => {
  const day = colombiaDay(new Date(at));
  return `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
};
// "15 nov 2026 a las 6:00 p. m."
const shortDateTime = (at: Date | string) => {
  const bogota = new Date(new Date(at).getTime() - 5 * 3600 * 1000);
  const h = bogota.getUTCHours();
  const min = String(bogota.getUTCMinutes()).padStart(2, '0');
  return `${shortDate(at)} a las ${h % 12 === 0 ? 12 : h % 12}:${min} ${h < 12 ? 'a. m.' : 'p. m.'}`;
};

// Lo de hoy de cada coordinador: los registros de sus planillas de hoy ($1 es
// el día en Colombia; la planilla es de un día, así que no cuenta todo)
const TODAY_SQL = `SELECT s."fromCoordinator" AS cedula, count(d.id)::int AS today, max(d."createdAt") AS "lastAt"
    FROM digitizer_sheets s JOIN digitizer_drafts d ON d."sheetId" = s.id
   WHERE s."fromCoordinator" IS NOT NULL AND s.day = $1
   GROUP BY s."fromCoordinator"`;

// Los ayudantes de cada coordinador y lo que digitaron hoy ($1: el día en Colombia)
const HELPERS_SQL = `SELECT u."helperOf" AS cedula, count(DISTINCT u.id)::int AS helpers,
         (SELECT count(*) FROM digitizer_sheets s JOIN digitizer_drafts d ON d."sheetId" = s.id
           WHERE s.day = $1 AND d."enteredBy" IN (SELECT h.username FROM users h WHERE h.role = 'ayudante' AND h."helperOf" = u."helperOf"))::int AS "helpersToday"
    FROM users u
   WHERE u.role = 'ayudante' AND u."helperOf" IS NOT NULL
   GROUP BY u."helperOf"`;

// Una sola vez: lo que ya había entrado con foto de registro antes de que
// esa foto pasara a la ficha (la más nueva de cada cédula, solo a quien no tiene)
const FILL_REGISTRY_PHOTOS_SQL = `UPDATE persons p
    SET "photoPath" = x."photoPath", "photoAt" = x.at, "photoByName" = x.name, "photoByRole" = 'coordinator', "photoByCedula" = x.coordinator
   FROM (SELECT DISTINCT ON (d."personCedula") d."personCedula" AS cedula, d."photoPath", coalesce(d."photoAt", d."createdAt") AS at,
                coalesce(s."enteredByName", s."enteredBy") AS name, s."fromCoordinator" AS coordinator
           FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
          WHERE s."fromCoordinator" IS NOT NULL AND d."photoPath" IS NOT NULL AND d.result IN ('new', 'existing')
          ORDER BY d."personCedula", d.id DESC) x
  WHERE p.cedula = x.cedula AND p."photoPath" IS NULL
  RETURNING p.cedula`;

// Los datos que se comparan al corregir lo devuelto (antes → ahora)
const CORRECTION_FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality'];

// Cuántas filas cambió un UPDATE … RETURNING (TypeORM responde [filas, cuántas])
const affectedRows = (out: unknown): number =>
  Array.isArray(out) && Array.isArray(out[0]) ? Number(out[1] ?? out[0].length) : Array.isArray(out) ? out.length : 0;

// Lo que falta verificar que se manda de una vez a «Uno por uno» y «Tabla»
const PENDING_LIMIT = 5000;

// «Ver los 32» en el calendario de actividad: lo que digitó un día, de a tantos
const TYPED_PAGE = 100;

// «Ver los N» del verificador: hasta tantos del grupo (el que se mira y los por verificar, primero)
const GROUP_LIMIT = 300;

// Las fotos de la «Tabla» se piden de a tantas (las filas que se ven)
const PHOTOS_MAX = 100;

// La foto de cada registro de la lista del verificador: la pequeña para la
// tabla y la grande al tocarla. Firmar las direcciones no consulta a Amazon.
async function draftPhotos(rows: Array<Record<string, any>>): Promise<Map<number, { thumb: string | null; full: string | null }>> {
  const out = new Map<number, { thumb: string | null; full: string | null }>();
  await Promise.all(
    rows
      .filter((r) => r.photoPath)
      .map(async (r) => {
        const [thumb, full] = await Promise.all([photoThumbUrl(r.photoPath, r.photoAt), photoViewUrl(r.photoPath, r.photoAt)]);
        if (thumb || full) out.set(Number(r.id), { thumb, full });
      }),
  );
  return out;
}

@Injectable()
export class CoordinatorDigitService implements OnApplicationBootstrap {
  // Freno a «revisar cédula», como el del digitador (ver digitizer-rate.ts)
  private readonly rate = new RateLimiter();
  private readonly logger = new Logger('Fotos de registro');
  private readonly activityLogger = new Logger('Calendario de actividad');
  // Lo de antes de arrancar se arma con lo guardado; lo de después se anota al pasar
  private readonly bootAt = new Date();

  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Person) private readonly peopleRepository: Repository<Person>,
    @InjectRepository(Coordinator) private readonly coordinatorsRepository: Repository<Coordinator>,
    @InjectRepository(Affiliate) private readonly affiliatesRepository: Repository<Affiliate>,
    @InjectRepository(AffiliateClaimAttempt) private readonly claimAttemptsRepository: Repository<AffiliateClaimAttempt>,
    @InjectRepository(DigitizerSheet) private readonly sheetsRepository: Repository<DigitizerSheet>,
    @InjectRepository(DigitizerDraft) private readonly draftsRepository: Repository<DigitizerDraft>,
    @InjectRepository(SystemSetting) private readonly settingsRepository: Repository<SystemSetting>,
    private readonly sheets: DigitizerSheetsService,
    private readonly personPhotos: PersonPhotoService,
    private readonly affiliatesService: AffiliatesService,
    private readonly tenancy: TenancyService,
    // El rastro de los eliminados: la alerta «Ya se eliminó como afiliado…» al verificar
    @Optional() private readonly removals?: AffiliateRemovalsService,
    // Los campos obligatorios «a su medida» de cada persona (punto 92)
    @Optional() private readonly requiredFieldsService?: RequiredFieldsService,
  ) {}

  // Al arrancar, en cada campaña: la foto de registro de lo que ya entró (una sola vez)
  onApplicationBootstrap(): void {
    void this.tenancy
      .forEachCampaign(async (campaign) => {
        const filled = await this.fillRegistryPhotos();
        if (filled)
          this.logger.log(`Campaña ${campaign.id}: ${filled === 1 ? '1 persona quedó' : `${filled} personas quedaron`} con su foto de registro`);
      })
      .catch((err) => this.logger.error(`No se llenaron las fotos de registro: ${err instanceof Error ? err.message : String(err)}`));
    // El calendario de actividad: lo de antes, con lo que ya estaba guardado (una sola vez)
    void this.tenancy.forEachCampaign(async (campaign) => {
      try {
        const rows = await fillActivityHistory(this.draftsRepository.manager, this.bootAt);
        if (rows !== null) this.activityLogger.log(`Campaña ${campaign.id}: se armó lo de antes (${rows} renglones)`);
        // Los digitadores: desde cuándo se anotan los días que entran, y sus plazos
        await this.settingsRepository.query(`INSERT INTO system_settings (id, "loginDaysSince") VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, [this.bootAt]);
        await this.settingsRepository.query(`UPDATE system_settings SET "loginDaysSince" = $1 WHERE id = 1 AND "loginDaysSince" IS NULL`, [this.bootAt]);
        await syncDigitizerPeriods(this.draftsRepository, this.bootAt);
      } catch (err) {
        this.activityLogger.error(`Campaña ${campaign.id}: no se armó lo de antes: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  async fillRegistryPhotos(now = new Date()): Promise<number> {
    const setting = await this.settingsRepository.findOneBy({ id: 1 });
    if (setting?.registryPhotosFilledAt) return 0;
    const out: unknown[] = await this.peopleRepository.query(FILL_REGISTRY_PHOTOS_SQL);
    const filled = Array.isArray(out[0]) ? (out[0] as unknown[]).length : out.length;
    await this.settingsRepository.save(Object.assign(setting ?? this.settingsRepository.create({ id: 1 }), { registryPhotosFilledAt: now }));
    return filled;
  }

  // ======================= El coordinador =======================

  // El coordinador de quien entra (el Ayudante digita para el suyo; el líder, con el suyo)
  private async meCoordinator(me: CurrentUser) {
    if (me.role === 'leader') return this.meAsLeader(me);
    const helper = me.role === 'ayudante';
    const cedula = helper ? me.helperOf : me.personCedula;
    const coordinator = cedula ? await this.coordinatorsRepository.findOne({ where: { personCedula: cedula }, relations: ['person'] }) : null;
    if (!coordinator) throw new ForbiddenException(helper ? 'El coordinador para quien digitabas ya no está' : 'Tu cuenta ya no es de coordinador');
    // El Ayudante digita PARA su coordinador: con él suspendido, no (punto 92; vuelve al reactivarlo)
    if (helper && (await this.coordinatorSuspended(coordinator.personCedula))) {
      throw new ForbiddenException('Tu coordinador está suspendido: no puedes digitar hasta que el admin lo reactive.');
    }
    return Object.assign(coordinator, {
      name: fullName(coordinator.person?.firstName, coordinator.person?.lastName) || me.username,
      self: null as LeaderSelf | null,
    });
  }

  private async coordinatorSuspended(cedula: string): Promise<boolean> {
    const [row]: Array<{ suspended: boolean | null }> = await this.usersRepository.query(
      `SELECT bool_or(u."suspendedAt" IS NOT NULL) AS suspended FROM users u WHERE u."personCedula" = $1 AND u.role = 'coordinator'`,
      [cedula],
    );
    return row?.suspended === true;
  }

  // El líder que digita su propia gente (punto 91): su coordinador, pero con el permiso del líder
  // (prendido, de confianza o apagado a mano, y su plazo) y sin «Mis Líderes». Nunca se guarda:
  // solo sirve para las revisiones de digitar.
  private async meAsLeader(me: CurrentUser) {
    const [leader]: Array<Record<string, any>> = await this.coordinatorsRepository.query(
      `SELECT l."personCedula", l."coordinatorCedula", l."digitSetting", l."digitUntil", l."digitFor",
              p."firstName", p."lastName", p.phone, p.address, p."photoPath", p."photoAt", p."photoByName", p."photoByRole"
         FROM leaders l LEFT JOIN persons p ON p.cedula = l."personCedula"
        WHERE l."personCedula" = $1`,
      [me.personCedula],
    );
    if (!leader) throw new ForbiddenException('Tu cuenta ya no es de líder');
    const coordinator = await this.coordinatorsRepository.findOne({ where: { personCedula: leader.coordinatorCedula }, relations: ['person'] });
    if (!coordinator) throw new ForbiddenException('Tu coordinador ya no está: pregúntale al admin');
    const access = leaderDigitAccess(leader as LeaderDigitRow, coordinator);
    return Object.assign(coordinator, {
      name: fullName(coordinator.person?.firstName, coordinator.person?.lastName) || coordinator.personCedula,
      digitEnabled: access.digitEnabled,
      digitUntil: access.digitUntil,
      showLeaders: false,
      self: {
        cedula: leader.personCedula as string,
        name: fullName(leader.firstName, leader.lastName) || me.username,
        hasPhoto: !!leader.photoPath,
        person: {
          photoPath: leader.photoPath ?? null,
          photoAt: leader.photoAt ?? null,
          photoByName: leader.photoByName ?? null,
          photoByRole: leader.photoByRole ?? null,
          phone: leader.phone ?? null,
          address: leader.address ?? null,
        },
      } as LeaderSelf | null,
    });
  }

  // Quién digita: el coordinador, con su nombre, su ayudante («MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ»)
  // o el líder («PEDRO GÓMEZ, LÍDER»)
  private async typist(me: CurrentUser, c: { name: string; self?: LeaderSelf | null }): Promise<Typist> {
    if (me.role === 'leader') return { username: me.username, name: leaderSheetName(c.self?.name ?? me.username), role: 'leader' };
    if (me.role !== 'ayudante') return { username: me.username, name: c.name, role: 'coordinator' };
    const user = await this.usersRepository.findOne({ where: { username: me.username }, relations: ['person'] });
    return { username: me.username, name: helperLabel(fullName(user?.person?.firstName, user?.person?.lastName), c.name), role: 'helper' };
  }

  // Digitar, corregir, borrar o subir una foto: solo con el plazo abierto
  private assertOpen(c: Coordinator, now = new Date()) {
    const state = digitState(c, now);
    if (state === 'off') throw new ForbiddenException('Todavía no tienes habilitado digitar. El admin te avisará.');
    if (state === 'closed') throw new ForbiddenException(`El plazo para digitar se cerró el ${shortDateTime(c.digitUntil!)}.`);
  }

  // El líder solo digita para sí mismo; el coordinador y su ayudante, para sus líderes
  private async assertLeaderFor(me: CurrentUser, c: Coordinator, leaderCedula: string) {
    if (me.role === 'leader') {
      if (leaderCedula !== me.personCedula) throw new ForbiddenException('Solo puedes digitar a tu propia gente');
      return;
    }
    await this.assertMyLeader(c, leaderCedula);
  }

  private async assertMyLeader(c: Coordinator, leaderCedula: string) {
    const rows: unknown[] = await this.coordinatorsRepository.query(
      `SELECT 1 FROM leaders WHERE "personCedula" = $1 AND "coordinatorCedula" = $2 LIMIT 1`,
      [leaderCedula, c.personCedula],
    );
    if (rows.length === 0) throw new ForbiddenException('Ese líder no está entre los tuyos');
  }

  // kind 'add': guardar también dice si una cédula ya está con otro líder (lo
  // de «sin señal» que se sube de corrido, si lo frena, sigue en 30 s)
  private limit(me: CurrentUser, kind: 'check' | 'add' = 'check') {
    const out = this.rate.hit(`${this.tenancy.currentCampaignId() ?? 0}:${me.username}:${kind}`, RATE_LIMITS.check);
    if (!out.ok) throw new HttpException(RATE_LIMITS.check.message, HttpStatus.TOO_MANY_REQUESTS);
  }

  // Los números de las alertas de datos raros (ver coordinator-alerts.ts)
  private async alertSettings(): Promise<AlertSettings> {
    const setting = await this.settingsRepository.findOneBy({ id: 1 });
    const saved = cleanAlertSettings(setting?.coordinatorAlerts ?? {});
    return 'error' in saved ? DEFAULT_ALERT_SETTINGS : saved;
  }

  // Lo que han enviado los coordinadores (menos lo que no entró), para las
  // alertas: de uno, de los de un verificador o de todos. Solo las columnas
  // que se comparan. withRejected: también lo que no entró («Ver los N»
  // sigue mostrando el grupo después de dejarlo por fuera).
  private async alertsOf(
    scope: { coordinator: string } | { coordinators: string[] } | { verifier: string } | 'all',
    { withRejected = false }: { withRejected?: boolean } = {},
  ) {
    const params: unknown[] = [];
    let where = '';
    if (scope !== 'all' && 'coordinator' in scope) {
      params.push(scope.coordinator);
      where = `AND s."fromCoordinator" = $1`;
    } else if (scope !== 'all' && 'coordinators' in scope) {
      // Las alertas se calculan por coordinador: basta con los que están en la lista
      params.push(scope.coordinators);
      where = `AND s."fromCoordinator" = ANY($1)`;
    } else if (scope !== 'all') {
      params.push(scope.verifier);
      where = `AND s."fromCoordinator" IN (SELECT "personCedula" FROM coordinators WHERE verifier = $1)`;
    }
    const raw: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT d.id, s."fromCoordinator" AS coordinator, d."leaderCedula" AS leader, d."personCedula" AS cedula,
              d."firstName", d."lastName", d.phone, d.address,
              (d.pending AND d."verifyStatus" = 'pending') AS "toVerify",
              lp.phone AS "leaderPhone", lp.address AS "leaderAddress", cp.phone AS "coordPhone", cp.address AS "coordAddress"
         FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
         LEFT JOIN persons cp ON cp.cedula = s."fromCoordinator"
        WHERE s."fromCoordinator" IS NOT NULL ${withRejected ? '' : `AND d."verifyStatus" IS DISTINCT FROM 'rejected'`} ${where}`,
      params,
    );
    const rows: AlertRow[] = raw.map((r) => ({
      id: r.id,
      coordinator: r.coordinator,
      leader: r.leader,
      cedula: r.cedula,
      name: fullName(r.firstName, r.lastName) || r.cedula,
      phone: r.phone,
      address: r.address,
      toVerify: r.toVerify,
    }));
    const people = { phone: new Map<string, string | null>(), address: new Map<string, string | null>() };
    for (const r of raw) {
      people.phone.set(r.leader, r.leaderPhone);
      people.address.set(r.leader, r.leaderAddress);
      people.phone.set(r.coordinator, r.coordPhone);
      people.address.set(r.coordinator, r.coordAddress);
    }
    const { byRecord } = analyzeCoordinatorRows(rows, people, await this.alertSettings());
    // Los que ya se habían eliminado (y no han vuelto a entrar): quien digita no lo ve; el verificador y el Admin, sí
    const removed = (await this.removals?.openFor(rows.map((r) => r.cedula))) ?? new Map();
    for (const r of rows) {
      const info = removed.get(r.cedula);
      if (!info) continue;
      const list = byRecord.get(r.id) ?? [];
      list.unshift({ kind: 'removed_before', tone: 'bad', text: removalText(info) });
      byRecord.set(r.id, list);
    }
    return { byRecord, summary: alertSummary(rows, byRecord) };
  }

  // Las alertas de todos (la lista «Coordinadores» del admin) se guardan un
  // minuto por campaña: revisarlas todas cuesta (con 300 coordinadores
  // digitando, ~0,1 s de base y otro tanto de cálculo cada vez que un admin
  // abre la lista). Lo de cada verificador y cada coordinador sigue al día;
  // aquí una alerta nueva tarda hasta un minuto en verse. Cambiar los números
  // de las alertas la borra.
  private static readonly ALL_ALERTS_MS = 60_000;
  private allAlertsCache = new Map<number, { at: number; summary: Promise<ReturnType<typeof alertSummary>> }>();

  private allAlertsSummary() {
    const campaign = this.tenancy.currentCampaignId() ?? 0;
    const hit = this.allAlertsCache.get(campaign);
    if (hit && Date.now() - hit.at < CoordinatorDigitService.ALL_ALERTS_MS) return hit.summary;
    const summary = this.alertsOf('all').then((a) => a.summary);
    this.allAlertsCache.set(campaign, { at: Date.now(), summary });
    summary.catch(() => this.allAlertsCache.delete(campaign));
    return summary;
  }

  // «Foto obligatoria para digitar» (prendida si todavía no se ha tocado)
  private async photoRequired() {
    const setting = await this.settingsRepository.findOneBy({ id: 1 });
    return setting?.coordinatorPhotoRequired ?? true;
  }

  // Lo que pide el formulario: la foto obligatoria y los campos del afiliado que no se pueden
  // dejar vacíos (punto 86): los de los coordinadores (el ayudante, los de su coordinador) o los
  // de los líderes que digitan, con lo de esa persona si el Admin se los puso a su medida (punto 92)
  private async formRules(group: 'coordinator' | 'leader', cedula: string) {
    const setting = await this.settingsRepository.findOneBy({ id: 1 });
    const groups = readRequiredFields(setting?.requiredAffiliateFields ?? null);
    const own = this.requiredFieldsService ? await this.requiredFieldsService.ownOf(group, cedula) : {};
    return {
      photoRequired: setting?.coordinatorPhotoRequired ?? true,
      requiredFields: effectiveFields(groups[group], own),
    };
  }

  // Lo que le dejó el Admin (la pantalla decide qué mostrarle). accessUntil es
  // el plazo de su cuenta (Credenciales): en Digitar se muestra solo el que se
  // vence primero, el de la cuenta o el de digitar.
  async me(me: CurrentUser, now = new Date()) {
    const c = await this.meCoordinator(me);
    const helper = me.role === 'ayudante';
    const leader = c.self;
    const [user, { photoRequired, requiredFields }, alerts] = await Promise.all([
      this.usersRepository.findOne({ where: { username: me.username }, select: ['id', 'username', 'accessUntil'], relations: ['person'] }),
      leader ? this.formRules('leader', leader.cedula) : this.formRules('coordinator', c.personCedula),
      this.alertSettings(),
    ]);
    return {
      name: helper ? fullName(user?.person?.firstName, user?.person?.lastName) || me.username : leader ? leader.name : c.name,
      // El líder: la suya (su foto es la de «su foto»; no se le da la del coordinador)
      cedula: leader ? leader.cedula : c.personCedula,
      // El Ayudante: para quién digita (su pantalla lo dice arriba) y si él ya puso su foto
      // (con la foto obligatoria, sin la del coordinador el Ayudante tampoco digita)
      helperOf: helper ? { cedula: c.personCedula, name: c.name, hasPhoto: !!c.person?.photoPath } : null,
      // El líder que digita su propia gente (punto 91): él mismo y su coordinador (lo revisa su verificador)
      leaderSelf: leader
        ? { cedula: leader.cedula, name: leader.name, hasPhoto: leader.hasPhoto, coordinatorName: c.name, typedBefore: await this.typedBefore(me, leader.cedula) }
        : null,
      digit: digitState(c, now),
      digitUntil: c.digitUntil ?? null,
      accessUntil: user?.accessUntil ?? null,
      showRejected: c.showRejected,
      // El Ayudante solo digita: ni «Mis Líderes» ni foto propia. Con la foto obligatoria,
      // no digita a un líder sin foto (la toma el coordinador, ver helperPhotoProblem)
      showLeaders: helper || leader ? false : c.showLeaders,
      photoRequired,
      // Los campos del afiliado que no puede dejar vacíos (punto 86; los pide la pantalla, también sin señal)
      requiredFields,
      photo: helper ? null : await this.personPhotos.view(leader ? leader.person : c.person),
      // Para avisarle mientras digita (ver utils/coordinatorAlerts.js): su
      // celular y su dirección, y desde cuántos iguales se avisa
      phone: (leader ? leader.person.phone : c.person?.phone) ?? null,
      address: (leader ? leader.person.address : c.person?.address) ?? null,
      alerts,
    };
  }

  // Los ayudantes que tiene hoy el coordinador (los demás que salen en su lista ya no están)
  // ¿El líder ya digitó algo alguna vez? (para que vea «No entró» aunque se le acabe el permiso)
  private async typedBefore(me: CurrentUser, leaderCedula: string): Promise<boolean> {
    const rows: unknown[] = await this.draftsRepository.query(
      `SELECT 1 FROM digitizer_drafts WHERE "leaderCedula" = $1 AND "enteredBy" = $2 LIMIT 1`,
      [leaderCedula, me.username],
    );
    return rows.length > 0;
  }

  private async currentHelpers(me: CurrentUser, c: Coordinator): Promise<Set<string>> {
    if (ownOnly(me)) return new Set();
    const rows: Array<{ username: string }> = await this.usersRepository.query(
      `SELECT username FROM users WHERE role = 'ayudante' AND "helperOf" = $1`,
      [c.personCedula],
    );
    return new Set(rows.map((r) => r.username));
  }

  // Sus líderes, con lo de cada uno: enviados, por verificar, por corregir y (si lo ve) lo que no
  // entró; y el total del líder en la base («30 en la base · 20 los digitaste tú · 10 los agregó el
  // admin»). Al coordinador, lo suyo y lo de sus ayudantes, y aparte lo de cada uno (typists).
  async myLeaders(me: CurrentUser) {
    const c = await this.meCoordinator(me);
    const scope = teamScope(me, c.personCedula, 1);
    const [base, counts, inBaseRows, current] = await Promise.all([
      this.coordinatorsRepository.query(
        `SELECT a."leaderCedula" AS leader, count(*)::int AS total
           FROM affiliates a JOIN leaders l ON l."personCedula" = a."leaderCedula"
          WHERE l."coordinatorCedula" = $1
          GROUP BY 1`,
        [c.personCedula],
      ) as Promise<Array<{ leader: string; total: number }>>,
      // Lo de cada uno con cada líder
      this.coordinatorsRepository.query(
        `SELECT d."leaderCedula" AS leader, d."enteredBy" AS username, (array_agg(s."enteredByName" ORDER BY s.id DESC))[1] AS "sheetName",
                count(*)::int AS sent,
                (count(*) FILTER (WHERE d.pending AND d."verifyStatus" = 'pending'))::int AS "toVerify",
                (count(*) FILTER (WHERE d.pending AND d."verifyStatus" = 'returned'))::int AS returned,
                (count(*) FILTER (WHERE d.result = 'rejected' OR (NOT d.pending AND d.result IS NULL) OR d.result IN ('cross', 'error', 'left-out')))::int AS "notIn"
           FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
          WHERE ${scope.sql}
          GROUP BY 1, 2`,
        [scope.value],
      ) as Promise<Array<{ leader: string; username: string; sheetName: string | null; sent: number; toVerify: number; returned: number; notIn: number }>>,
      // Los de cada uno que entraron y siguen con ese líder
      this.coordinatorsRepository.query(
        `SELECT d."leaderCedula" AS leader, d."enteredBy" AS username, (array_agg(s."enteredByName" ORDER BY s.id DESC))[1] AS "sheetName",
                count(DISTINCT d."personCedula")::int AS "inBase"
           FROM digitizer_drafts d
           JOIN digitizer_sheets s ON s.id = d."sheetId"
           JOIN affiliates a ON a."personCedula" = d."personCedula" AND a."leaderCedula" = d."leaderCedula"
          WHERE ${scope.sql} AND d.result = 'new'
          GROUP BY 1, 2`,
        [scope.value],
      ) as Promise<Array<{ leader: string; username: string; sheetName: string | null; inBase: number }>>,
      this.currentHelpers(me, c),
    ]);
    const inBase = new Map(base.map((r) => [r.leader, r.total]));
    const byLeader = new Map<string, Array<{ username: string; sheetName: string | null; sent?: number; toVerify?: number; returned?: number; notIn?: number; inBase?: number }>>();
    for (const r of [...counts, ...inBaseRows]) {
      const list = byLeader.get(r.leader) ?? [];
      list.push(r);
      byLeader.set(r.leader, list);
    }
    const leaders: Array<Record<string, any>> = await this.coordinatorsRepository.query(
      `SELECT l."personCedula" AS cedula, p."firstName", p."lastName", p."photoPath", p."photoAt", p.phone, p.address,
              l."coordinatorCedula", l."digitSetting", l."digitUntil", l."digitFor"
         FROM leaders l LEFT JOIN persons p ON p.cedula = l."personCedula"
        WHERE l."coordinatorCedula" = $1 AND ($2::text IS NULL OR l."personCedula" = $2)
        ORDER BY p."firstName", p."lastName"`,
      [c.personCedula, me.role === 'leader' ? me.personCedula : null],
    );
    const helper = ownOnly(me);
    const now = new Date();
    return Promise.all(
      leaders.map(async (r) => {
        const typists = typistRows(byLeader.get(r.cedula) ?? [], me.username, current);
        const sum = (k: 'sent' | 'toVerify' | 'returned' | 'notIn') => typists.reduce((total, t) => total + t[k], 0);
        const total = inBase.get(r.cedula) ?? 0;
        const mine = typists.find((t) => !t.username);
        return {
          cedula: r.cedula,
          name: fullName(r.firstName, r.lastName) || r.cedula,
          sent: sum('sent'),
          toVerify: sum('toVerify'),
          // Devueltos para corregir (ver returnDrafts)
          returned: sum('returned'),
          // En la base (por cualquier camino) y cuántos de esos digitó él; el resto lo agregó el admin
          inBase: total,
          inBaseByMe: Math.min(mine?.inBase ?? 0, total),
          // Los de cada ayudante que están en la base (solo se le muestran al coordinador)
          helpers: helper ? [] : typists.filter((t) => t.username && t.inBase > 0).map((t) => ({ name: t.name, inBase: t.inBase })),
          // Lo de cada uno con este líder, para «Quién digitó» (solo al coordinador)
          typists: helper ? [] : typists.map((t) => ({ ...t, notIn: c.showRejected ? t.notIn : null })),
          notIn: c.showRejected ? sum('notIn') : null,
          hasPhoto: !!r.photoPath,
          photo: r.photoPath ? await photoThumbUrl(r.photoPath, r.photoAt) : null,
          // Para avisarle si pone el celular o la dirección del líder como del afiliado
          phone: r.phone ?? null,
          address: r.address ?? null,
          // Si el líder digita su propia gente (punto 91): «Puede digitar · hasta el 30 nov»
          leaderDigit: leaderDigitState(r as LeaderDigitRow, c, now),
        };
      }),
    );
  }

  // La foto de la persona: la suya o la de uno de sus líderes, solo si no
  // tiene (después solo el Admin la cambia). Con el plazo de digitar abierto.
  private async assertPhotoTarget(me: CurrentUser, cedulaInput: unknown) {
    const c = await this.meCoordinator(me);
    this.assertOpen(c);
    const cedula = text(cedulaInput);
    if (me.role === 'leader') {
      if (cedula !== me.personCedula) throw new ForbiddenException('Solo puedes poner tu foto');
    } else if (cedula !== c.personCedula) await this.assertMyLeader(c, cedula);
    return { c, cedula };
  }

  async personPhotoTicket(me: CurrentUser, cedulaInput: unknown) {
    const { cedula } = await this.assertPhotoTarget(me, cedulaInput);
    return this.personPhotos.ticket(cedula, { onlyIfEmpty: true });
  }

  async savePersonPhoto(me: CurrentUser, cedulaInput: unknown, key: unknown) {
    const { c, cedula } = await this.assertPhotoTarget(me, cedulaInput);
    const by: PhotoBy = c.self
      ? { name: c.self.name, role: 'leader', cedula: c.self.cedula }
      : { name: c.name, role: 'coordinator', cedula: c.personCedula };
    const out = await this.personPhotos.save(cedula, key, by, { replace: false });
    const person = await this.peopleRepository.findOne({ where: { cedula }, select: ['cedula', 'photoPath', 'photoAt', 'photoByName', 'photoByRole'] });
    return { ...out, photo: await this.personPhotos.view(person) };
  }

  // Al escribir la cédula. Sin nombres de otros líderes ni de quién la digitó.
  async check(me: CurrentUser, cedulaInput: unknown, leaderInput: unknown) {
    const c = await this.meCoordinator(me);
    this.assertOpen(c);
    this.limit(me);
    const cedula = text(cedulaInput);
    const invalid = cedulaValidationError(cedula);
    if (invalid) return { status: 'invalid', message: invalid };
    const leaderCedula = text(leaderInput);
    await this.assertLeaderFor(me, c, leaderCedula);

    const existing = await this.affiliatesRepository.findOne({ where: { personCedula: cedula } });
    if (existing) return { status: existing.leaderCedula === leaderCedula ? 'same' : 'other' };
    const pending = await this.sheets.pendingFor(cedula);
    if (pending) {
      if (pending.leaderCedula !== leaderCedula) return { status: 'other' };
      return { status: 'pending-same', mine: pending.enteredBy === me.username };
    }
    const roles = await personRoles(this.peopleRepository.manager, cedula);
    // La vez pasada no entró (solo si el Admin le deja ver lo que no entró)
    const before = c.showRejected ? await this.lastRejection(cedula, me.username) : null;
    return { status: 'new', inBase: !!roles?.length, before };
  }

  private async lastRejection(cedula: string, username: string) {
    const [row] = await this.draftsRepository.query(
      `SELECT "verifyReason", "verifyNote", "verifiedAt" FROM digitizer_drafts
        WHERE "personCedula" = $1 AND "enteredBy" = $2 AND "verifyStatus" = 'rejected'
        ORDER BY "verifiedAt" DESC LIMIT 1`,
      [cedula, username],
    );
    return row ? { reason: rejectText(row.verifyReason, row.verifyNote), at: row.verifiedAt } : null;
  }

  // Guarda un afiliado en su planilla de hoy con ese líder: queda por verificar
  async add(me: CurrentUser, input: PersonInput, now = new Date()) {
    const c = await this.meCoordinator(me);
    this.assertOpen(c, now);
    this.limit(me, 'add');
    const leaderCedula = text(input.leaderCedula);
    await this.assertLeaderFor(me, c, leaderCedula);
    if (me.role === 'ayudante') await this.assertHelperPhotos(c, leaderCedula);
    if (c.self && !c.self.hasPhoto && (await this.photoRequired())) throw new ForbiddenException('Antes de digitar, pon tu foto.');
    const data: DraftData = {
      cedula: text(input.cedula),
      firstName: text(input.firstName),
      lastName: text(input.lastName),
      phone: text(input.phone) || undefined,
      phone2: text(input.phone2) || undefined,
      email: text(input.email) || undefined,
      address: text(input.address) || undefined,
      neighborhood: text(input.neighborhood) || undefined,
      municipality: text(input.municipality) || undefined,
      birthDate: text(input.birthDate) || undefined,
      sex: text(input.sex) || undefined,
    };
    const invalid = cedulaValidationError(data.cedula);
    if (invalid) throw new BadRequestException(invalid);
    if (!data.firstName || !data.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');

    const existing = await this.affiliatesRepository.findOne({ where: { personCedula: data.cedula } });
    if (existing) {
      if (existing.leaderCedula === leaderCedula) throw conflict('same', 'Ya está en la base con este líder');
      // Gana quien la tenía primero; para este líder queda en «Cruzado no ingresado»
      await this.claimCross(data.cedula, leaderCedula);
      throw conflict('cross', 'Ya está con otro líder');
    }
    const pending = await this.sheets.pendingFor(data.cedula);
    if (pending) {
      if (pending.leaderCedula === leaderCedula) {
        throw conflict('same', pending.enteredBy === me.username ? 'Ya la digitaste para este líder' : 'Ya la digitaron para este líder');
      }
      await this.claimCross(data.cedula, leaderCedula);
      throw conflict('cross', 'Ya está con otro líder');
    }

    const roles = await personRoles(this.peopleRepository.manager, data.cedula);
    const who = await this.typist(me, c);
    const draft = await this.sheets.saveDraft({ username: who.username, name: who.name }, leaderCedula, data, now, c.personCedula);
    await recordActivity(this.draftsRepository, [{ coordinator: c.personCedula, username: who.username, name: who.name, role: who.role, at: now, counts: { typed: 1 } }], now);
    return {
      ok: true,
      pending: true,
      id: draft.id,
      message: roles?.length ? 'Ya está en la base: al integrarla queda como afiliado sin cambiar sus nombres ni sus datos.' : null,
    };
  }

  // El Ayudante, con la foto obligatoria: ni sin la foto del coordinador ni a un líder sin foto
  private async assertHelperPhotos(c: Coordinator & { name: string }, leaderCedula: string) {
    const [required, rows] = await Promise.all([
      this.photoRequired(),
      this.peopleRepository.query(`SELECT ("photoPath" IS NOT NULL) AS "hasPhoto" FROM persons WHERE cedula = $1`, [leaderCedula]) as Promise<
        Array<{ hasPhoto: boolean }>
      >,
    ]);
    const problem = helperPhotoProblem({
      required,
      coordinatorName: c.name,
      coordinatorHasPhoto: !!c.person?.photoPath,
      leaderHasPhoto: !!rows[0]?.hasPhoto,
    });
    if (problem) throw new BadRequestException(problem);
  }

  private async claimCross(personCedula: string, attemptedLeaderCedula: string) {
    await this.claimAttemptsRepository.save(this.claimAttemptsRepository.create({ personCedula, attemptedLeaderCedula }));
  }

  // Lo de un líder (lo más nuevo primero): al coordinador, lo suyo y lo de sus
  // ayudantes, cada uno con quién lo digitó; al ayudante, lo suyo. Sin «ve lo que
  // no entró», lo ya decidido sale solo como «Revisado» (no se adivina qué no entró).
  async myDrafts(me: CurrentUser, leaderInput: unknown) {
    const c = await this.meCoordinator(me);
    const leaderCedula = text(leaderInput);
    await this.assertLeaderFor(me, c, leaderCedula);
    const scope = teamScope(me, c.personCedula, 2);
    const [rows, current] = await Promise.all([
      this.draftsRepository.query(
        `SELECT d.*, s.status AS "sheetStatus", s."enteredByName" AS "sheetBy"
           FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
          WHERE d."leaderCedula" = $1 AND ${scope.sql}
          ORDER BY d."createdAt" DESC, d.id DESC
          LIMIT 3000`,
        [leaderCedula, scope.value],
      ) as Promise<Array<Record<string, any>>>,
      this.currentHelpers(me, c),
    ]);
    return Promise.all(
      rows.map(async (r) => {
        const editable = r.pending && (r.verifyStatus === 'pending' || r.verifyStatus === 'returned');
        return {
          id: r.id,
          cedula: r.personCedula,
          firstName: r.typedFirstName ?? r.firstName,
          lastName: r.typedLastName ?? r.lastName,
          phone: r.phone,
          phone2: r.phone2,
          email: r.email,
          address: r.address,
          neighborhood: r.neighborhood,
          municipality: r.municipality,
          birthDate: r.birthDate,
          sex: r.sex,
          registeredAt: r.createdAt,
          editable,
          photo: r.photoPath ? await photoThumbUrl(r.photoPath, r.photoAt) : null,
          // Quién lo digitó (null: él) y, si se lo devolvieron, quién lo corrigió
          typedBy: typedByOf(r.enteredBy, r.sheetBy, me.username, current),
          correctedBy: correctedByOf(r),
          ...this.stateFor(r, c.showRejected),
        };
      }),
    );
  }

  // Cómo le sale un registro: por verificar, revisado (si no ve lo que no
  // entró) o el resultado con su motivo
  private stateFor(r: Record<string, any>, showRejected: boolean): { state: string; reason: string | null; decidedAt: Date | null } {
    const decidedAt = r.verifiedAt ?? null;
    if (r.pending && r.verifyStatus === 'pending') return { state: 'to-verify', reason: null, decidedAt: null };
    // Devuelto para corregir: siempre lo ve (es trabajo suyo), con lo que hay que revisar
    if (r.pending && r.verifyStatus === 'returned') return { state: 'returned', reason: returnText(r.returnFields, r.returnNote), decidedAt: r.returnedAt ?? null };
    if (!showRejected) return { state: 'reviewed', reason: null, decidedAt: null };
    if (r.pending) return { state: 'verified', reason: null, decidedAt };
    if (r.result === 'new' || r.result === 'existing') return { state: 'in-base', reason: null, decidedAt };
    if (r.result === 'rejected') return { state: 'not-in', reason: rejectText(r.verifyReason, r.verifyNote), decidedAt };
    if (r.result === 'cross') return { state: 'not-in', reason: 'Ya estaba con otro líder', decidedAt };
    // Ya se había eliminado y el Admin lo dejó por fuera al integrar (punto 77): sin el porqué (ADR 0008)
    if (r.result === LEFT_OUT) return { state: 'not-in', reason: LEFT_OUT_TEXT, decidedAt };
    if (r.result) return { state: 'not-in', reason: 'No se pudo integrar', decidedAt };
    return { state: 'not-in', reason: 'El admin descartó la planilla', decidedAt };
  }

  // «Lo que no entró»: todo, con su motivo y su fecha (solo si el Admin se lo deja ver). Al
  // coordinador, también lo de sus ayudantes; «ya la volvieron a digitar» cuenta a todo el equipo.
  async myNotIn(me: CurrentUser) {
    const c = await this.meCoordinator(me);
    if (!c.showRejected) throw new ForbiddenException('Todavía no tienes habilitado ver lo que no entró');
    const helper = ownOnly(me);
    const scope = teamScope(me, c.personCedula, 1);
    const again = helper
      ? `n."enteredBy" = d."enteredBy"`
      : `n."sheetId" IN (SELECT ns.id FROM digitizer_sheets ns WHERE ns."fromCoordinator" = s."fromCoordinator")`;
    const [rows, current] = await Promise.all([
      this.draftsRepository.query(
        `SELECT d.id, d."personCedula", d."firstName", d."lastName", d."typedFirstName", d."typedLastName", d."leaderCedula",
                d.result, d."verifyReason", d."verifyNote", d."verifiedAt", d."createdAt", s."closedAt",
                d."enteredBy", s."enteredByName" AS "sheetBy",
                lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
                EXISTS (SELECT 1 FROM digitizer_drafts n WHERE n."personCedula" = d."personCedula" AND ${again}
                         AND n.id > d.id AND n."verifyStatus" IS DISTINCT FROM 'rejected') AS "reentered"
           FROM digitizer_drafts d
           JOIN digitizer_sheets s ON s.id = d."sheetId"
           LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
          WHERE ${scope.sql} AND NOT d.pending AND (d.result IS NULL OR d.result IN ('rejected', 'cross', 'error'))
          ORDER BY coalesce(d."verifiedAt", s."closedAt", d."createdAt") DESC, d.id DESC
          LIMIT 5000`,
        [scope.value],
      ) as Promise<Array<Record<string, any>>>,
      this.currentHelpers(me, c),
    ]);
    return rows.map((r) => ({
      id: r.id,
      cedula: r.personCedula,
      name: fullName(r.typedFirstName ?? r.firstName, r.typedLastName ?? r.lastName),
      leaderCedula: r.leaderCedula,
      leaderName: fullName(r.leaderFirst, r.leaderLast),
      registeredAt: r.createdAt,
      reentered: r.reentered,
      typedBy: typedByOf(r.enteredBy, r.sheetBy, me.username, current),
      ...this.stateFor({ ...r, pending: false }, true),
      decidedAt: r.verifiedAt ?? r.closedAt ?? null,
    }));
  }

  // Uno de su lista que todavía no se ha verificado (se puede corregir, borrar o ponerle foto):
  // el ayudante, lo suyo; el coordinador, lo suyo y lo de sus ayudantes (también de los que ya no están)
  private async myEditableDraft(me: CurrentUser, idInput: number) {
    const c = await this.meCoordinator(me);
    this.assertOpen(c);
    const draft = await this.draftsRepository.findOneBy({ id: idInput });
    if (!draft || draft.verifyStatus === null || !(await this.inMyList(me, c, draft))) throw new NotFoundException('No se encontró ese registro');
    if (!draft.pending || (draft.verifyStatus !== 'pending' && draft.verifyStatus !== 'returned'))
      throw new ForbiddenException('Ese registro ya se revisó: no se puede cambiar');
    return Object.assign(draft, { coordinator: c });
  }

  private async inMyList(me: CurrentUser, c: Coordinator, draft: { enteredBy: string; sheetId: number }): Promise<boolean> {
    if (ownOnly(me)) return draft.enteredBy === me.username;
    const rows: unknown[] = await this.draftsRepository.query(`SELECT 1 FROM digitizer_sheets WHERE id = $1 AND "fromCoordinator" = $2`, [
      draft.sheetId,
      c.personCedula,
    ]);
    return rows.length > 0;
  }

  // Corregir uno de su lista (el coordinador, también lo de sus ayudantes). Si se lo habían
  // devuelto, vuelve a quedar por verificar, con lo que había antes en lo que cambió (el
  // verificador ve «antes → ahora») y quién lo corrigió.
  async correct(me: CurrentUser, id: number, input: Partial<DraftData>, now = new Date()) {
    const draft = await this.myEditableDraft(me, id);
    const c = draft.coordinator;
    // Sigue a nombre de quien lo digitó
    const out = await this.sheets.correctDraft(draft.enteredBy, id, input);
    const after = await this.draftsRepository.findOneBy({ id });
    // Lo que el coordinador volvió a escribir ya no se «deshace» a como estaba antes del verificador
    if (draft.verifierFixes && after) {
      const keep = Object.fromEntries(
        Object.entries(draft.verifierFixes).filter(
          ([k]) => (after as unknown as Record<string, unknown>)[k] === (draft as unknown as Record<string, unknown>)[k],
        ),
      );
      if (Object.keys(keep).length !== Object.keys(draft.verifierFixes).length)
        await this.draftsRepository.update({ id }, { verifierFixes: Object.keys(keep).length ? keep : null });
    }
    if (draft.verifyStatus !== 'returned') return out;
    const before: Record<string, string | null> = {};
    for (const key of CORRECTION_FIELDS) {
      const was = (draft as unknown as Record<string, string | null>)[key] ?? null;
      const is = (after as unknown as Record<string, string | null> | null)?.[key] ?? null;
      if ((was ?? '') !== (is ?? '')) before[key] = was;
    }
    const who = await this.typist(me, c);
    await this.draftsRepository.update(
      { id, pending: true, verifyStatus: 'returned' },
      {
        verifyStatus: 'pending',
        correctedAt: now,
        correctionBefore: before,
        correctedBy: who.username,
        correctedByName: who.name,
        correctedByRole: who.role,
        verifiedBy: null,
        verifiedByName: null,
        verifiedAt: null,
      },
    );
    await recordActivity(this.draftsRepository, [{ coordinator: c.personCedula, username: who.username, name: who.name, role: who.role, at: now, counts: { corrected: 1 } }], now);
    return { ...out, corrected: true };
  }

  // «Buscar en todo lo que enviaste» (el coordinador: en toda su lista, también
  // lo de sus ayudantes): por cédula o por nombre, en todos sus líderes; dice a
  // qué líder lo puso, en qué va y quién lo digitó. Hasta 30.
  async searchMine(me: CurrentUser, queryInput: unknown) {
    const c = await this.meCoordinator(me);
    const q = text(queryInput).toUpperCase().replace(/\s+/g, ' ').slice(0, 60);
    if (q.replace(/[^0-9A-ZÁÉÍÓÚÑ]/g, '').length < 3) return [];
    const digits = q.replace(/[.\s-]/g, '');
    const words = q.split(' ').filter(Boolean).slice(0, 4);
    const scope = teamScope(me, c.personCedula, 1);
    const params: unknown[] = [scope.value];
    // Palabra por palabra y sin tildes (ver person-search.ts)
    const byName = wordsCondition(
      normText('coalesce(d."typedFirstName", d."firstName")', 'coalesce(d."typedLastName", d."lastName")'),
      words.join(' '),
      numberedParams(params),
    );
    const conditions = byName ? [byName] : [];
    if (/^\d{3,}$/.test(digits)) {
      params.push(`${digits}%`);
      conditions.push(`d."personCedula" LIKE $${params.length}`);
    }
    const [rows, current] = await Promise.all([
      this.draftsRepository.query(
        `SELECT d.*, s.status AS "sheetStatus", s."enteredByName" AS "sheetBy", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
           FROM digitizer_drafts d
           JOIN digitizer_sheets s ON s.id = d."sheetId"
           LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
          WHERE ${scope.sql} AND (${conditions.join(' OR ')})
          ORDER BY d."createdAt" DESC, d.id DESC
          LIMIT 30`,
        params,
      ) as Promise<Array<Record<string, any>>>,
      this.currentHelpers(me, c),
    ]);
    return rows.map((r) => ({
      id: r.id,
      cedula: r.personCedula,
      name: fullName(r.typedFirstName ?? r.firstName, r.typedLastName ?? r.lastName),
      leaderCedula: r.leaderCedula,
      leaderName: fullName(r.leaderFirst, r.leaderLast) || r.leaderCedula,
      registeredAt: r.createdAt,
      typedBy: typedByOf(r.enteredBy, r.sheetBy, me.username, current),
      ...this.stateFor(r, c.showRejected),
    }));
  }

  // Lo que le devolvieron para corregir, de todos sus líderes (para «Corregir ahora»):
  // al coordinador, también lo de sus ayudantes, con quién lo digitó
  async myReturned(me: CurrentUser) {
    const c = await this.meCoordinator(me);
    const scope = teamScope(me, c.personCedula, 1);
    const [rows, current] = await Promise.all([
      this.draftsRepository.query(
        `SELECT d.*, s."enteredByName" AS "sheetBy", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
           FROM digitizer_drafts d
           JOIN digitizer_sheets s ON s.id = d."sheetId"
           LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
          WHERE ${scope.sql} AND d.pending AND d."verifyStatus" = 'returned'
          ORDER BY lp."firstName", lp."lastName", d."returnedAt", d.id
          LIMIT ${RETURN_MAX}`,
        [scope.value],
      ) as Promise<Array<Record<string, any>>>,
      this.currentHelpers(me, c),
    ]);
    return Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        cedula: r.personCedula,
        leaderCedula: r.leaderCedula,
        leaderName: fullName(r.leaderFirst, r.leaderLast) || r.leaderCedula,
        firstName: r.typedFirstName ?? r.firstName,
        lastName: r.typedLastName ?? r.lastName,
        phone: r.phone,
        address: r.address,
        neighborhood: r.neighborhood,
        municipality: r.municipality,
        returnFields: String(r.returnFields ?? '').split(',').filter(Boolean),
        reason: returnText(r.returnFields, r.returnNote),
        returnedAt: r.returnedAt,
        registeredAt: r.createdAt,
        typedBy: typedByOf(r.enteredBy, r.sheetBy, me.username, current),
        photo: r.photoPath ? await photoThumbUrl(r.photoPath, r.photoAt) : null,
      })),
    );
  }

  // Borrar uno de su lista que todavía no se verificó (el coordinador, también lo de sus ayudantes)
  async remove(me: CurrentUser, id: number) {
    const draft = await this.myEditableDraft(me, id);
    const out = await this.sheets.removeDraft(draft.enteredBy, id);
    await this.sheets.closeIfDone(draft.sheetId, me.username);
    if (draft.photoPath) await this.removePhotoFiles(draft.photoPath);
    return out;
  }

  // La foto del registro (opcional): permiso para subirla directo a Amazon y después guardarla. El permiso
  // apunta a un camino de subida que ningún registro usa (draftUploadKey); al guardarla, el servidor la copia a
  // una llave propia (draftSavedKey). Así un permiso pedido antes de que el verificador decida no cambia la foto
  // ya revisada (hallazgo n.º 103).
  async photoTicket(me: CurrentUser, id: number) {
    await this.myEditableDraft(me, id);
    return photoUploadTicket(draftUploadKey(id));
  }

  async savePhoto(me: CurrentUser, id: number, pathInput: unknown) {
    const draft = await this.myEditableDraft(me, id);
    if (pathInput !== draftUploadKey(id)) throw new BadRequestException('Foto inválida');
    const saved = draftSavedKey(id);
    if (!(await copyPhoto(pathInput, saved))) throw new BadRequestException('La foto no llegó. Tómala otra vez.');
    await this.removePhotoFiles(pathInput);
    // Solo si sigue sin decidir (el verificador pudo decidir mientras tanto)
    const done = await this.draftsRepository.update(
      { id, pending: true, verifyStatus: In(['pending', 'returned']) },
      { photoPath: saved, photoAt: new Date() },
    );
    if (!done.affected) {
      await this.removePhotoFiles(saved);
      throw new ForbiddenException('Ese registro ya se revisó: no se puede cambiar');
    }
    if (draft.photoPath && draft.photoPath !== saved) await this.removePhotoFiles(draft.photoPath);
    return { saved: true };
  }

  async removePhoto(me: CurrentUser, id: number) {
    const draft = await this.myEditableDraft(me, id);
    if (!draft.photoPath) return { removed: true };
    await this.draftsRepository.update({ id }, { photoPath: null, photoAt: null });
    await this.removePhotoFiles(draft.photoPath);
    return { removed: true };
  }

  private async removePhotoFiles(key: string) {
    // Si Amazon no responde, la foto queda huérfana pero el registro ya no la usa
    await Promise.all([deletePhoto(key), deletePhoto(thumbKeyOf(key))]).catch(() => undefined);
  }

  // ======================= El verificador =======================

  private async meVerifier(me: CurrentUser): Promise<Verifier> {
    if (me.role === 'admin') return { username: me.username, name: ADMIN_VERIFIER_NAME, admin: true };
    const user = await this.usersRepository.findOne({ where: { username: me.username, role: 'digitador' }, relations: ['person'] });
    if (!user || !parseScope(user.digitizerScope).verify) throw new ForbiddenException('No tienes el permiso de verificar');
    return { username: user.username, name: fullName(user.person?.firstName, user.person?.lastName) || user.username, admin: false };
  }

  // Sus coordinadores, con lo que le falta de cada uno, y lo que lleva hoy
  async verifySummary(me: CurrentUser, now = new Date()) {
    const user = await this.meVerifier(me);
    if (user.admin) return this.adminVerifySummary(user, now);
    const coordinators: Array<Record<string, any>> = await this.coordinatorsRepository.query(
      `SELECT c."personCedula" AS cedula, p."firstName", p."lastName",
              (SELECT count(*) FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
                WHERE s."fromCoordinator" = c."personCedula" AND d.pending AND d."verifyStatus" = 'pending')::int AS "toVerify"
         FROM coordinators c LEFT JOIN persons p ON p.cedula = c."personCedula"
        WHERE c.verifier = $1
        ORDER BY 4 DESC, p."firstName", p."lastName"`,
      [user.username],
    );
    const [[{ today }], alerts] = await Promise.all([
      this.draftsRepository.query(`SELECT count(*)::int AS today FROM digitizer_drafts WHERE "verifiedBy" = $1 AND "verifiedAt" >= $2`, [
        user.username,
        colombiaDayStart(now),
      ]),
      this.alertsOf({ verifier: user.username }),
    ]);
    return {
      today,
      coordinators: coordinators.map((r) => ({
        cedula: r.cedula,
        name: fullName(r.firstName, r.lastName) || r.cedula,
        toVerify: r.toVerify,
        // De los por verificar, cuántos tienen alguna alerta de datos raros
        withAlerts: alerts.summary.get(r.cedula)?.toVerifyWithAlerts ?? 0,
      })),
    };
  }

  // El admin: los coordinadores que tienen algo por verificar, de toda la
  // campaña, cada uno con su verificador (null: no tiene, «solo tú»)
  private async adminVerifySummary(user: Verifier, now: Date) {
    const [rows, verifiers, alerts, [{ today }]] = await Promise.all([
      this.coordinatorsRepository.query(
        `SELECT c."personCedula" AS cedula, p."firstName", p."lastName", c.verifier, t."toVerify"
           FROM (SELECT s."fromCoordinator" AS cedula, count(*)::int AS "toVerify"
                   FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
                  WHERE d.pending AND d."verifyStatus" = 'pending' AND s."fromCoordinator" IS NOT NULL
                  GROUP BY 1) t
           JOIN coordinators c ON c."personCedula" = t.cedula
           LEFT JOIN persons p ON p.cedula = c."personCedula"
          ORDER BY t."toVerify" DESC, p."firstName", p."lastName"`,
      ) as Promise<Array<Record<string, any>>>,
      this.verifiers(),
      this.allAlertsSummary(),
      this.draftsRepository.query(`SELECT count(*)::int AS today FROM digitizer_drafts WHERE "verifiedBy" = $1 AND "verifiedAt" >= $2`, [
        user.username,
        colombiaDayStart(now),
      ]) as Promise<Array<{ today: number }>>,
    ]);
    const names = new Map(verifiers.map((v) => [v.username, v.name]));
    return {
      admin: true,
      today,
      coordinators: rows.map((r) => ({
        cedula: r.cedula,
        name: fullName(r.firstName, r.lastName) || r.cedula,
        toVerify: r.toVerify,
        // (las alertas de todos se guardan hasta un minuto: nunca más que los por verificar de ahora)
        withAlerts: Math.min(alerts.get(r.cedula)?.toVerifyWithAlerts ?? 0, r.toVerify),
        // Si su verificador ya no tiene el permiso (o se quitó su cuenta), sale sin verificador
        verifierName: r.verifier ? (names.get(r.verifier) ?? null) : null,
      })),
    };
  }

  // El número del menú del admin («Cargas y exportes»): lo que espera de
  // coordinadores sin verificador, que nadie más puede verificar (total: todo)
  async verifyCount() {
    const [rows, users] = await Promise.all([
      this.draftsRepository.query(
        `SELECT c.verifier, count(*)::int AS n
           FROM digitizer_drafts d
           JOIN digitizer_sheets s ON s.id = d."sheetId"
           JOIN coordinators c ON c."personCedula" = s."fromCoordinator"
          WHERE d.pending AND d."verifyStatus" = 'pending'
          GROUP BY 1`,
      ) as Promise<Array<{ verifier: string | null; n: number }>>,
      this.usersRepository.find({ where: { role: 'digitador' }, select: ['id', 'username', 'digitizerScope'] }),
    ]);
    const canVerify = new Set(users.filter((u) => parseScope(u.digitizerScope).verify).map((u) => u.username));
    let total = 0;
    let alone = 0;
    for (const r of rows) {
      total += r.n;
      if (!r.verifier || !canVerify.has(r.verifier)) alone += r.n;
    }
    return { total, alone };
  }

  // El siguiente por verificar (el más viejo primero), de todos sus
  // coordinadores o de uno; after: el que se saltó (sigue con el de después)
  async nextToVerify(me: CurrentUser, query: { coordinator?: unknown; after?: unknown }) {
    const user = await this.meVerifier(me);
    const params: unknown[] = [user.username];
    const where = [verifierScope(user, '$1'), `d.pending`, `d."verifyStatus" = 'pending'`];
    const coordinator = text(query.coordinator);
    if (coordinator) {
      params.push(coordinator);
      where.push(`s."fromCoordinator" = $${params.length}`);
    }
    const after = Number(query.after);
    if (Number.isInteger(after) && after > 0) {
      params.push(after);
      where.push(`d.id > $${params.length}`);
    }
    const [row] = await this.draftsRepository.query(
      `SELECT d.*, s."fromCoordinator", s."enteredByName" AS "sheetBy", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
         FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         JOIN coordinators c ON c."personCedula" = s."fromCoordinator"
         LEFT JOIN persons cp ON cp.cedula = s."fromCoordinator"
         LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
        WHERE ${where.join(' AND ')}
        ORDER BY d.id
        LIMIT 1`,
      params,
    );
    if (!row) return { record: null };
    return { record: await this.verifyView(row) };
  }

  // Todo lo que falta verificar, de líder en líder (primero el líder con lo más
  // viejo), para «Uno por uno» y «Tabla»: de todos sus coordinadores o de
  // uno. Con cuánto lleva cada líder («Vas en 12 de 100») y el tipo de alerta
  // de cada registro. Hasta PENDING_LIMIT filas (truncated: hay más).
  async pendingList(me: CurrentUser, query: { coordinator?: unknown }) {
    const user = await this.meVerifier(me);
    const params: unknown[] = [user.username];
    let only = '';
    const coordinator = text(query.coordinator);
    if (coordinator) {
      params.push(coordinator);
      only = `AND s."fromCoordinator" = $2`;
    }
    const rowsQuery = this.draftsRepository.query(
        `SELECT x.* FROM (
           SELECT d.id, d."personCedula", d."firstName", d."lastName", d.phone, d.address, d.neighborhood, d.municipality, d."leaderCedula",
                  s."fromCoordinator", s."enteredByName" AS "sheetBy", d."createdAt", d."photoPath", d."verifierFixes",
                  d."correctedAt",
                  min(d.id) OVER (PARTITION BY s."fromCoordinator", d."leaderCedula") AS "leaderFirstId"
             FROM digitizer_drafts d
             JOIN digitizer_sheets s ON s.id = d."sheetId"
             JOIN coordinators c ON c."personCedula" = s."fromCoordinator"
            WHERE ${verifierScope(user, '$1')} AND d.pending AND d."verifyStatus" = 'pending' ${only}
         ) x
         ORDER BY x."leaderFirstId", x.id
         LIMIT ${PENDING_LIMIT + 1}`,
        params,
      ) as Promise<Array<Record<string, any>>>;
    // El admin con «Todos»: las alertas de los coordinadores que salen en la lista (no de toda la campaña)
    const alertsQuery =
      coordinator || !user.admin
        ? this.alertsOf(coordinator ? { coordinator } : { verifier: user.username })
        : rowsQuery.then((list) => this.alertsOf({ coordinators: [...new Set(list.map((r) => r.fromCoordinator as string))] }));
    const [rows, leaders, alerts] = await Promise.all([
      rowsQuery,
      this.draftsRepository.query(
        `SELECT s."fromCoordinator" AS coordinator, d."leaderCedula" AS leader,
                cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
                count(*)::int AS total, (count(*) FILTER (WHERE d.pending AND d."verifyStatus" = 'pending'))::int AS pending
           FROM digitizer_drafts d
           JOIN digitizer_sheets s ON s.id = d."sheetId"
           JOIN coordinators c ON c."personCedula" = s."fromCoordinator"
           LEFT JOIN persons cp ON cp.cedula = s."fromCoordinator"
           LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
          WHERE ${verifierScope(user, '$1')} ${only}
          GROUP BY 1, 2, 3, 4, 5, 6
         HAVING count(*) FILTER (WHERE d.pending AND d."verifyStatus" = 'pending') > 0`,
        params,
      ) as Promise<Array<Record<string, any>>>,
      alertsQuery,
    ]);
    const names = new Map(leaders.map((l) => [`${l.coordinator}|${l.leader}`, l]));
    const shown = rows.slice(0, PENDING_LIMIT);
    return {
      truncated: rows.length > PENDING_LIMIT,
      leaders: leaders.map((l) => ({
        coordinatorCedula: l.coordinator,
        coordinatorName: fullName(l.coordFirst, l.coordLast) || l.coordinator,
        leaderCedula: l.leader,
        leaderName: fullName(l.leaderFirst, l.leaderLast) || l.leader,
        total: l.total,
        pending: l.pending,
      })),
      rows: shown.map((r) => {
        const leader = names.get(`${r.fromCoordinator}|${r.leaderCedula}`);
        return {
          id: r.id,
          cedula: r.personCedula,
          firstName: r.firstName,
          lastName: r.lastName,
          phone: r.phone,
          address: r.address,
          neighborhood: r.neighborhood,
          municipality: r.municipality,
          leaderCedula: r.leaderCedula,
          leaderName: leader ? fullName(leader.leaderFirst, leader.leaderLast) || r.leaderCedula : r.leaderCedula,
          coordinatorCedula: r.fromCoordinator,
          // Si lo digitó un ayudante del coordinador: quién
          typedBy: typedByHelper(r.sheetBy),
          registeredAt: r.createdAt,
          // La foto se pide aparte, solo de las filas que se ven (ver photosOf)
          hasPhoto: !!r.photoPath,
          // Lo que se corrigió en la tabla: cómo estaba (para «Deshacer» en la celda)
          fixed: r.verifierFixes ?? {},
          // Se lo devolvieron al coordinador y lo corrigió
          corrected: !!r.correctedAt,
          // El tipo y cuántos comparten el dato («Ver los N»; el texto completo sale al abrir el registro)
          alerts: (alerts.byRecord.get(r.id) ?? [])
            .filter(isAlert)
            .map((a) => ({
              kind: a.kind,
              tone: a.tone,
              ...(a.count !== undefined ? { count: a.count } : {}),
              // «Ya se eliminó…»: el detalle al pasar el mouse por la etiqueta
              ...(a.kind === 'removed_before' ? { text: a.text } : {}),
            })),
        };
      }),
    };
  }

  // Un registro por verificar, por su número (al tocarlo en la tabla o al
  // seguir en «Uno por uno»). Si ya se decidió, record: null y done: true.
  async pendingRecord(me: CurrentUser, id: number) {
    const user = await this.meVerifier(me);
    const [row] = await this.draftsRepository.query(
      `SELECT d.*, s."fromCoordinator", s."enteredByName" AS "sheetBy", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
         FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         JOIN coordinators c ON c."personCedula" = s."fromCoordinator"
         LEFT JOIN persons cp ON cp.cedula = s."fromCoordinator"
         LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
        WHERE ${verifierScope(user, '$1')} AND d.id = $2`,
      [user.username, id],
    );
    if (!row) throw new NotFoundException('Ese registro no está entre los que verificas');
    if (!(row.pending && row.verifyStatus === 'pending')) return { record: null, done: true };
    return { record: await this.verifyView(row) };
  }

  private async verifyView(r: Record<string, any>) {
    // Si ya vino antes y no entró: cuándo y por qué (el «2.º intento»)
    const before: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT "verifyReason", "verifyNote", "verifiedAt", "verifiedByName" FROM digitizer_drafts
        WHERE "personCedula" = $1 AND "verifyStatus" = 'rejected' AND id <> $2
        ORDER BY "verifiedAt" DESC LIMIT 5`,
      [r.personCedula, r.id],
    );
    const { byRecord } = await this.alertsOf({ coordinator: r.fromCoordinator });
    return {
      id: r.id,
      cedula: r.personCedula,
      // Las alertas de datos raros de este registro (ver coordinator-alerts.ts)
      alerts: (byRecord.get(r.id) ?? []).map(publicAlert),
      firstName: r.firstName,
      lastName: r.lastName,
      phone: r.phone,
      phone2: r.phone2,
      email: r.email,
      address: r.address,
      neighborhood: r.neighborhood,
      municipality: r.municipality,
      birthDate: r.birthDate,
      sex: r.sex,
      registeredAt: r.createdAt,
      coordinatorCedula: r.fromCoordinator,
      coordinatorName: fullName(r.coordFirst, r.coordLast),
      // Si lo digitó un ayudante del coordinador: quién («MARÍA PÉREZ, AYUDANTE DE CARLOS RUIZ»)
      typedBy: typedByHelper(r.sheetBy),
      leaderName: fullName(r.leaderFirst, r.leaderLast),
      photo: r.photoPath ? await photoViewUrl(r.photoPath, r.photoAt) : null,
      attempt: before.length + 1,
      before: before.map((b) => ({ reason: rejectText(b.verifyReason, b.verifyNote), at: b.verifiedAt, by: b.verifiedByName })),
      // Se lo devolvieron al coordinador y lo corrigió: qué se pidió y qué cambió
      corrected: r.correctedAt
        ? {
            at: r.correctedAt,
            reason: returnText(r.returnFields, r.returnNote),
            by: r.returnedByName ?? null,
            // Quién lo corrigió: el coordinador o su ayudante (null en lo de antes)
            correctedBy: correctedByOf(r),
            changes: Object.entries((r.correctionBefore ?? {}) as Record<string, string | null>).map(([key, was]) => ({
              key,
              before: was,
              after: r[key] ?? null,
            })),
          }
        : null,
    };
  }

  // Uno de sus coordinadores (si se lo pasaron a otro verificador, ya no)
  private async verifiableDraft(user: Verifier, id: number) {
    const [row] = await this.draftsRepository.query(
      `SELECT d.*, s.status AS "sheetStatus", s."fromCoordinator" FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         JOIN coordinators c ON c."personCedula" = s."fromCoordinator"
        WHERE d.id = $1 AND ${verifierScope(user, '$2')}`,
      [id, user.username],
    );
    if (!row) throw new NotFoundException('Ese registro no está entre los que verificas');
    return row as Record<string, any>;
  }

  // Quién decidió un registro (para decirlo cuando otro llegó primero)
  private async decidedBy(id: number) {
    const [row] = await this.draftsRepository.query(
      `SELECT "verifyStatus", "verifiedBy", "verifiedByName" FROM digitizer_drafts WHERE id = $1`,
      [id],
    );
    return row as Record<string, any> | undefined;
  }

  // ✓ entra · ⚠ entra para verificar después · ✗ no entra (con su motivo).
  // Con ✓ o ⚠ se guarda lo que corrigió (los nombres completos, etc.; la
  // cédula no se cambia) y se recuerdan los nombres como los escribió el coordinador.
  async decide(me: CurrentUser, id: number, input: Record<string, unknown>, now = new Date()) {
    const user = await this.meVerifier(me);
    const clean = cleanDecision(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const draft = await this.verifiableDraft(user, id);
    if (!draft.pending || draft.verifyStatus !== 'pending') throw new ConflictException(alreadyDecidedText(draft, user));
    const by = { verifiedBy: user.username, verifiedByName: user.name, verifiedAt: now };

    let changes: Partial<DigitizerDraft>;
    if (clean.decision === 'rejected') {
      changes = {
        ...by,
        verifyStatus: 'rejected',
        verifyReason: clean.reason,
        verifyNote: clean.note,
        pending: false,
        result: 'rejected',
        resultMessage: rejectText(clean.reason, clean.note),
      };
    } else {
      const fields = Object.fromEntries(Object.entries(input).filter(([k]) => Object.hasOwn(EDITABLE, k))) as Partial<DraftData>;
      const columns = draftColumns({ ...draft, ...fields } as Partial<DraftData>);
      if (!columns.firstName || !columns.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
      const renamed = columns.firstName !== draft.firstName || columns.lastName !== draft.lastName;
      // Cómo estaba lo que corrigió, para que «Deshacer» lo deje como estaba
      const fixes = mergeFixes(
        draft.verifierFixes,
        Object.fromEntries(
          VERIFY_FIX_FIELDS.filter((k) => Object.hasOwn(fields, k)).map((k) => [k, { before: draft[k] ?? null, after: columns[k] ?? null }]),
        ),
      );
      changes = {
        ...by,
        ...columns,
        verifyStatus: clean.decision,
        verifierFixes: fixes,
        ...(renamed && draft.typedFirstName === null ? { typedFirstName: draft.firstName, typedLastName: draft.lastName } : {}),
      };
    }
    const done = await this.draftsRepository.update({ id, pending: true, verifyStatus: 'pending' }, changes);
    if (!done.affected) throw new ConflictException(alreadyDecidedText(await this.decidedBy(id), user));
    if (clean.decision === 'rejected') await this.sheets.closeIfDone(draft.sheetId, user.username, now);
    await recordActivity(
      this.draftsRepository,
      [{ coordinator: draft.fromCoordinator, username: user.username, name: user.name, role: 'verifier', at: now, counts: clean.decision === 'rejected' ? { notIn: 1 } : { approved: 1 } }],
      now,
    );
    return { ok: true, decision: clean.decision };
  }

  // «Devolver para corregir»: uno o varios (desde la tabla), marcando qué
  // datos están mal. Siguen pendientes (no se integran) hasta que el
  // coordinador los corrige; solo de sus coordinadores y lo que falta verificar.
  async returnDrafts(me: CurrentUser, input: Record<string, unknown>, now = new Date()) {
    const user = await this.meVerifier(me);
    const clean = cleanReturn(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const ids = cleanIds(input.ids);
    if (ids.length === 0) throw new BadRequestException('Escoge al menos uno');
    if (ids.length > RETURN_MAX) throw new BadRequestException(`Máximo ${RETURN_MAX.toLocaleString('es-CO')} a la vez`);
    const byCoordinator = new Map<string, number>();
    const returned = await sumInParts(ids, async (part) => {
      const out = await this.draftsRepository.query(
        `UPDATE digitizer_drafts d
            SET "verifyStatus" = 'returned', "returnFields" = $2, "returnNote" = $3, "returnedAt" = $4, "returnedByName" = $5,
                "verifiedBy" = $6, "verifiedByName" = $5, "verifiedAt" = $4, "correctedAt" = NULL, "correctionBefore" = NULL,
                "correctedBy" = NULL, "correctedByName" = NULL, "correctedByRole" = NULL
           FROM digitizer_sheets s, coordinators c
          WHERE s.id = d."sheetId" AND c."personCedula" = s."fromCoordinator" AND ${verifierScope(user, '$6')}
            AND d.pending AND d."verifyStatus" = 'pending' AND d.id = ANY($1)
          RETURNING d.id, s."fromCoordinator" AS coordinator`,
        [part, clean.fields.join(','), clean.note, now, user.name, user.username],
      );
      const rows: Array<{ coordinator: string }> = Array.isArray(out) && Array.isArray(out[0]) ? out[0] : out;
      for (const r of rows) byCoordinator.set(r.coordinator, (byCoordinator.get(r.coordinator) ?? 0) + 1);
      return affectedRows(out);
    });
    if (returned === 0) {
      throw new ConflictException(ids.length === 1 ? alreadyDecidedText(await this.decidedBy(ids[0]), user) : 'Esos registros ya se verificaron');
    }
    await recordActivity(
      this.draftsRepository,
      [...byCoordinator].map(([coordinator, n]) => ({ coordinator, username: user.username, name: user.name, role: 'verifier' as const, at: now, counts: { returned: n } })),
      now,
    );
    return { returned };
  }

  // «Tabla»: las fotos de las filas que se ven (la miniatura y la grande), de
  // a PHOTOS_MAX. Firmar las direcciones de miles de fotos de una vez tarda
  // segundos: por eso no van en la lista de lo que falta.
  async photosOf(me: CurrentUser, idsInput: unknown) {
    const user = await this.meVerifier(me);
    const ids = cleanIds(text(idsInput).split(',')).slice(0, PHOTOS_MAX);
    if (ids.length === 0) return { photos: {} };
    const rows: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT d.id, d."photoPath", d."photoAt" FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         JOIN coordinators c ON c."personCedula" = s."fromCoordinator"
        WHERE ${verifierScope(user, '$1')} AND d.id = ANY($2) AND d."photoPath" IS NOT NULL`,
      [user.username, ids],
    );
    return { photos: Object.fromEntries(await draftPhotos(rows)) };
  }

  // «Tabla»: decidir varios a la vez (✓ · ⚠ · ✗ con su motivo), sin corregir
  // datos. Solo de sus coordinadores y lo que sigue por verificar (si otro
  // decidió alguno antes, ese se deja). La pantalla solo deja aprobar así a
  // los que no tienen alertas (o a un grupo que se está mirando con «Ver los N»).
  async decideMany(me: CurrentUser, input: Record<string, unknown>, now = new Date()) {
    const user = await this.meVerifier(me);
    const clean = cleanDecision(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    const ids = cleanIds(input.ids);
    if (ids.length === 0) throw new BadRequestException('Escoge al menos uno');
    if (ids.length > RETURN_MAX) throw new BadRequestException(`Máximo ${RETURN_MAX.toLocaleString('es-CO')} a la vez`);
    const rejected = clean.decision === 'rejected';
    const byCoordinator = new Map<string, number>();
    const sheets = new Set<number>();
    const decided = await sumInParts(ids, async (part) => {
      const out = await this.draftsRepository.query(
        `UPDATE digitizer_drafts d
            SET "verifyStatus" = $2, "verifyReason" = $3, "verifyNote" = $4, "verifiedBy" = $5, "verifiedByName" = $6, "verifiedAt" = $7
                ${rejected ? `, pending = false, result = 'rejected', "resultMessage" = $8` : ''}
           FROM digitizer_sheets s, coordinators c
          WHERE s.id = d."sheetId" AND c."personCedula" = s."fromCoordinator" AND ${verifierScope(user, '$5')}
            AND d.pending AND d."verifyStatus" = 'pending' AND d.id = ANY($1)
          RETURNING d.id, d."sheetId", s."fromCoordinator" AS coordinator`,
        [part, clean.decision, clean.reason, clean.note, user.username, user.name, now, ...(rejected ? [rejectText(clean.reason, clean.note)] : [])],
      );
      const rows: Array<{ sheetId: number; coordinator: string }> = Array.isArray(out) && Array.isArray(out[0]) ? out[0] : out;
      for (const r of rows) {
        byCoordinator.set(r.coordinator, (byCoordinator.get(r.coordinator) ?? 0) + 1);
        sheets.add(Number(r.sheetId));
      }
      return affectedRows(out);
    });
    if (decided === 0) {
      throw new ConflictException(ids.length === 1 ? alreadyDecidedText(await this.decidedBy(ids[0]), user) : 'Esos registros ya se verificaron');
    }
    // Si en su planilla ya no queda nada por decidir, se cierra sola (como al decidir uno)
    if (rejected) for (const sheetId of sheets) await this.sheets.closeIfDone(sheetId, user.username, now);
    await recordActivity(
      this.draftsRepository,
      [...byCoordinator].map(([coordinator, n]) => ({
        coordinator,
        username: user.username,
        name: user.name,
        role: 'verifier' as const,
        at: now,
        counts: rejected ? { notIn: n } : { approved: n },
      })),
      now,
    );
    return { decided, decision: clean.decision };
  }

  // Uno por verificar de sus coordinadores, para corregirlo en la «Tabla»
  private async fixableDraft(user: Verifier, id: number, fieldInput: unknown) {
    const field = text(fieldInput) as VerifyFixField;
    if (!(VERIFY_FIX_FIELDS as readonly string[]).includes(field)) throw new BadRequestException('Ese dato no se corrige aquí');
    const draft = await this.verifiableDraft(user, id);
    if (!draft.pending || draft.verifyStatus !== 'pending') throw new ConflictException(alreadyDecidedText(draft, user));
    return { draft, field };
  }

  // «Tabla»: corregir un dato en la celda, sin decidir todavía (la cédula no).
  // Cómo estaba se guarda (verifierFixes) para «Deshacer» en la celda y para
  // que deshacer la decisión después lo deje todo como estaba. Los nombres
  // como los escribió el coordinador quedan aparte, igual que al decidir.
  async fixDraft(me: CurrentUser, id: number, input: Record<string, unknown>) {
    const user = await this.meVerifier(me);
    const { draft, field } = await this.fixableDraft(user, id, input.field);
    const value = typeof input.value === 'string' ? input.value : '';
    const columns = draftColumns({ ...draft, [field]: value } as Partial<DraftData>);
    if (!columns.firstName || !columns.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
    const now = columns[field] ?? null;
    const was = (draft[field] as string | null) ?? null;
    if (now === was) return { field, value: now, fixed: draft.verifierFixes ?? {} };
    const fixes = mergeFixes(draft.verifierFixes, { [field]: { before: was, after: now } });
    const names = (field === 'firstName' || field === 'lastName') && draft.typedFirstName === null ? { typedFirstName: draft.firstName, typedLastName: draft.lastName } : {};
    const done = await this.draftsRepository.update({ id, pending: true, verifyStatus: 'pending' }, { [field]: now, verifierFixes: fixes, ...names });
    if (!done.affected) throw new ConflictException(alreadyDecidedText(await this.decidedBy(id), user));
    return { field, value: now, fixed: fixes ?? {} };
  }

  // «Deshacer» lo corregido en una celda (mientras siga por verificar)
  async unfixDraft(me: CurrentUser, id: number, input: Record<string, unknown>) {
    const user = await this.meVerifier(me);
    const { draft, field } = await this.fixableDraft(user, id, input.field);
    const fixes: Record<string, string | null> = { ...draft.verifierFixes };
    if (!Object.hasOwn(fixes, field)) return { field, value: draft[field] ?? null, fixed: fixes };
    const was = fixes[field];
    delete fixes[field];
    const first = field === 'firstName' ? was : draft.firstName;
    const last = field === 'lastName' ? was : draft.lastName;
    // Los nombres volvieron a quedar como los escribió el coordinador
    const names = draft.typedFirstName !== null && first === draft.typedFirstName && last === (draft.typedLastName ?? last) ? { typedFirstName: null, typedLastName: null } : {};
    const done = await this.draftsRepository.update(
      { id, pending: true, verifyStatus: 'pending' },
      { [field]: was, verifierFixes: Object.keys(fixes).length ? fixes : null, ...names },
    );
    if (!done.affected) throw new ConflictException(alreadyDecidedText(await this.decidedBy(id), user));
    return { field, value: was, fixed: fixes };
  }

  // «Ver los N»: los que comparten el dato de una alerta de un registro (el
  // mismo celular, la misma dirección, cédulas seguidas), de su mismo
  // coordinador, con cómo va cada uno y quién lo decidió. Los que siguen por
  // verificar se pueden decidir o devolver de una vez desde ahí.
  async group(me: CurrentUser, query: { id?: unknown; kind?: unknown }) {
    const user = await this.meVerifier(me);
    const id = Number(query.id);
    if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Falta el registro');
    const kind = text(query.kind) as AlertKind;
    if (!GROUP_KINDS.includes(kind)) throw new BadRequestException('Escoge qué se repite');
    const draft = await this.verifiableDraft(user, id);
    // Con lo que no entró: el grupo se sigue viendo después de decidirlo desde aquí
    const { byRecord } = await this.alertsOf({ coordinator: draft.fromCoordinator }, { withRejected: true });
    const alert = (byRecord.get(id) ?? []).find((a) => a.kind === kind);
    if (!alert?.ids?.length) throw new NotFoundException('Ese aviso ya no está: puede que ya se haya corregido');
    const all: Array<Record<string, any>> = await findInParts(alert.ids, (part) =>
      this.draftsRepository.query(
        `SELECT d.id, d."personCedula" AS cedula, d."firstName", d."lastName", d.phone, d.address, d.neighborhood, d."leaderCedula",
                d.pending, d."verifyStatus", d.result, d."verifyReason", d."returnFields", d."verifiedBy", d."verifiedByName", d."verifiedAt",
                d."photoPath", d."photoAt", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
           FROM digitizer_drafts d
           LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
          WHERE d.id = ANY($1)`,
        [part],
      ),
    );
    const statusOf = (r: Record<string, any>) => (r.pending && r.verifyStatus === 'pending' ? 'pending' : ((r.verifyStatus as string | null) ?? 'ok'));
    const name = (r: Record<string, any>) => fullName(r.firstName, r.lastName);
    all.sort(
      (a, b) =>
        Number(b.id === id) - Number(a.id === id) ||
        Number(statusOf(b) === 'pending') - Number(statusOf(a) === 'pending') ||
        name(a).localeCompare(name(b), 'es') ||
        a.id - b.id,
    );
    const rows = all.slice(0, GROUP_LIMIT);
    const photos = await draftPhotos(rows);
    const cedulas = all.map((r) => String(r.cedula)).sort((a, b) => a.length - b.length || a.localeCompare(b));
    const value =
      kind === 'cedula_sequence' ? `${cedulas[0]} a ${cedulas[cedulas.length - 1]}` : kind.startsWith('phone') ? draft.phone : draft.address;
    return {
      kind,
      value,
      text: alert.text,
      total: all.length,
      truncated: all.length > GROUP_LIMIT,
      leaders: new Set(all.map((r) => r.leaderCedula)).size,
      rows: rows.map((r) => {
        const status = statusOf(r);
        return {
          id: r.id,
          cedula: r.cedula,
          firstName: r.firstName,
          lastName: r.lastName,
          phone: r.phone,
          address: r.address,
          neighborhood: r.neighborhood,
          leaderName: fullName(r.leaderFirst, r.leaderLast) || r.leaderCedula,
          status,
          reason: status === 'rejected' ? r.verifyReason : null,
          returnFields: status === 'returned' ? String(r.returnFields ?? '').split(',').filter(Boolean) : [],
          decidedByName: status === 'pending' ? null : r.verifiedByName,
          decidedAt: status === 'pending' ? null : r.verifiedAt,
          mine: status !== 'pending' && r.verifiedBy === user.username,
          integrated: !r.pending && r.result !== 'rejected' && r.result !== LEFT_OUT,
          // Lo aprobó y el Admin lo dejó por fuera al integrar (ya se había eliminado)
          leftOut: r.result === LEFT_OUT,
          photo: photos.get(r.id) ?? null,
        };
      }),
    };
  }

  // Deshacer una decisión suya mientras no se haya integrado: vuelve a quedar
  // por verificar como estaba antes de que la tocara (lo que corrigió en la
  // tabla o al decidir, y los nombres como los escribió el coordinador)
  async undo(me: CurrentUser, id: number) {
    const user = await this.meVerifier(me);
    const draft = await this.verifiableDraft(user, id);
    if (draft.verifiedBy !== user.username) throw new ForbiddenException('Esa decisión no la tomaste tú');
    if (draft.result === LEFT_OUT) throw new ConflictException('Ya no se puede deshacer: el Admin ya lo dejó por fuera al integrar');
    const integrated = !draft.pending && draft.result !== 'rejected';
    if (draft.verifyStatus === 'pending' || integrated) throw new ConflictException('Ya no se puede deshacer: ese registro ya se integró');
    if (draft.sheetStatus === 'discarded') throw new ConflictException('Ya no se puede deshacer: la planilla se descartó');
    try {
      const done = await this.draftsRepository.update(
        { id, verifyStatus: draft.verifyStatus },
        {
          verifyStatus: 'pending',
          verifyReason: null,
          verifyNote: null,
          verifiedBy: null,
          verifiedByName: null,
          verifiedAt: null,
          pending: true,
          result: null,
          resultMessage: null,
          // Si lo había devuelto, se quita lo que pidió corregir
          ...(draft.verifyStatus === 'returned' ? { returnFields: null, returnNote: null, returnedAt: null, returnedByName: null } : {}),
          // Lo que corrigió, como estaba
          ...fixedBefore(draft.verifierFixes),
          verifierFixes: null,
          ...(draft.typedFirstName !== null ? { firstName: draft.typedFirstName, lastName: draft.typedLastName ?? draft.lastName, typedFirstName: null, typedLastName: null } : {}),
        },
      );
      if (!done.affected) throw new ConflictException('Ese registro cambió mientras tanto');
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException('El coordinador ya la volvió a digitar: decide sobre la nueva');
      throw err;
    }
    // Si su planilla se había cerrado sola (todo lo que quedaba no entró), se abre otra vez
    await this.sheetsRepository.update({ id: draft.sheetId, status: 'integrated' }, { status: 'open', closedAt: null, closedBy: null });
    // En el calendario se resta del día en que lo decidió
    const status = draft.verifyStatus as string;
    const decidedAt = new Date((status === 'returned' ? draft.returnedAt : null) ?? draft.verifiedAt ?? Date.now());
    const counts = status === 'returned' ? { returned: -1 } : status === 'rejected' ? { notIn: -1 } : { approved: -1 };
    await recordActivity(this.draftsRepository, [{ coordinator: draft.fromCoordinator, username: user.username, role: 'verifier', at: decidedAt, counts }]);
    return { ok: true };
  }

  // ======================= El Admin =======================

  // La pestaña «Coordinadores»: cada uno con lo que le dejó y cómo va (si
  // está en línea, lo de hoy, el plazo de su cuenta, si le faltan fotos), los
  // verificadores con su carga y el interruptor de la foto obligatoria
  async accessList(now = new Date()) {
    const rows: Array<Record<string, any>> = await this.coordinatorsRepository.query(
      `SELECT c."personCedula" AS cedula, p."firstName", p."lastName", g.name AS "groupName",
              c."digitEnabled", c."digitUntil", c."showRejected", c."showLeaders", c.verifier,
              EXISTS (SELECT 1 FROM users u WHERE u."personCedula" = c."personCedula" AND u.role = 'coordinator') AS "hasAccount",
              acc."lastSeenAt", acc."accessUntil",
              (p."photoPath" IS NOT NULL) AS "hasPhoto", p."photoPath", p."photoAt",
              coalesce(ld.leaders, 0) AS leaders, coalesce(ld."noPhoto", 0) AS "leadersNoPhoto",
              coalesce(st.sent, 0) AS sent, coalesce(st."toVerify", 0) AS "toVerify", coalesce(st.returned, 0) AS returned, coalesce(st.verified, 0) AS verified,
              coalesce(st."notIn", 0) AS "notIn", coalesce(st."inBase", 0) AS "inBase", st."lastAt",
              coalesce(td.today, 0) AS today,
              coalesce(hp.helpers, 0) AS helpers, coalesce(hp."helpersToday", 0) AS "helpersToday",
              coalesce(ldg.n, 0) AS "leadersDigit", rf.fields AS "ownFields"
         FROM coordinators c
         LEFT JOIN persons p ON p.cedula = c."personCedula"
         LEFT JOIN groups g ON g.code = c."groupCode"
         LEFT JOIN LATERAL (SELECT max(u."lastSeenAt") AS "lastSeenAt", max(u."accessUntil") AS "accessUntil"
                              FROM users u WHERE u."personCedula" = c."personCedula") acc ON true
         LEFT JOIN (SELECT l."coordinatorCedula", count(*)::int AS leaders,
                           (count(*) FILTER (WHERE lp."photoPath" IS NULL))::int AS "noPhoto"
                      FROM leaders l LEFT JOIN persons lp ON lp.cedula = l."personCedula"
                     GROUP BY l."coordinatorCedula") ld ON ld."coordinatorCedula" = c."personCedula"
         LEFT JOIN (SELECT l."coordinatorCedula" AS cedula, count(*)::int AS n
                      FROM leaders l JOIN coordinators c ON c."personCedula" = l."coordinatorCedula"
                     WHERE ${leaderStateSql('now()')} = 'open' GROUP BY 1) ldg ON ldg.cedula = c."personCedula"
         LEFT JOIN required_field_overrides rf ON rf."group" = 'coordinator' AND rf."personCedula" = c."personCedula"
         LEFT JOIN (${TODAY_SQL}) td ON td.cedula = c."personCedula"
         LEFT JOIN (${HELPERS_SQL}) hp ON hp.cedula = c."personCedula"
         LEFT JOIN (
           SELECT s."fromCoordinator",
                  count(*)::int AS sent,
                  (count(*) FILTER (WHERE d.pending AND d."verifyStatus" = 'pending'))::int AS "toVerify",
                  (count(*) FILTER (WHERE d.pending AND d."verifyStatus" = 'returned'))::int AS returned,
                  (count(*) FILTER (WHERE d.pending AND d."verifyStatus" IN ('ok', 'unlisted')))::int AS verified,
                  (count(*) FILTER (WHERE NOT d.pending AND (d.result IS NULL OR d.result IN ('rejected', 'cross', 'error'))))::int AS "notIn",
                  (count(*) FILTER (WHERE d.result IN ('new', 'existing')))::int AS "inBase",
                  max(d."createdAt") AS "lastAt"
             FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
            WHERE s."fromCoordinator" IS NOT NULL
            GROUP BY s."fromCoordinator"
         ) st ON st."fromCoordinator" = c."personCedula"
        ORDER BY p."firstName", p."lastName", c."personCedula"`,
      [colombiaDay(now)],
    );
    const [verifiers, photoRequired, alertSettings, alerts] = await Promise.all([
      this.verifiers(),
      this.photoRequired(),
      this.alertSettings(),
      this.allAlertsSummary(),
    ]);
    const names = new Map(verifiers.map((v) => [v.username, v.name]));
    return {
      coordinators: await Promise.all(rows.map(async (r) => ({
        cedula: r.cedula,
        name: fullName(r.firstName, r.lastName) || r.cedula,
        groupName: r.groupName ?? null,
        hasAccount: r.hasAccount,
        digitEnabled: r.digitEnabled,
        digitUntil: r.digitUntil ?? null,
        showRejected: r.showRejected,
        showLeaders: r.showLeaders,
        verifier: r.verifier ?? null,
        // Si el verificador ya no tiene el permiso (o se quitó su cuenta), sale como «sin verificador»
        verifierName: r.verifier ? (names.get(r.verifier) ?? null) : null,
        sent: r.sent,
        toVerify: r.toVerify,
        // Devueltos para corregir que el coordinador no ha corregido
        returned: r.returned,
        verified: r.verified,
        notIn: r.notIn,
        inBase: r.inBase,
        lastAt: r.lastAt ?? null,
        today: r.today,
        // Sus ayudantes (ver CoordinatorHelpersService) y de lo de hoy, cuánto digitaron ellos
        helpers: r.helpers,
        helpersToday: r.helpersToday,
        lastSeenAt: r.lastSeenAt ?? null,
        accessUntil: r.accessUntil ?? null,
        hasPhoto: r.hasPhoto,
        photo: r.photoPath ? await photoThumbUrl(r.photoPath, r.photoAt) : null,
        leaders: r.leaders,
        leadersNoPhoto: r.leadersNoPhoto,
        // Sus líderes que pueden digitar su propia gente hoy (punto 91): siguen aunque se le apague a él
        leadersDigit: r.leadersDigit,
        // Los campos obligatorios a su medida (punto 92), los mismos para su ayudante
        own: readOwnFields(r.ownFields),
        ownText: ownFieldsText(readOwnFields(r.ownFields)),
        // Alertas de datos raros en lo que ha enviado: cuántos registros y de qué tipo
        // (guardadas hasta un minuto: nunca más que los enviados de ahora)
        alerts: { withAlerts: Math.min(alerts.get(r.cedula)?.withAlerts ?? 0, r.sent), kinds: alerts.get(r.cedula)?.kinds ?? {} },
      }))),
      verifiers,
      settings: { photoRequired, alerts: alertSettings },
      now,
    };
  }

  // Lo liviano que se pide cada 30 s mientras el Admin mira la pestaña: quién
  // está en línea y lo de hoy (no vuelve a contar todo lo de cada coordinador)
  async presence(now = new Date()) {
    const rows: Array<Record<string, any>> = await this.coordinatorsRepository.query(
      `SELECT c."personCedula" AS cedula, acc."lastSeenAt", coalesce(td.today, 0) AS today, td."lastAt"
         FROM coordinators c
         LEFT JOIN LATERAL (SELECT max(u."lastSeenAt") AS "lastSeenAt" FROM users u WHERE u."personCedula" = c."personCedula") acc ON true
         LEFT JOIN (${TODAY_SQL}) td ON td.cedula = c."personCedula"
        WHERE acc."lastSeenAt" IS NOT NULL OR td.today > 0`,
      [colombiaDay(now)],
    );
    return {
      now,
      coordinators: rows.map((r) => ({ cedula: r.cedula, lastSeenAt: r.lastSeenAt ?? null, today: r.today, lastAt: r.lastAt ?? null })),
    };
  }

  // «Foto obligatoria para digitar»
  // body: { photoRequired?, alerts? } (los números de las alertas, ver coordinator-alerts.ts)
  async updateSettings(input: unknown) {
    const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    if (obj.photoRequired === undefined && obj.alerts === undefined) throw new BadRequestException('Falta decir qué se cambia');
    if (obj.photoRequired !== undefined && typeof obj.photoRequired !== 'boolean') throw new BadRequestException('Falta decir si se prende o se apaga');
    let setting = await this.settingsRepository.findOneBy({ id: 1 });
    if (!setting) setting = this.settingsRepository.create({ id: 1 });
    if (typeof obj.photoRequired === 'boolean') setting.coordinatorPhotoRequired = obj.photoRequired;
    if (obj.alerts !== undefined) {
      const alerts = cleanAlertSettings(obj.alerts, await this.alertSettings());
      if ('error' in alerts) throw new BadRequestException(alerts.error);
      setting.coordinatorAlerts = { ...alerts };
    }
    await this.settingsRepository.save(setting);
    this.allAlertsCache.delete(this.tenancy.currentCampaignId() ?? 0);
    return { photoRequired: setting.coordinatorPhotoRequired ?? true, alerts: await this.alertSettings() };
  }

  // Los digitadores con el permiso «Verificar», con cuántos coordinadores y registros tiene cada uno
  async verifiers() {
    // Lo pendiente de una sola pasada, repartido por verificador (antes, una cuenta por digitador)
    const rows: Array<Record<string, any>> = await this.usersRepository.query(
      `SELECT u.username, p."firstName", p."lastName", u."digitizerScope",
              coalesce(v.coordinators, 0)::int AS coordinators, coalesce(v."toVerify", 0)::int AS "toVerify"
         FROM users u
         LEFT JOIN persons p ON p.cedula = u."personCedula"
         LEFT JOIN (SELECT c.verifier, count(*) AS coordinators, sum(coalesce(t.n, 0)) AS "toVerify"
                      FROM coordinators c
                      LEFT JOIN (SELECT s."fromCoordinator" AS cedula, count(*) AS n
                                   FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
                                  WHERE d.pending AND d."verifyStatus" = 'pending' AND s."fromCoordinator" IS NOT NULL
                                  GROUP BY 1) t ON t.cedula = c."personCedula"
                     WHERE c.verifier IS NOT NULL
                     GROUP BY c.verifier) v ON v.verifier = u.username
        WHERE u.role = 'digitador'
        ORDER BY p."firstName", p."lastName"`,
    );
    return rows
      .filter((r) => parseScope(r.digitizerScope).verify)
      .map((r) => ({ username: r.username, name: fullName(r.firstName, r.lastName) || r.username, coordinators: r.coordinators, toVerify: r.toVerify }));
  }

  // Cambiar a uno o a varios a la vez (solo lo que se manda)
  async updateAccess(input: unknown) {
    const clean = cleanAccessChange(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    if (typeof clean.set.verifier === 'string') {
      const verifiers = await this.verifiers();
      if (!verifiers.some((v) => v.username === clean.set.verifier)) throw new BadRequestException('Ese digitador no tiene el permiso de verificar');
    }
    if (clean.set.digitUntil && clean.set.digitUntil.getTime() <= Date.now()) throw new BadRequestException('Esa fecha ya pasó: escoge una más adelante');
    const result = await this.coordinatorsRepository
      .createQueryBuilder()
      .update(Coordinator)
      .set(clean.set)
      .where(`"personCedula" = ANY(:cedulas)`, { cedulas: clean.cedulas })
      .execute();
    // «Alargar también su cuenta»: la de los que tienen un plazo de cuenta que
    // se vence antes que el de digitar (sin fecha límite: se les quita el plazo)
    let accounts = 0;
    if (clean.extendAccount && clean.set.digitEnabled !== false && 'digitUntil' in clean.set) {
      const until = clean.set.digitUntil ?? null;
      const changed: unknown[] = await this.usersRepository.query(
        `UPDATE users SET "accessUntil" = $1
          WHERE "personCedula" = ANY($2) AND role <> 'admin' AND "accessUntil" IS NOT NULL
            AND ($1::timestamptz IS NULL OR "accessUntil" < $1::timestamptz)
          RETURNING "personCedula"`,
        [until, clean.cedulas],
      );
      accounts = Array.isArray(changed[0]) ? (changed[0] as unknown[]).length : changed.length;
    }
    // El historial de plazos (para el calendario de actividad)
    if ('digitEnabled' in clean.set || 'digitUntil' in clean.set) {
      await this.coordinatorsRepository
        .query(SYNC_PERIODS_SQL, [clean.cedulas, new Date()])
        .catch((err) => this.activityLogger.warn(`No se anotó el plazo: ${err instanceof Error ? err.message : String(err)}`));
    }
    return { updated: result.affected ?? 0, accounts };
  }

  // El calendario de actividad de un coordinador (📅 en Coordinadores): sus
  // plazos y lo de cada día de toda la campaña. Liviano: un renglón por día
  // y por quien hizo algo (ver coordinator-activity.ts).
  async activityOf(cedulaInput: unknown, now = new Date()) {
    const cedula = text(cedulaInput);
    const [c]: Array<Record<string, any>> = await this.coordinatorsRepository.query(
      `SELECT c."personCedula" AS cedula, p."firstName", p."lastName", g.name AS "groupName", c."digitEnabled", c."digitUntil",
              vp."firstName" AS "verifierFirst", vp."lastName" AS "verifierLast"
         FROM coordinators c
         LEFT JOIN persons p ON p.cedula = c."personCedula"
         LEFT JOIN groups g ON g.code = c."groupCode"
         LEFT JOIN users vu ON vu.username = c.verifier
         LEFT JOIN persons vp ON vp.cedula = vu."personCedula"
        WHERE c."personCedula" = $1`,
      [cedula],
    );
    if (!c) throw new NotFoundException('No se encontró ese coordinador');
    const [rows, periods, settings] = await Promise.all([
      this.draftsRepository.query(
        `SELECT a.day, a."actorRole" AS role, a."actorUsername" AS username,
                coalesce(a."actorName", nullif(trim(coalesce(p."firstName", '') || ' ' || coalesce(p."lastName", '')), '')) AS name,
                a.typed, a.corrected, a.approved, a."notIn", a.returned, a.integrated, a.login, a."firstAt", a."lastAt"
           FROM coordinator_activity a
           LEFT JOIN users u ON u.username = a."actorUsername"
           LEFT JOIN persons p ON p.cedula = u."personCedula"
          WHERE a."coordinatorCedula" = $1
          ORDER BY a.day`,
        [cedula],
      ),
      this.draftsRepository.query(
        `SELECT id, "startedAt", until, "endedAt", inferred FROM coordinator_digit_periods WHERE "coordinatorCedula" = $1 ORDER BY "startedAt", id`,
        [cedula],
      ),
      this.settingsRepository.query(`SELECT "activitySince" AS since FROM system_settings WHERE id = 1`),
    ]);
    const days = assembleDays(rows);
    return {
      coordinator: {
        cedula: c.cedula,
        name: fullName(c.firstName, c.lastName) || c.cedula,
        groupName: c.groupName ?? null,
        verifierName: fullName(c.verifierFirst, c.verifierLast) || null,
        state: digitState(c as { digitEnabled: boolean; digitUntil: Date | null }, now),
      },
      verifiers: verifierHistory(days),
      plazos: plazoList(periods, now),
      days,
      since: settings[0]?.since ?? null,
      today: colombiaDay(now),
    };
  }

  // «Ver los 32»: lo que digitó un día (de a TYPED_PAGE), con en qué va cada uno
  async typedOn(cedulaInput: unknown, dayInput: unknown, offsetInput: unknown) {
    const cedula = text(cedulaInput);
    const day = text(dayInput);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('Ese día no es válido');
    const offset = Math.max(0, Math.trunc(Number(offsetInput) || 0));
    const [rows, counted]: [Array<Record<string, any>>, Array<{ total: number }>] = await Promise.all([
      this.draftsRepository.query(
        `SELECT d.id, d."personCedula", d."firstName", d."lastName", d."leaderCedula", d."createdAt", d.pending, d."verifyStatus", d.result,
                d."verifyReason", d."verifyNote", d."verifiedAt", d."returnFields", d."returnNote", d."returnedAt",
                s."enteredByName" AS "sheetBy", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
           FROM digitizer_sheets s
           JOIN digitizer_drafts d ON d."sheetId" = s.id
           LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
          WHERE s."fromCoordinator" = $1 AND s.day = $2
          ORDER BY d."createdAt", d.id
          LIMIT ${TYPED_PAGE} OFFSET $3`,
        [cedula, day, offset],
      ),
      this.draftsRepository.query(
        `SELECT count(*)::int AS total FROM digitizer_sheets s JOIN digitizer_drafts d ON d."sheetId" = s.id WHERE s."fromCoordinator" = $1 AND s.day = $2`,
        [cedula, day],
      ),
    ]);
    return {
      total: counted[0]?.total ?? 0,
      items: rows.map((r) => ({
        id: r.id,
        cedula: r.personCedula,
        name: fullName(r.firstName, r.lastName) || r.personCedula,
        leaderName: fullName(r.leaderFirst, r.leaderLast) || r.leaderCedula,
        at: r.createdAt,
        // Si lo digitó un ayudante (lo demás, el coordinador)
        typedBy: typedByHelper(r.sheetBy),
        ...this.stateFor(r, true),
      })),
    };
  }

  // «Historial» (junto al calendario): todo lo que digitó él o sus ayudantes, lo más nuevo primero, de
  // a HISTORY_PAGE, con cuántos hay en cada estado (con los mismos filtros, sin el del estado) y quiénes
  // digitaron (para el filtro «Lo digitó»)
  async historyOf(cedulaInput: unknown, query: Record<string, unknown> = {}) {
    const cedula = await this.historyCoordinator(cedulaInput);
    const f = cleanHistoryFilters(query);
    const { where, params } = this.historyWhere(cedula, f);
    const base = `FROM digitizer_sheets s JOIN digitizer_drafts d ON d."sheetId" = s.id WHERE ${where.join(' AND ')}`;
    const state = f.state && (COORD_STATES as readonly string[]).includes(f.state) ? f.state : null;
    const [counted, typists, rows] = await Promise.all([
      this.draftsRepository.query(`SELECT ${COORD_STATE_SQL} AS state, count(*)::int AS n ${base} GROUP BY 1`, params) as Promise<
        Array<{ state: string; n: number }>
      >,
      this.draftsRepository.query(
        `SELECT s."enteredBy" AS username, max(s."enteredByName") AS name, count(*)::int AS n
           FROM digitizer_sheets s JOIN digitizer_drafts d ON d."sheetId" = s.id WHERE s."fromCoordinator" = $1 GROUP BY 1 ORDER BY 3 DESC`,
        [cedula],
      ) as Promise<Array<{ username: string; name: string | null; n: number }>>,
      this.historyRows(base, params, state, HISTORY_PAGE, f.offset),
    ]);
    const counts = Object.fromEntries(COORD_STATES.map((k) => [k, counted.find((c) => c.state === k)?.n ?? 0]));
    const all = counted.reduce((sum, c) => sum + c.n, 0);
    return {
      total: state ? counts[state] : all,
      counts: { all, ...counts },
      typists: typists.map((t) => ({
        username: t.username,
        name: typedByHelper(t.name) ?? 'Él (el coordinador)',
        helper: !!typedByHelper(t.name) && !isLeaderSheet(t.name),
        // El líder que digitó su propia gente (punto 91)
        leader: isLeaderSheet(t.name),
        n: t.n,
      })),
      page: HISTORY_PAGE,
      items: rows,
    };
  }

  // «Descargar» › Excel: «Por día», «Todo lo que digitó» (por partes) y «Plazos», de las fechas escogidas
  async historyExcel(cedulaInput: unknown, query: Record<string, unknown> = {}) {
    const cedula = await this.historyCoordinator(cedulaInput);
    const f = cleanHistoryFilters(query);
    const activity = await this.activityOf(cedula);
    const days = activity.days.filter((d) => inRange(d.day, f.from, f.to));
    const perDay = days.map((d) => ({
      Día: isoDayText(d.day),
      Digitó: d.typed,
      Él: d.typed - d.helpers.reduce((sum, h) => sum + h.typed, 0) - d.leaders.reduce((sum, h) => sum + h.typed, 0),
      Ayudantes: d.helpers.map((h) => `${helperShortName(h.name)} ${h.typed}`).join(' · '),
      Líderes: d.leaders.map((h) => `${helperShortName(h.name)} ${h.typed}`).join(' · '),
      Corregidos: d.corrected,
      Aprobados: d.approved,
      'No entraron': d.notIn,
      Devueltos: d.returned,
      'A la base': d.integrated,
      'Entró a la app': d.login ? 'Sí' : 'No',
      'Primera hora': hourText(d.firstAt),
      'Última hora': hourText(d.lastAt),
    }));
    const { where, params } = this.historyWhere(cedula, { ...f, q: '', by: null });
    const base = `FROM digitizer_sheets s JOIN digitizer_drafts d ON d."sheetId" = s.id WHERE ${where.join(' AND ')}`;
    const all: Array<Record<string, unknown>> = [];
    for (let offset = 0; ; offset += HISTORY_EXPORT_PART) {
      const part = await this.historyRows(base, params, null, HISTORY_EXPORT_PART, offset);
      for (const r of part)
        all.push({
          Día: dayText(r.at),
          Hora: hourText(r.at),
          Cédula: r.cedula,
          Nombre: r.name,
          Líder: r.leaderName,
          'Lo digitó': r.typedBy ?? 'Él',
          'Cómo va': COORD_STATE_TEXT[r.state] ?? r.state,
          Motivo: r.reason ?? '',
          'Lo revisó': r.reviewedBy ?? '',
          Revisado: dayText(r.decidedAt),
        });
      if (part.length < HISTORY_EXPORT_PART) break;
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
          Aprobados: inside.reduce((sum, d) => sum + d.approved, 0),
          'No entraron': inside.reduce((sum, d) => sum + d.notIn, 0),
          Devueltos: inside.reduce((sum, d) => sum + d.returned, 0),
        };
      });
    return {
      buffer: workbook([
        { name: 'Por día', rows: perDay },
        { name: 'Todo lo que digitó', rows: all },
        { name: 'Plazos', rows: plazos },
      ]),
      fileName: historyFileName(activity.coordinator.name, f.from, f.to),
    };
  }

  private async historyCoordinator(cedulaInput: unknown): Promise<string> {
    const cedula = text(cedulaInput);
    const [c] = (await this.coordinatorsRepository.query(`SELECT 1 FROM coordinators WHERE "personCedula" = $1`, [cedula])) as unknown[];
    if (!c) throw new NotFoundException('No se encontró ese coordinador');
    return cedula;
  }

  private historyWhere(cedula: string, f: HistoryFilters) {
    const params: unknown[] = [cedula];
    const where = ['s."fromCoordinator" = $1', ...rangeSql('d."createdAt"', params, f.from, f.to)];
    const search = searchSql(f.q, params, 'd."personCedula"', 'd."firstName"', 'd."lastName"');
    if (search) where.push(search);
    if (f.by) {
      params.push(f.by);
      where.push(`s."enteredBy" = $${params.length}`);
    }
    return { where, params };
  }

  private async historyRows(base: string, params: unknown[], state: string | null, limit: number, offset: number) {
    const all = [...params];
    let extra = '';
    if (state) {
      all.push(state);
      extra = ` AND ${COORD_STATE_SQL} = $${all.length}`;
    }
    const withLeader = base.replace(' WHERE ', ' LEFT JOIN persons lp ON lp.cedula = d."leaderCedula" WHERE ');
    const rows: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT d.id, d."personCedula", d."firstName", d."lastName", d."leaderCedula", d."createdAt", d.pending, d."verifyStatus", d.result,
              d."verifyReason", d."verifyNote", d."verifiedAt", d."verifiedByName", d."returnFields", d."returnNote", d."returnedAt",
              d."returnedByName", s."enteredByName" AS "sheetBy", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
         ${withLeader}${extra}
        ORDER BY d."createdAt" DESC, d.id DESC
        LIMIT ${Math.trunc(limit)} OFFSET ${Math.trunc(offset)}`,
      all,
    );
    return rows.map((r) => {
      const st = this.stateFor(r, true);
      return {
        id: r.id as number,
        cedula: r.personCedula as string,
        name: fullName(r.firstName, r.lastName) || r.personCedula,
        leaderName: fullName(r.leaderFirst, r.leaderLast) || r.leaderCedula,
        at: r.createdAt as Date,
        typedBy: typedByHelper(r.sheetBy),
        state: st.state,
        reason: st.reason,
        decidedAt: st.decidedAt,
        reviewedBy: (st.state === 'returned' ? r.returnedByName : st.state === 'to-verify' ? null : r.verifiedByName) ?? null,
      };
    });
  }

  // «⬇ No entraron»: lo de los coordinadores que no entró (de uno o de todos), para el Excel
  async notInRows(coordinatorInput: unknown) {
    const coordinator = text(coordinatorInput);
    const rows: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT d."personCedula", d."firstName", d."lastName", d."typedFirstName", d."typedLastName", d."leaderCedula",
              d.result, d."verifyReason", d."verifyNote", d."verifiedAt", d."verifiedByName", d."createdAt", s."closedAt",
              s."fromCoordinator", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast"
         FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         LEFT JOIN persons cp ON cp.cedula = s."fromCoordinator"
         LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
        WHERE s."fromCoordinator" IS NOT NULL ${coordinator ? `AND s."fromCoordinator" = $1` : ''}
          AND NOT d.pending AND (d.result IS NULL OR d.result IN ('rejected', 'cross', 'error', 'left-out'))
        ORDER BY cp."firstName", cp."lastName", s."fromCoordinator", lp."firstName", lp."lastName", d.id`,
      coordinator ? [coordinator] : [],
    );
    return rows.map((r) => ({
      coordinatorCedula: r.fromCoordinator,
      coordinatorName: fullName(r.coordFirst, r.coordLast),
      leaderCedula: r.leaderCedula,
      leaderName: fullName(r.leaderFirst, r.leaderLast),
      cedula: r.personCedula,
      name: fullName(r.typedFirstName ?? r.firstName, r.typedLastName ?? r.lastName),
      // El Admin sí ve por qué lo dejó por fuera
      reason: r.result === LEFT_OUT ? 'Lo dejaste por fuera: ya se había eliminado como afiliado' : this.stateFor({ ...r, pending: false }, true).reason,
      verifiedByName: r.verifiedByName ?? null,
      registeredAt: r.createdAt,
      decidedAt: r.verifiedAt ?? r.closedAt ?? null,
    }));
  }

  // «⚠ Por verificar después»: los que entraron sin aparecer en ningún
  // sistema y nadie ha vuelto a revisar
  async followUps() {
    const rows: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT d.id, d."personCedula", d."firstName", d."lastName", d."leaderCedula", d."verifiedAt", d."verifiedByName",
              s."fromCoordinator", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
              (a."leaderCedula" = d."leaderCedula") AS "stillThere"
         FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         LEFT JOIN persons cp ON cp.cedula = s."fromCoordinator"
         LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
         LEFT JOIN affiliates a ON a."personCedula" = d."personCedula"
        WHERE d."verifyStatus" = 'unlisted' AND d.result IN ('new', 'existing') AND d."followUpAt" IS NULL
        ORDER BY d."verifiedAt", d.id
        LIMIT 5000`,
    );
    return rows.map((r) => ({
      id: r.id,
      cedula: r.personCedula,
      name: fullName(r.firstName, r.lastName),
      leaderName: fullName(r.leaderFirst, r.leaderLast),
      coordinatorName: fullName(r.coordFirst, r.coordLast),
      verifiedAt: r.verifiedAt,
      verifiedByName: r.verifiedByName ?? null,
      stillThere: !!r.stillThere,
    }));
  }

  // Ya se revisó: «Confirmar» (se queda) o «Quitar» (sale de la base, si
  // sigue con ese líder). Sale de la lista en los dos casos.
  async resolveFollowUp(id: number, action: unknown, now = new Date()) {
    if (action !== 'confirm' && action !== 'remove') throw new BadRequestException('Escoge si se queda o se quita');
    const draft = await this.draftsRepository.findOneBy({ id, verifyStatus: 'unlisted' });
    if (!draft || !['new', 'existing'].includes(draft.result ?? '') || draft.followUpAt) throw new NotFoundException('Ese registro ya no está por verificar');
    if (action === 'remove') {
      const affiliate = await this.affiliatesRepository.findOneBy({ personCedula: draft.personCedula });
      if (affiliate && affiliate.leaderCedula === draft.leaderCedula) await this.affiliatesService.remove(draft.personCedula);
    }
    await this.draftsRepository.update({ id }, { followUpAt: now, resultMessage: action === 'remove' ? 'Se quitó después de verificar' : 'Confirmado después de verificar' });
    return { ok: true };
  }
}

// Lo que el verificador corrigió, como estaba (solo los datos que se corrigen)
const fixedBefore = (fixes: Record<string, string | null> | null | undefined): Record<string, string | null> =>
  Object.fromEntries(Object.entries(fixes ?? {}).filter(([k]) => (VERIFY_FIX_FIELDS as readonly string[]).includes(k)));

// Lo que el verificador puede corregir (la cédula no)
const EDITABLE: Record<string, true> = {
  firstName: true,
  lastName: true,
  phone: true,
  phone2: true,
  email: true,
  address: true,
  neighborhood: true,
  municipality: true,
  birthDate: true,
  sex: true,
};
