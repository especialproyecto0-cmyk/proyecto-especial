import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NEXT_SESSION, updateAccount } from '../users/account-writes.js';
import * as bcrypt from 'bcrypt';
import * as XLSX from 'xlsx';
import { TransportCoordinatorCars, TransportDelivery, TransportPointPlan, TransportRecommender, TransportSettings, TransportTrustedCar } from './transport.entities.js';
import { TransportPointsService, PointView } from './transport-points.service.js';
import {
  cleanCarsSplit,
  cleanDateTime,
  cleanDeadline,
  cleanDriverCedula,
  cleanElectionDay,
  cleanName,
  cleanPhone,
  cleanRecommendMode,
  dayEnd,
  isErr,
  isPractice,
  normalizePlate,
  plateLabel,
  pointUsernameBase,
  titleCase,
} from './transport.rules.js';
import { User } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { LoginAttempts, loginKey } from '../auth/login-attempts.service.js';
import { seal, unseal } from '../auth/secret-box.js';
import { helperPassword } from '../digitizers/coordinator-helpers.rules.js';
import { BULK_MAX, cleanCedulas } from '../shared/id-list.js';
import { findInParts, inParts, ROWS_PER_INSERT } from '../shared/in-parts.js';
import { allWords, normText, wordPatterns } from '../people/person-search.js';
import { TransportEventsService } from './transport-events.service.js';

const NO_POINT_USER = 'Ese punto no tiene usuario';

// La planeación de Transporte (ver docs/adr/0002 y 0017): el admin escoge los
// puntos de la campaña, pone a cada coordinador en su punto con su número fijo
// de carros y le pasa a la empresa la lista de carros recomendados, que anotan
// los coordinadores habilitados en su panel (y el admin).

export const POINT_ROLE = 'encargado_punto';
const POINT_ID_PREFIX = 'PTO';
const PAGE = 50;

const fullName = (p?: { firstName?: string | null; lastName?: string | null } | null) => (p?.firstName ? `${p.firstName} ${p.lastName ?? ''}`.trim() : '');

const bad = (value: unknown) => {
  if (isErr(value)) throw new BadRequestException(value.error);
};

export interface SettingsView {
  electionDay: string | null;
  trustedClosesAt: Date | null;
  exportedAt: Date | null;
  changedSinceExport: boolean;
  // Antes del día de elecciones, lo del punto es de práctica
  practice: boolean;
  dayOver: boolean;
  trustedOpen: boolean;
  // Quién puede recomendar carros: todos los coordinadores o solo los escogidos
  recommendMode: 'all' | 'some';
}

type RecommendedRow = TransportTrustedCar & { firstName?: string | null; lastName?: string | null };

export const NEEDS_MANAGER = 'Escribe primero el nombre del encargado del punto: el usuario es para él.';

@Injectable()
export class TransportPlanService {
  constructor(
    @InjectRepository(TransportSettings) private readonly settingsRepo: Repository<TransportSettings>,
    @InjectRepository(TransportPointPlan) private readonly plans: Repository<TransportPointPlan>,
    @InjectRepository(TransportCoordinatorCars) private readonly carsRepo: Repository<TransportCoordinatorCars>,
    @InjectRepository(TransportTrustedCar) private readonly trustedRepo: Repository<TransportTrustedCar>,
    @InjectRepository(TransportRecommender) private readonly recommenders: Repository<TransportRecommender>,
    @InjectRepository(TransportDelivery) private readonly deliveries: Repository<TransportDelivery>,
    @InjectRepository(Coordinator) private readonly coordinators: Repository<Coordinator>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Person) private readonly people: Repository<Person>,
    private readonly points: TransportPointsService,
    private readonly tenancy: TenancyService,
    @Optional() private readonly loginAttempts?: LoginAttempts,
    // Para cerrar los avisos en vivo del punto al cambiarle la clave o quitarlo (hallazgo n.º 152)
    @Optional() private readonly events?: TransportEventsService,
  ) {}

  private closeLive(username: string) {
    const campaignId = this.tenancy.currentCampaignId();
    if (campaignId !== undefined) this.events?.closeAccount(campaignId, username);
  }

  // ---- Lo general ----

  async rawSettings(): Promise<TransportSettings> {
    return (
      (await this.settingsRepo.findOneBy({ id: 1 })) ??
      this.settingsRepo.create({ id: 1, electionDay: null, trustedClosesAt: null, recommendMode: null, exportedAt: null, changedSinceExport: false })
    );
  }

  async settings(now = new Date()): Promise<SettingsView> {
    const s = await this.rawSettings();
    await this.recommendMode(s);
    return settingsView(s, now);
  }

  // Quién puede recomendar. Una campaña de antes del punto 65 (sin decidir) pasa
  // una sola vez a «Solo los que escojas» con los que ya podían anotar (tenían
  // carros) o ya anotaron: nadie que estaba anotando pierde el permiso. Se puede
  // repetir sin daño (dos servidores a la vez).
  private async recommendMode(s: TransportSettings): Promise<'all' | 'some'> {
    if (s.recommendMode === 'all' || s.recommendMode === 'some') return s.recommendMode;
    await this.recommenders.query(
      `INSERT INTO transport_recommenders ("coordinatorCedula")
       SELECT DISTINCT c FROM (
         SELECT "coordinatorCedula" AS c FROM transport_coordinator_cars WHERE cars > 0
         UNION SELECT "coordinatorCedula" FROM transport_trusted_cars WHERE "coordinatorCedula" IS NOT NULL
       ) x
       ON CONFLICT DO NOTHING`,
    );
    await this.settingsRepo.query(
      `INSERT INTO transport_settings (id, "recommendMode") VALUES (1, 'some')
       ON CONFLICT (id) DO UPDATE SET "recommendMode" = coalesce(transport_settings."recommendMode", 'some')`,
    );
    s.recommendMode = 'some';
    return 'some';
  }

  async saveSettings(input: { electionDay?: unknown; trustedClosesAt?: unknown; recommendMode?: unknown }) {
    const s = await this.rawSettings();
    const before = s.electionDay;
    if (input.electionDay !== undefined) {
      const day = cleanElectionDay(input.electionDay);
      bad(day);
      s.electionDay = day as string | null;
    }
    if (input.trustedClosesAt !== undefined) {
      const at = cleanDateTime(input.trustedClosesAt);
      bad(at);
      s.trustedClosesAt = at as Date | null;
    }
    if (input.recommendMode !== undefined) {
      const mode = cleanRecommendMode(input.recommendMode);
      bad(mode);
      await this.recommendMode(s);
      s.recommendMode = mode as 'all' | 'some';
    }
    await this.settingsRepo.save(s);
    // Las cuentas de los puntos vencen la noche del día de elecciones
    if (s.electionDay && s.electionDay !== before) {
      await this.users.update({ role: POINT_ROLE as User['role'] }, { accessUntil: dayEnd(s.electionDay) });
    }
    return this.settings();
  }

  // Algo cambió en lo que va para la empresa: si ya la descargó, recordarle mandarla otra vez
  private async markChanged() {
    await this.settingsRepo.query(`UPDATE transport_settings SET "changedSinceExport" = true WHERE id = 1 AND "exportedAt" IS NOT NULL`);
  }

  private async namesOf(cedulas: string[]): Promise<Map<string, { name: string; phone: string | null }>> {
    if (cedulas.length === 0) return new Map();
    const rows: Array<{ cedula: string; firstName: string; lastName: string; phone: string | null }> = await this.people.query(
      `SELECT cedula, "firstName", "lastName", phone FROM persons WHERE cedula = ANY($1)`,
      [cedulas],
    );
    return new Map(rows.map((r) => [r.cedula, { name: fullName(r) || r.cedula, phone: r.phone ?? null }]));
  }

  // Las placas que están más de una vez en la lista (de antes del punto 65, cuando
  // dos coordinadores podían anotar la misma): el admin decide con cuál se queda
  private async duplicatePlates(): Promise<Set<string>> {
    const rows: Array<{ plate: string }> = await this.trustedRepo.query(`SELECT plate FROM transport_trusted_cars GROUP BY plate HAVING count(*) > 1`);
    return new Set(rows.map((r) => r.plate));
  }

  private async recommendedCounts(): Promise<{ all: number; missing: number }> {
    const [row]: Array<{ all: number; missing: number }> = await this.trustedRepo.query(
      `SELECT count(*)::int AS all, (count(*) FILTER (WHERE "driverCedula" IS NULL))::int AS missing FROM transport_trusted_cars`,
    );
    return row ?? { all: 0, missing: 0 };
  }

  // ---- El admin: los puntos de la campaña ----

  async overview(now = new Date()) {
    const [settings, plans, carRows, recommended, dups, coordinatorsTotal] = await Promise.all([
      this.settings(now),
      this.plans.find(),
      this.carsRepo.find({ order: { id: 'ASC' } }),
      this.recommendedCounts(),
      this.duplicatePlates(),
      this.coordinators.count(),
    ]);
    const pointInfo = await this.points.byIds(plans.map((p) => p.pointId));
    const names = await this.namesOf([...new Set(carRows.map((r) => r.coordinatorCedula))]);
    const withCars = new Set(carRows.filter((r) => r.cars > 0).map((r) => r.coordinatorCedula));
    const coordinatorRow = (r: TransportCoordinatorCars) => ({
      cedula: r.coordinatorCedula,
      name: names.get(r.coordinatorCedula)?.name ?? r.coordinatorCedula,
      cars: r.cars,
    });

    const rows = plans
      .map((plan) => {
        const coords = carRows.filter((r) => r.pointId === plan.pointId).map(coordinatorRow).sort((a, b) => b.cars - a.cars || a.name.localeCompare(b.name));
        const cars = coords.reduce((s, c) => s + c.cars, 0);
        return {
          point: pointInfo.get(plan.pointId) ?? null,
          pointId: plan.pointId,
          deadline: plan.deadline,
          managerName: plan.managerName,
          managerPhone: plan.managerPhone,
          hasUser: !!plan.userId,
          coordinators: coords,
          cars,
        };
      })
      .sort((a, b) => (a.point?.name ?? '').localeCompare(b.point?.name ?? ''));
    const noPoint = carRows.filter((r) => r.pointId === null).map(coordinatorRow);

    const totalCars = carRows.reduce((s, r) => s + r.cars, 0);
    const alerts: Array<{ kind: string; level: 'red' | 'orange' | 'blue'; text: string; pointId?: number }> = [];
    if (!settings.electionDay) alerts.push({ kind: 'electionDay', level: 'red', text: 'Falta el día de elecciones. Con él vencen las cuentas de los puntos esa noche.' });
    for (const r of rows) {
      if (!r.managerName) alerts.push({ kind: 'manager', level: 'red', text: `${r.point?.name ?? 'Un punto'} no tiene encargado.`, pointId: r.pointId });
      else if (!r.hasUser) alerts.push({ kind: 'user', level: 'orange', text: `${r.point?.name ?? 'Un punto'}: falta crear el usuario del punto.`, pointId: r.pointId });
      if (r.point && !r.point.active) alerts.push({ kind: 'inactive', level: 'orange', text: `El Super Admin desactivó ${r.point.name}. Pasa sus coordinadores a otro punto.`, pointId: r.pointId });
    }
    if (noPoint.length > 0) {
      alerts.push({
        kind: 'noPoint',
        level: 'orange',
        text: noPoint.length === 1 ? `${titleCase(noPoint[0].name)} tiene ${noPoint[0].cars} carros pero no tiene punto.` : `${noPoint.length} coordinadores tienen carros pero no tienen punto.`,
      });
    }
    if (dups.size > 0) alerts.push({ kind: 'duplicates', level: 'orange', text: dups.size === 1 ? 'Una placa recomendada está dos veces en la lista.' : `${dups.size} placas recomendadas están dos veces en la lista.` });
    if (recommended.missing > 0) {
      alerts.push({
        kind: 'missingId',
        level: 'orange',
        text: recommended.missing === 1 ? 'A un carro recomendado le falta la cédula del conductor.' : `A ${recommended.missing} carros recomendados les falta la cédula del conductor.`,
      });
    }

    return {
      settings,
      totals: {
        cars: totalCars,
        points: rows.length,
        coordinatorsWithCars: withCars.size,
        coordinators: coordinatorsTotal,
        recommended: recommended.all,
      },
      alerts,
      points: rows,
      noPoint,
    };
  }

  // Los puntos de la plataforma para escoger (los que ya usa salen marcados)
  async available(query: { q?: unknown; city?: unknown; offset?: unknown }) {
    const list = await this.points.list({ ...query, active: 'true' });
    const used = new Set((await this.plans.find({ select: { pointId: true } })).map((p) => p.pointId));
    return { ...list, points: list.points.map((p) => ({ ...p, used: used.has(p.id) })) };
  }

  async usePoint(pointId: number) {
    const point = await this.points.one(pointId);
    if (!point.active) throw new BadRequestException('Ese punto está desactivado');
    if (await this.plans.findOneBy({ pointId })) return this.overview();
    await this.plans.save(this.plans.create({ pointId }));
    await this.markChanged();
    return this.overview();
  }

  async unusePoint(pointId: number) {
    const plan = await this.planOrFail(pointId);
    if (await this.carsRepo.count({ where: { pointId } })) throw new BadRequestException('Primero pasa a otro punto a los coordinadores de aquí');
    if (await this.deliveries.count({ where: { pointId, practice: false } })) throw new BadRequestException('Este punto ya tiene entregas del día de elecciones');
    if (plan.userId) await this.removePointUser(plan);
    await this.plans.delete({ pointId });
    await this.markChanged();
    return this.overview();
  }

  private async planOrFail(pointId: number) {
    const plan = Number.isInteger(pointId) && pointId > 0 ? await this.plans.findOneBy({ pointId }) : null;
    if (!plan) throw new NotFoundException('La campaña no usa ese punto');
    return plan;
  }

  async savePlan(pointId: number, input: { deadline?: unknown; managerName?: unknown; managerPhone?: unknown }) {
    const plan = await this.planOrFail(pointId);
    if (input.deadline !== undefined) {
      const deadline = cleanDeadline(input.deadline);
      bad(deadline);
      plan.deadline = deadline as string | null;
    }
    if (input.managerName !== undefined) {
      const name = cleanName(input.managerName, 'el nombre del encargado', { required: false, max: 60 });
      bad(name);
      // Con usuario, el punto no se queda sin encargado (punto 82)
      if (!name && plan.userId) throw new BadRequestException('Este punto ya tiene usuario: el encargado no puede quedar vacío. Si cambió, escribe el nombre del nuevo.');
      plan.managerName = name ? (name as string).toUpperCase() : null;
    }
    if (input.managerPhone !== undefined) {
      const phone = cleanPhone(input.managerPhone);
      bad(phone);
      plan.managerPhone = phone as string | null;
    }
    await this.plans.save(plan);
    await this.markChanged();
    return this.overview();
  }

  // ---- El usuario del punto (ver docs/adr/0003) ----

  async pointUser(pointId: number) {
    const plan = await this.planOrFail(pointId);
    const user = plan.userId ? await this.users.findOneBy({ id: plan.userId }) : null;
    if (!user) return { exists: false };
    return { exists: true, username: user.username, password: unseal(user.helperSecret), accessUntil: user.accessUntil, lastSeenAt: user.lastSeenAt ?? null };
  }

  async createPointUser(pointId: number) {
    const plan = await this.planOrFail(pointId);
    if (plan.userId && (await this.users.findOneBy({ id: plan.userId }))) return this.pointUser(pointId);
    // El usuario es de alguien: primero el encargado (punto 82)
    if (!plan.managerName) throw new BadRequestException(NEEDS_MANAGER);
    const settings = await this.rawSettings();
    if (!settings.electionDay) throw new BadRequestException('Pon primero el día de elecciones: el usuario del punto vence esa noche');
    const point = await this.points.one(pointId);

    let personCedula = syntheticId();
    while (await this.people.findOneBy({ cedula: personCedula })) personCedula = syntheticId();
    await this.people.save(this.people.create({ cedula: personCedula, firstName: 'PUNTO', lastName: point.name.toUpperCase() }));

    const base = pointUsernameBase(point.name);
    let username = base;
    for (let n = 2; (await this.users.findOneBy({ username })) || (await this.tenancy.isUsernameTakenElsewhere(username)); n++) username = `${base}${n}`;
    const password = helperPassword();
    const user = await this.users.save(
      this.users.create({
        personCedula,
        username,
        passwordHash: await bcrypt.hash(password, 10),
        role: POINT_ROLE as User['role'],
        helperSecret: seal(password),
        transportPointId: pointId,
        accessUntil: dayEnd(settings.electionDay),
      }),
    );
    plan.userId = user.id;
    await this.plans.save(plan);
    return this.pointUser(pointId);
  }

  // Contraseña nueva: la de antes deja de servir y se cierran todos los celulares del punto
  async newPointPassword(pointId: number) {
    const plan = await this.planOrFail(pointId);
    if (!plan.managerName) throw new BadRequestException(NEEDS_MANAGER);
    const user = plan.userId ? await this.users.findOneBy({ id: plan.userId }) : null;
    if (!user) throw new NotFoundException(NO_POINT_USER);
    const password = helperPassword();
    // Si otra persona lo quitó mientras tanto, no vuelve a existir (hallazgo n.º 95)
    const change = { passwordHash: await bcrypt.hash(password, 10), helperSecret: seal(password), sessionVersion: NEXT_SESSION };
    await updateAccount(this.users, user.id, change, NO_POINT_USER);
    await this.loginAttempts?.clear([loginKey(user.username)]);
    this.closeLive(user.username);
    return this.pointUser(pointId);
  }

  private async removePointUser(plan: TransportPointPlan) {
    const user = plan.userId ? await this.users.findOneBy({ id: plan.userId }) : null;
    if (user) {
      await this.users.remove(user);
      if (user.personCedula.startsWith(`${POINT_ID_PREFIX}-`)) await this.people.delete({ cedula: user.personCedula });
      this.closeLive(user.username);
    }
    plan.userId = null;
  }

  // ---- El admin: carros por coordinador ----

  async coordinatorsPage(query: { q?: unknown; filter?: unknown; offset?: unknown }) {
    // $1: las palabras buscadas (ver allWords)
    const q = wordPatterns(typeof query.q === 'string' ? query.q : '');
    const filter = ['withCars', 'noPoint', 'noCars'].includes(String(query.filter)) ? String(query.filter) : 'all';
    const offset = Math.max(0, Number(query.offset) || 0);
    const base = `
      WITH c AS (
        SELECT co."personCedula" AS cedula, p."firstName", p."lastName",
               coalesce(t.cars, 0)::int AS cars, coalesce(t."noPoint", false) AS "noPoint"
          FROM coordinators co
          JOIN persons p ON p.cedula = co."personCedula"
          LEFT JOIN (
            SELECT "coordinatorCedula", sum(cars) AS cars, bool_or("pointId" IS NULL) AS "noPoint"
              FROM transport_coordinator_cars GROUP BY 1
          ) t ON t."coordinatorCedula" = co."personCedula"
         WHERE ${allWords(normText('p."firstName"', 'p."lastName"', 'co."personCedula"'), '$1')}
      )`;
    const where = { all: 'true', withCars: 'cars > 0', noPoint: '"noPoint"', noCars: 'cars = 0' }[filter];
    const [rows, [counts]] = await Promise.all([
      this.coordinators.query(`${base} SELECT * FROM c WHERE ${where} ORDER BY "firstName", "lastName" LIMIT ${PAGE} OFFSET $2`, [q, offset]) as Promise<
        Array<{ cedula: string; firstName: string; lastName: string; cars: number; noPoint: boolean }>
      >,
      this.coordinators.query(
        `${base} SELECT count(*)::int AS all, (count(*) FILTER (WHERE cars > 0))::int AS "withCars", (count(*) FILTER (WHERE "noPoint"))::int AS "noPoint", (count(*) FILTER (WHERE cars = 0))::int AS "noCars", coalesce(sum(cars), 0)::int AS cars FROM c`,
        [q],
      ) as Promise<Array<{ all: number; withCars: number; noPoint: number; noCars: number; cars: number }>>,
    ]);
    const cedulas = rows.map((r) => r.cedula);
    const [splits, leaders] = await Promise.all([
      cedulas.length ? this.carsRepo.createQueryBuilder('t').where('t.coordinatorCedula IN (:...cedulas)', { cedulas }).orderBy('t.id', 'ASC').getMany() : [],
      cedulas.length
        ? (this.coordinators.query(`SELECT "coordinatorCedula" AS cedula, count(*)::int AS count FROM leaders WHERE "coordinatorCedula" = ANY($1) GROUP BY 1`, [cedulas]) as Promise<
            Array<{ cedula: string; count: number }>
          >)
        : [],
    ]);
    const leadersBy = new Map(leaders.map((l) => [l.cedula, l.count]));
    const pointNames = await this.points.byIds([...new Set(splits.map((s) => s.pointId).filter((id): id is number => id !== null))]);
    return {
      counts,
      offset,
      pageSize: PAGE,
      coordinators: rows.map((r) => {
        const mine = splits.filter((s) => s.coordinatorCedula === r.cedula);
        return {
          cedula: r.cedula,
          name: fullName(r) || r.cedula,
          leaders: leadersBy.get(r.cedula) ?? 0,
          cars: r.cars,
          splits: mine.map((s) => ({ pointId: s.pointId, pointName: s.pointId ? (pointNames.get(s.pointId)?.name ?? 'Punto') : null, cars: s.cars })),
        };
      }),
    };
  }

  // Pone los carros de un coordinador (en uno o más puntos). Los carros que
  // recomendó no cuentan aquí (ver docs/adr/0017).
  async setCoordinatorCars(cedulaInput: string, input: { splits?: unknown }) {
    const coordinator = await this.coordinators.findOneBy({ personCedula: String(cedulaInput ?? '').trim() });
    if (!coordinator) throw new NotFoundException('Ese coordinador no está en la campaña');
    const splits = cleanCarsSplit(input.splits);
    bad(splits);
    const clean = splits as Array<{ pointId: number | null; cars: number }>;
    const pointIds = clean.map((s) => s.pointId).filter((id): id is number => id !== null);
    if (pointIds.length) {
      const used = new Set((await this.plans.createQueryBuilder('p').where('p.pointId IN (:...ids)', { ids: pointIds }).getMany()).map((p) => p.pointId));
      if (pointIds.some((id) => !used.has(id))) throw new BadRequestException('Ese punto no es de la campaña: escógelo primero en Puntos');
    }
    const total = clean.reduce((s, x) => s + x.cars, 0);
    await this.carsRepo.manager.transaction(async (m) => {
      await m.delete(TransportCoordinatorCars, { coordinatorCedula: coordinator.personCedula });
      if (clean.length) await m.insert(TransportCoordinatorCars, clean.map((s) => ({ coordinatorCedula: coordinator.personCedula, pointId: s.pointId, cars: s.cars })));
    });
    await this.markChanged();
    return { saved: true, cars: total };
  }

  // ---- El admin: quién puede recomendar (ver docs/adr/0017) ----

  // Los coordinadores para escoger quién recomienda: por páginas, con buscador y
  // filtros (todos, los escogidos, los que tienen carros)
  async recommendersPage(query: { q?: unknown; filter?: unknown; offset?: unknown }) {
    const { base, where, q } = this.recommendersQuery(query);
    const offset = Math.max(0, Number(query.offset) || 0);
    const [settings, rows, [counts]] = await Promise.all([
      this.settings(),
      this.coordinators.query(`${base} SELECT * FROM c WHERE ${where} ORDER BY "firstName", "lastName", cedula LIMIT ${PAGE} OFFSET $2`, [q, offset]) as Promise<
        Array<{ cedula: string; firstName: string; lastName: string; groupName: string | null; cars: number; chosen: boolean; recommended: number }>
      >,
      this.coordinators.query(
        `${base} SELECT count(*)::int AS all, (count(*) FILTER (WHERE chosen))::int AS chosen, (count(*) FILTER (WHERE cars > 0))::int AS "withCars" FROM c`,
        [q],
      ) as Promise<Array<{ all: number; chosen: number; withCars: number }>>,
    ]);
    const cedulas = rows.map((r) => r.cedula);
    const splits = cedulas.length ? await this.carsRepo.createQueryBuilder('t').where('t.coordinatorCedula IN (:...cedulas)', { cedulas }).orderBy('t.id', 'ASC').getMany() : [];
    const pointNames = await this.points.byIds([...new Set(splits.map((x) => x.pointId).filter((id): id is number => id !== null))]);
    return {
      mode: settings.recommendMode,
      counts,
      offset,
      pageSize: PAGE,
      coordinators: rows.map((r) => ({
        cedula: r.cedula,
        name: fullName(r) || r.cedula,
        group: r.groupName,
        cars: r.cars,
        points: splits.filter((x) => x.coordinatorCedula === r.cedula && x.pointId).map((x) => pointNames.get(x.pointId!)?.name ?? 'Punto'),
        chosen: r.chosen,
        recommended: r.recommended,
      })),
    };
  }

  // Las cédulas de todos los de una búsqueda («Escoger los 18»), hasta el tope de las listas en bloque
  async recommenderCedulas(query: { q?: unknown; filter?: unknown }) {
    const { base, where, q } = this.recommendersQuery(query);
    const rows: Array<{ cedula: string; chosen: boolean }> = await this.coordinators.query(`${base} SELECT cedula, chosen FROM c WHERE ${where} ORDER BY cedula LIMIT ${BULK_MAX}`, [q]);
    // [cédula, si ya estaba escogido]
    return { cedulas: rows.map((r) => [r.cedula, r.chosen]) };
  }

  private recommendersQuery(query: { q?: unknown; filter?: unknown }) {
    // $1: las palabras buscadas (ver allWords)
    const q = wordPatterns(typeof query.q === 'string' ? query.q : '');
    const filter = ['chosen', 'withCars'].includes(String(query.filter)) ? String(query.filter) : 'all';
    const base = `
      WITH c AS (
        SELECT co."personCedula" AS cedula, p."firstName", p."lastName", g.name AS "groupName",
               coalesce(t.cars, 0)::int AS cars,
               (r."coordinatorCedula" IS NOT NULL) AS chosen,
               coalesce(tr.n, 0)::int AS recommended
          FROM coordinators co
          JOIN persons p ON p.cedula = co."personCedula"
          LEFT JOIN groups g ON g.code = co."groupCode"
          LEFT JOIN (SELECT "coordinatorCedula", sum(cars) AS cars FROM transport_coordinator_cars GROUP BY 1) t ON t."coordinatorCedula" = co."personCedula"
          LEFT JOIN transport_recommenders r ON r."coordinatorCedula" = co."personCedula"
          LEFT JOIN (SELECT "coordinatorCedula", count(*) AS n FROM transport_trusted_cars GROUP BY 1) tr ON tr."coordinatorCedula" = co."personCedula"
         WHERE ${allWords(normText('p."firstName"', 'p."lastName"', 'co."personCedula"'), '$1')}
      )`;
    const where = { all: 'true', chosen: 'chosen', withCars: 'cars > 0' }[filter];
    return { base, where, q };
  }

  // Escoger o quitar a varios de una vez (lo que cambió en la ventana)
  async setRecommenders(input: { add?: unknown; remove?: unknown }) {
    const add = cleanCedulas(input.add);
    const remove = cleanCedulas(input.remove);
    const known = new Set(
      (
        await findInParts(add, (part) =>
          this.coordinators.query(`SELECT "personCedula" AS cedula FROM coordinators WHERE "personCedula" = ANY($1)`, [part]) as Promise<Array<{ cedula: string }>>,
        )
      ).map((r) => r.cedula),
    );
    const toAdd = add.filter((c) => known.has(c));
    await this.recommenders.manager.transaction(async (m) => {
      for (const part of inParts(remove)) await m.query(`DELETE FROM transport_recommenders WHERE "coordinatorCedula" = ANY($1)`, [part]);
      for (const part of inParts(toAdd, ROWS_PER_INSERT)) {
        await m.query(`INSERT INTO transport_recommenders ("coordinatorCedula") SELECT unnest($1::varchar[]) ON CONFLICT DO NOTHING`, [part]);
      }
    });
    return { chosen: await this.recommenders.count() };
  }

  // ¿Puede este coordinador recomendar carros?
  private async canRecommend(cedula: string, mode: 'all' | 'some'): Promise<boolean> {
    if (mode === 'all') return true;
    return !!(await this.recommenders.findOneBy({ coordinatorCedula: cedula }));
  }

  // ---- El admin: la lista de carros recomendados ----

  async trustedPage(query: { q?: unknown; coordinator?: unknown; duplicates?: unknown; missing?: unknown; offset?: unknown }) {
    const q = typeof query.q === 'string' ? query.q.trim() : '';
    const plateQ = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const digitsQ = /^[0-9.\s]+$/.test(q) ? q.replace(/\D/g, '') : '';
    const coordinator = typeof query.coordinator === 'string' ? query.coordinator.trim() : '';
    const onlyDup = query.duplicates === 'true';
    const onlyMissing = query.missing === 'true';
    const offset = Math.max(0, Number(query.offset) || 0);
    const from = `FROM transport_trusted_cars t LEFT JOIN persons p ON p.cedula = t."coordinatorCedula"`;
    const where = `
      WHERE (cardinality($1::text[]) = 0
             OR (length($2::text) > 0 AND t.plate LIKE '%' || $2::text || '%')
             OR (length($3::text) > 0 AND t."driverCedula" LIKE $3::text || '%')
             OR ${allWords(normText('t."driverName"', 'p."firstName"', 'p."lastName"'), '$1')})
        AND ($4::text = '' OR t."coordinatorCedula" = $4::text)
        AND (NOT $5::boolean OR t.plate IN (SELECT plate FROM transport_trusted_cars GROUP BY plate HAVING count(*) > 1))
        AND (NOT $6::boolean OR t."driverCedula" IS NULL)`;
    const params = [wordPatterns(q), plateQ, digitsQ, coordinator, onlyDup, onlyMissing];
    const [rows, [count], dups, counts] = await Promise.all([
      this.trustedRepo.query(`SELECT t.*, p."firstName", p."lastName" ${from} ${where} ORDER BY t.plate, t."createdAt", t.id LIMIT ${PAGE} OFFSET $7`, [...params, offset]) as Promise<RecommendedRow[]>,
      this.trustedRepo.query(`SELECT count(*)::int AS total, count(DISTINCT t."coordinatorCedula")::int AS coordinators ${from} ${where}`, params) as Promise<
        Array<{ total: number; coordinators: number }>
      >,
      this.duplicatePlates(),
      this.recommendedCounts(),
    ]);
    return {
      cars: rows.map((r) => recommendedView(r, dups)),
      total: count.total,
      coordinators: count.coordinators,
      all: counts.all,
      missing: counts.missing,
      duplicates: dups.size,
      offset,
      pageSize: PAGE,
    };
  }

  private cleanTrusted(input: { plate?: unknown; driverName?: unknown; driverCedula?: unknown; driverPhone?: unknown }) {
    const plate = normalizePlate(input.plate);
    bad(plate);
    const driverName = cleanName(input.driverName, 'el nombre del conductor', { max: 60 });
    bad(driverName);
    const driverCedula = cleanDriverCedula(input.driverCedula);
    bad(driverCedula);
    const driverPhone = cleanPhone(input.driverPhone);
    bad(driverPhone);
    if (!driverPhone) throw new BadRequestException('Escribe el celular del conductor');
    return { plate: plate as string, driverName: (driverName as string).toUpperCase(), driverCedula: driverCedula as string, driverPhone: driverPhone as string };
  }

  // Una placa va una sola vez en la campaña: si ya está, dice quién la recomendó
  private async assertPlateFree(plate: string, me: string | null, exceptId?: number) {
    const taken = await this.trustedRepo.findOne({ where: { plate }, order: { id: 'ASC' } });
    if (!taken || taken.id === exceptId) return;
    if (me && taken.coordinatorCedula === me) throw new BadRequestException('Ya recomendaste esa placa');
    if (!taken.coordinatorCedula) throw new BadRequestException('Esa placa ya está en la lista de la campaña');
    const name = (await this.namesOf([taken.coordinatorCedula])).get(taken.coordinatorCedula)?.name;
    throw new BadRequestException(name ? `Esa placa ya la recomendó ${titleCase(name)}` : 'Esa placa ya está en la lista de la campaña');
  }

  // El admin agrega uno: queda recomendado por «La campaña». Puede hacerlo también con la lista cerrada.
  async addTrustedAsAdmin(username: string, input: Record<string, unknown>) {
    const clean = this.cleanTrusted(input);
    await this.assertPlateFree(clean.plate, null);
    await this.trustedRepo.save(this.trustedRepo.create({ ...clean, coordinatorCedula: null, createdBy: username }));
    await this.markChanged();
    return { saved: true };
  }

  async updateTrustedAsAdmin(id: number, input: Record<string, unknown>) {
    const car = await this.trustedOrFail(id);
    const clean = this.cleanTrusted(input);
    if (clean.plate !== car.plate) await this.assertPlateFree(clean.plate, null, car.id);
    Object.assign(car, clean);
    await this.trustedRepo.save(car);
    await this.markChanged();
    return { saved: true };
  }

  async removeTrustedAsAdmin(id: number) {
    const car = await this.trustedOrFail(id);
    await this.trustedRepo.delete({ id: car.id });
    await this.markChanged();
    return { removed: true };
  }

  private async trustedOrFail(id: number) {
    const car = Number.isInteger(id) && id > 0 ? await this.trustedRepo.findOneBy({ id }) : null;
    if (!car) throw new NotFoundException('Ese carro ya no está en la lista');
    return car;
  }

  // ---- La lista para la empresa (Excel) ----

  async exportExcel(now = new Date()) {
    const overview = await this.overview(now);
    const [all, dups] = await Promise.all([
      this.trustedRepo.query(
        `SELECT t.*, p."firstName", p."lastName" FROM transport_trusted_cars t LEFT JOIN persons p ON p.cedula = t."coordinatorCedula" ORDER BY t.plate, t."createdAt", t.id`,
      ) as Promise<RecommendedRow[]>,
      this.duplicatePlates(),
    ]);
    const carRows = await this.carsRepo.find({ order: { id: 'ASC' } });
    const names = await this.namesOf([...new Set(carRows.map((r) => r.coordinatorCedula))]);
    const pointInfo = await this.points.byIds([...new Set(carRows.map((r) => r.pointId).filter((id): id is number => id !== null))]);

    const pointsSheet = overview.points.map((r) => ({
      Punto: r.point?.name ?? '',
      Ciudad: r.point?.city ?? '',
      Dirección: r.point?.address ?? '',
      Localidad: r.point?.zone ?? '',
      'Hora límite': r.deadline ?? '',
      Encargado: r.managerName ?? '',
      'Celular del encargado': r.managerPhone ?? '',
      Carros: r.cars,
    }));
    const coordinatorsSheet = carRows.map((r) => ({
      Coordinador: names.get(r.coordinatorCedula)?.name ?? r.coordinatorCedula,
      Cédula: r.coordinatorCedula,
      Celular: names.get(r.coordinatorCedula)?.phone ?? '',
      Punto: r.pointId ? (pointInfo.get(r.pointId)?.name ?? '') : 'SIN PUNTO',
      Carros: r.cars,
    }));
    const recommendedSheet = all.map((r) => {
      const v = recommendedView(r, dups);
      return {
        Placa: v.plateLabel,
        Conductor: v.driverName,
        'Cédula del conductor': v.driverCedula ?? 'FALTA',
        'Celular del conductor': v.driverPhone ?? '',
        'Recomendado por': v.recommendedBy ?? 'LA CAMPAÑA',
        'Anotado el': colombiaDate(v.createdAt),
        'Está dos veces': v.duplicate ? 'SÍ' : '',
      };
    });
    const workbook = XLSX.utils.book_new();
    const sheet = (rows: object[]) => XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': 'No hay nada todavía' }]);
    XLSX.utils.book_append_sheet(workbook, sheet(pointsSheet), 'Puntos');
    XLSX.utils.book_append_sheet(workbook, sheet(coordinatorsSheet), 'Por coordinador');
    XLSX.utils.book_append_sheet(workbook, sheet(recommendedSheet), 'Carros recomendados');
    const buffer: Buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx', compression: true });
    const s = await this.rawSettings();
    s.exportedAt = now;
    s.changedSinceExport = false;
    await this.settingsRepo.save(s);
    return { buffer, fileName: 'transporte-para-la-empresa.xlsx' };
  }

  // ---- El coordinador: sus carros y los que recomendó ----

  async mine(cedula: string, now = new Date()) {
    const [settings, splits, cars] = await Promise.all([
      this.settings(now),
      this.carsRepo.find({ where: { coordinatorCedula: cedula }, order: { id: 'ASC' } }),
      this.trustedRepo.find({ where: { coordinatorCedula: cedula }, order: { createdAt: 'ASC', id: 'ASC' } }),
    ]);
    const plans = splits.length ? await this.plans.createQueryBuilder('p').where('p.pointId IN (:...ids)', { ids: splits.map((s) => s.pointId ?? 0) }).getMany() : [];
    const info = await this.points.byIds(splits.map((s) => s.pointId).filter((id): id is number => id !== null));
    const dupRows: Array<{ plate: string }> = cars.length
      ? await this.trustedRepo.query(`SELECT DISTINCT plate FROM transport_trusted_cars WHERE plate = ANY($1) AND "coordinatorCedula" IS DISTINCT FROM $2`, [cars.map((c) => c.plate), cedula])
      : [];
    const dups = new Set(dupRows.map((r) => r.plate));
    const total = splits.reduce((s, x) => s + x.cars, 0);
    return {
      settings: { electionDay: settings.electionDay, trustedClosesAt: settings.trustedClosesAt, trustedOpen: settings.trustedOpen },
      cars: total,
      canRecommend: await this.canRecommend(cedula, settings.recommendMode),
      recommended: cars.length,
      points: splits.map((s) => {
        const point: PointView | undefined = s.pointId ? info.get(s.pointId) : undefined;
        return { pointId: s.pointId, name: point?.name ?? null, address: point?.address ?? null, zone: point?.zone ?? null, deadline: plans.find((p) => p.pointId === s.pointId)?.deadline ?? null, cars: s.cars };
      }),
      list: cars.map((c) => ({
        id: c.id,
        plate: c.plate,
        plateLabel: plateLabel(c.plate),
        driverName: c.driverName,
        driverCedula: c.driverCedula,
        driverPhone: c.driverPhone,
        duplicate: dups.has(c.plate),
        createdAt: c.createdAt,
      })),
    };
  }

  // Recomendar, corregir o quitar: con la lista abierta y si el admin lo habilitó
  private async assertCanRecommend(cedula: string, now: Date) {
    const settings = await this.settings(now);
    if (!settings.trustedOpen) throw new ForbiddenException('La lista ya se cerró. Si hace falta un cambio, habla con el admin.');
    if (!(await this.canRecommend(cedula, settings.recommendMode))) throw new ForbiddenException('El admin no te ha habilitado para recomendar carros.');
  }

  async addTrusted(cedula: string, username: string, input: Record<string, unknown>, now = new Date()) {
    await this.assertCanRecommend(cedula, now);
    const clean = this.cleanTrusted(input);
    await this.assertPlateFree(clean.plate, cedula);
    await this.trustedRepo.save(this.trustedRepo.create({ ...clean, coordinatorCedula: cedula, createdBy: username }));
    await this.markChanged();
    return this.mine(cedula, now);
  }

  async updateTrusted(cedula: string, id: number, input: Record<string, unknown>, now = new Date()) {
    await this.assertCanRecommend(cedula, now);
    const car = await this.trustedOrFail(id);
    if (car.coordinatorCedula !== cedula) throw new NotFoundException('Ese carro ya no está en tu lista');
    const clean = this.cleanTrusted(input);
    if (clean.plate !== car.plate) await this.assertPlateFree(clean.plate, cedula, car.id);
    Object.assign(car, clean);
    await this.trustedRepo.save(car);
    await this.markChanged();
    return this.mine(cedula, now);
  }

  async removeTrusted(cedula: string, id: number, now = new Date()) {
    await this.assertCanRecommend(cedula, now);
    const car = await this.trustedOrFail(id);
    if (car.coordinatorCedula !== cedula) throw new NotFoundException('Ese carro ya no está en tu lista');
    await this.trustedRepo.delete({ id: car.id });
    await this.markChanged();
    return this.mine(cedula, now);
  }
}

// Un carro recomendado como lo ven el admin y el Excel
function recommendedView(r: RecommendedRow, dups: Set<string>) {
  return {
    id: r.id,
    plate: r.plate,
    plateLabel: plateLabel(r.plate),
    driverName: r.driverName,
    driverCedula: r.driverCedula ?? null,
    driverPhone: r.driverPhone,
    coordinatorCedula: r.coordinatorCedula ?? null,
    // null: lo agregó el admin («La campaña»)
    recommendedBy: r.coordinatorCedula ? fullName(r) || r.coordinatorCedula : null,
    createdAt: r.createdAt,
    duplicate: dups.has(r.plate),
  };
}

// «2027-10-12T…» → «12/10/2027», el día de Colombia
const colombiaDate = (at: Date | string) => {
  const d = new Date(new Date(at).getTime() - 5 * 3600 * 1000);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
};

export function settingsView(
  s: Pick<TransportSettings, 'electionDay' | 'trustedClosesAt' | 'exportedAt' | 'changedSinceExport'> & { recommendMode?: 'all' | 'some' | null },
  now = new Date(),
): SettingsView {
  return {
    electionDay: s.electionDay,
    trustedClosesAt: s.trustedClosesAt,
    exportedAt: s.exportedAt,
    changedSinceExport: !!s.changedSinceExport,
    practice: isPractice(s.electionDay, now),
    dayOver: !!s.electionDay && now.getTime() >= dayEnd(s.electionDay).getTime(),
    trustedOpen: !s.trustedClosesAt || now.getTime() < new Date(s.trustedClosesAt).getTime(),
    recommendMode: s.recommendMode === 'all' ? 'all' : 'some',
  };
}

// Un id que nunca choca con una cédula real (que es solo dígitos), como el del staff
const syntheticId = () => `${POINT_ID_PREFIX}-${Math.floor(10_000_000 + Math.random() * 90_000_000)}`;
