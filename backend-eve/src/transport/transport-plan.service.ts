import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import * as XLSX from 'xlsx';
import { TransportCoordinatorCars, TransportDelivery, TransportPointPlan, TransportSettings, TransportTrustedCar } from './transport.entities.js';
import { TransportPointsService, PointView } from './transport-points.service.js';
import {
  allocateTrusted,
  cleanCarsSplit,
  cleanDateTime,
  cleanDeadline,
  cleanElectionDay,
  cleanName,
  cleanPhone,
  companyCars,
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

// La planeación de Transporte (ver docs/adr/0002): el admin escoge los puntos
// de la campaña, pone a cada coordinador en su punto con su número fijo de
// carros y le pasa a la empresa el inventario de carros de confianza, que
// anotan los coordinadores en su panel.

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
}

@Injectable()
export class TransportPlanService {
  constructor(
    @InjectRepository(TransportSettings) private readonly settingsRepo: Repository<TransportSettings>,
    @InjectRepository(TransportPointPlan) private readonly plans: Repository<TransportPointPlan>,
    @InjectRepository(TransportCoordinatorCars) private readonly carsRepo: Repository<TransportCoordinatorCars>,
    @InjectRepository(TransportTrustedCar) private readonly trustedRepo: Repository<TransportTrustedCar>,
    @InjectRepository(TransportDelivery) private readonly deliveries: Repository<TransportDelivery>,
    @InjectRepository(Coordinator) private readonly coordinators: Repository<Coordinator>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Person) private readonly people: Repository<Person>,
    private readonly points: TransportPointsService,
    private readonly tenancy: TenancyService,
    @Optional() private readonly loginAttempts?: LoginAttempts,
  ) {}

  // ---- Lo general ----

  async rawSettings(): Promise<TransportSettings> {
    return (await this.settingsRepo.findOneBy({ id: 1 })) ?? this.settingsRepo.create({ id: 1, electionDay: null, trustedClosesAt: null, exportedAt: null, changedSinceExport: false });
  }

  async settings(now = new Date()): Promise<SettingsView> {
    const s = await this.rawSettings();
    return settingsView(s, now);
  }

  async saveSettings(input: { electionDay?: unknown; trustedClosesAt?: unknown }) {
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

  private async trustedCounts(cedulas?: string[]): Promise<Map<string, number>> {
    const rows: Array<{ cedula: string; count: number }> = await this.trustedRepo.query(
      cedulas
        ? `SELECT "coordinatorCedula" AS cedula, count(*)::int AS count FROM transport_trusted_cars WHERE "coordinatorCedula" = ANY($1) GROUP BY 1`
        : `SELECT "coordinatorCedula" AS cedula, count(*)::int AS count FROM transport_trusted_cars GROUP BY 1`,
      cedulas ? [cedulas] : [],
    );
    return new Map(rows.map((r) => [r.cedula, r.count]));
  }

  private async duplicatePlates(): Promise<Set<string>> {
    const rows: Array<{ plate: string }> = await this.trustedRepo.query(
      `SELECT plate FROM transport_trusted_cars GROUP BY plate HAVING count(DISTINCT "coordinatorCedula") > 1`,
    );
    return new Set(rows.map((r) => r.plate));
  }

  // ---- El admin: los puntos de la campaña ----

  async overview(now = new Date()) {
    const [settings, plans, carRows, trusted, dups, coordinatorsTotal] = await Promise.all([
      this.settings(now),
      this.plans.find(),
      this.carsRepo.find({ order: { id: 'ASC' } }),
      this.trustedCounts(),
      this.duplicatePlates(),
      this.coordinators.count(),
    ]);
    const pointInfo = await this.points.byIds(plans.map((p) => p.pointId));
    const names = await this.namesOf([...new Set(carRows.map((r) => r.coordinatorCedula))]);

    // Los carros de confianza de cada coordinador, repartidos entre sus puntos
    const byCoordinator = new Map<string, TransportCoordinatorCars[]>();
    for (const r of carRows) byCoordinator.set(r.coordinatorCedula, [...(byCoordinator.get(r.coordinatorCedula) ?? []), r]);
    const allocated = new Map<number, number>();
    for (const [cedula, rows] of byCoordinator) {
      for (const a of allocateTrusted(rows, trusted.get(cedula) ?? 0)) allocated.set(a.id, a.trusted);
    }
    const coordinatorRow = (r: TransportCoordinatorCars) => ({
      cedula: r.coordinatorCedula,
      name: names.get(r.coordinatorCedula)?.name ?? r.coordinatorCedula,
      cars: r.cars,
      trusted: allocated.get(r.id) ?? 0,
    });

    const rows = plans
      .map((plan) => {
        const coords = carRows.filter((r) => r.pointId === plan.pointId).map(coordinatorRow).sort((a, b) => b.cars - a.cars || a.name.localeCompare(b.name));
        const cars = coords.reduce((s, c) => s + c.cars, 0);
        const trustedHere = coords.reduce((s, c) => s + c.trusted, 0);
        return {
          point: pointInfo.get(plan.pointId) ?? null,
          pointId: plan.pointId,
          deadline: plan.deadline,
          managerName: plan.managerName,
          managerPhone: plan.managerPhone,
          hasUser: !!plan.userId,
          coordinators: coords,
          cars,
          trusted: trustedHere,
          company: companyCars(cars, trustedHere),
        };
      })
      .sort((a, b) => (a.point?.name ?? '').localeCompare(b.point?.name ?? ''));
    const noPoint = carRows.filter((r) => r.pointId === null).map(coordinatorRow);

    const totalCars = carRows.reduce((s, r) => s + r.cars, 0);
    const totalTrusted = [...trusted.values()].reduce((s, n) => s + n, 0);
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
    if (dups.size > 0) alerts.push({ kind: 'duplicates', level: 'orange', text: dups.size === 1 ? 'Una placa de confianza la anotaron dos coordinadores.' : `${dups.size} placas de confianza las anotaron dos coordinadores.` });

    return {
      settings,
      totals: {
        cars: totalCars,
        points: rows.length,
        coordinatorsWithCars: byCoordinator.size,
        coordinators: coordinatorsTotal,
        trusted: totalTrusted,
        company: carRows.length ? [...byCoordinator.entries()].reduce((s, [cedula, rs]) => s + companyCars(rs.reduce((a, r) => a + r.cars, 0), trusted.get(cedula) ?? 0), 0) : 0,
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
    const user = plan.userId ? await this.users.findOneBy({ id: plan.userId }) : null;
    if (!user) throw new NotFoundException('Ese punto no tiene usuario');
    const password = helperPassword();
    user.passwordHash = await bcrypt.hash(password, 10);
    user.helperSecret = seal(password);
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    await this.users.save(user);
    await this.loginAttempts?.clear([loginKey(user.username)]);
    return this.pointUser(pointId);
  }

  private async removePointUser(plan: TransportPointPlan) {
    const user = plan.userId ? await this.users.findOneBy({ id: plan.userId }) : null;
    if (user) {
      await this.users.remove(user);
      if (user.personCedula.startsWith(`${POINT_ID_PREFIX}-`)) await this.people.delete({ cedula: user.personCedula });
    }
    plan.userId = null;
  }

  // ---- El admin: carros por coordinador ----

  async coordinatorsPage(query: { q?: unknown; filter?: unknown; offset?: unknown }) {
    const q = typeof query.q === 'string' ? query.q.trim() : '';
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
         WHERE ($1::text = '' OR public.eve_norm(p."firstName" || ' ' || p."lastName") LIKE '%' || public.eve_norm($1::text) || '%' OR co."personCedula" LIKE $1::text || '%')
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
    const [splits, trusted, leaders] = await Promise.all([
      cedulas.length ? this.carsRepo.createQueryBuilder('t').where('t.coordinatorCedula IN (:...cedulas)', { cedulas }).orderBy('t.id', 'ASC').getMany() : [],
      this.trustedCounts(cedulas),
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
        const t = trusted.get(r.cedula) ?? 0;
        return {
          cedula: r.cedula,
          name: fullName(r) || r.cedula,
          leaders: leadersBy.get(r.cedula) ?? 0,
          cars: r.cars,
          splits: mine.map((s) => ({ pointId: s.pointId, pointName: s.pointId ? (pointNames.get(s.pointId)?.name ?? 'Punto') : null, cars: s.cars })),
          trusted: t,
          company: companyCars(r.cars, t),
        };
      }),
    };
  }

  // Pone los carros de un coordinador (en uno o más puntos). Si quedan menos
  // que los de confianza que ya anotó, primero pregunta (confirm).
  async setCoordinatorCars(cedulaInput: string, input: { splits?: unknown; confirm?: unknown }) {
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
    const trusted = (await this.trustedCounts([coordinator.personCedula])).get(coordinator.personCedula) ?? 0;
    if (total < trusted && input.confirm !== true) return { needsConfirm: true, cars: total, trusted };
    await this.carsRepo.manager.transaction(async (m) => {
      await m.delete(TransportCoordinatorCars, { coordinatorCedula: coordinator.personCedula });
      if (clean.length) await m.insert(TransportCoordinatorCars, clean.map((s) => ({ coordinatorCedula: coordinator.personCedula, pointId: s.pointId, cars: s.cars })));
    });
    await this.markChanged();
    return { saved: true, cars: total, trusted, company: companyCars(total, trusted) };
  }

  // ---- El admin: el inventario de confianza ----

  async trustedPage(query: { q?: unknown; coordinator?: unknown; point?: unknown; duplicates?: unknown; offset?: unknown }) {
    const q = typeof query.q === 'string' ? query.q.trim() : '';
    const plateQ = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const coordinator = typeof query.coordinator === 'string' ? query.coordinator.trim() : '';
    const point = Number(query.point) || 0;
    const onlyDup = query.duplicates === 'true';
    const offset = Math.max(0, Number(query.offset) || 0);
    const where = `
      WHERE ($1::text = '' OR (length($2::text) > 0 AND t.plate LIKE '%' || $2::text || '%') OR public.eve_norm(t."driverName") LIKE '%' || public.eve_norm($1::text) || '%')
        AND ($3::text = '' OR t."coordinatorCedula" = $3::text)
        AND ($4::int = 0 OR t."coordinatorCedula" IN (SELECT "coordinatorCedula" FROM transport_coordinator_cars WHERE "pointId" = $4::int))
        AND (NOT $5::boolean OR t.plate IN (SELECT plate FROM transport_trusted_cars GROUP BY plate HAVING count(DISTINCT "coordinatorCedula") > 1))`;
    const params = [q, plateQ, coordinator, point, onlyDup];
    const [rows, [count]] = await Promise.all([
      this.trustedRepo.query(`SELECT t.* FROM transport_trusted_cars t ${where} ORDER BY t.plate, t."createdAt" LIMIT ${PAGE} OFFSET $6`, [...params, offset]) as Promise<TransportTrustedCar[]>,
      this.trustedRepo.query(`SELECT count(*)::int AS total, count(DISTINCT t."coordinatorCedula")::int AS coordinators FROM transport_trusted_cars t ${where}`, params) as Promise<
        Array<{ total: number; coordinators: number }>
      >,
    ]);
    const [dups, all] = await Promise.all([this.duplicatePlates(), this.trustedRepo.count()]);
    return { cars: await this.trustedViews(rows, dups), total: count.total, coordinators: count.coordinators, all, duplicates: dups.size, offset, pageSize: PAGE };
  }

  private async trustedViews(rows: TransportTrustedCar[], dups: Set<string>) {
    const cedulas = [...new Set(rows.map((r) => r.coordinatorCedula))];
    const [names, splits] = await Promise.all([
      this.namesOf(cedulas),
      cedulas.length ? this.carsRepo.createQueryBuilder('t').where('t.coordinatorCedula IN (:...cedulas)', { cedulas }).orderBy('t.id', 'ASC').getMany() : [],
    ]);
    const pointNames = await this.points.byIds([...new Set(splits.map((s) => s.pointId).filter((id): id is number => id !== null))]);
    return rows.map((r) => ({
      id: r.id,
      plate: r.plate,
      plateLabel: plateLabel(r.plate),
      driverName: r.driverName,
      driverPhone: r.driverPhone,
      coordinatorCedula: r.coordinatorCedula,
      coordinatorName: names.get(r.coordinatorCedula)?.name ?? r.coordinatorCedula,
      points: splits.filter((s) => s.coordinatorCedula === r.coordinatorCedula && s.pointId).map((s) => pointNames.get(s.pointId!)?.name ?? 'Punto'),
      createdAt: r.createdAt,
      duplicate: dups.has(r.plate),
    }));
  }

  private cleanTrusted(input: { plate?: unknown; driverName?: unknown; driverPhone?: unknown }) {
    const plate = normalizePlate(input.plate);
    bad(plate);
    const driverName = cleanName(input.driverName, 'el nombre del conductor', { max: 60 });
    bad(driverName);
    const driverPhone = cleanPhone(input.driverPhone);
    bad(driverPhone);
    if (!driverPhone) throw new BadRequestException('Escribe el celular del conductor');
    return { plate: plate as string, driverName: (driverName as string).toUpperCase(), driverPhone: driverPhone as string };
  }

  async updateTrustedAsAdmin(id: number, input: Record<string, unknown>) {
    const car = await this.trustedOrFail(id);
    const clean = this.cleanTrusted(input);
    if (clean.plate !== car.plate && (await this.trustedRepo.findOneBy({ plate: clean.plate, coordinatorCedula: car.coordinatorCedula }))) {
      throw new BadRequestException('Ese coordinador ya anotó esa placa');
    }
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
    const all = await this.trustedRepo.find({ order: { plate: 'ASC', createdAt: 'ASC' } });
    const views = await this.trustedViews(all, await this.duplicatePlates());
    const carRows = await this.carsRepo.find({ order: { id: 'ASC' } });
    const trusted = await this.trustedCounts();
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
      'De confianza': r.trusted,
      'La empresa pone': r.company,
    }));
    const byCoordinator = new Map<string, TransportCoordinatorCars[]>();
    for (const r of carRows) byCoordinator.set(r.coordinatorCedula, [...(byCoordinator.get(r.coordinatorCedula) ?? []), r]);
    const coordinatorsSheet = [...byCoordinator.entries()].flatMap(([cedula, rows]) =>
      allocateTrusted(rows, trusted.get(cedula) ?? 0).map((r) => ({
        Coordinador: names.get(cedula)?.name ?? cedula,
        Cédula: cedula,
        Celular: names.get(cedula)?.phone ?? '',
        Punto: r.pointId ? (pointInfo.get(r.pointId)?.name ?? '') : 'SIN PUNTO',
        Carros: r.cars,
        'De confianza': r.trusted,
        'La empresa pone': companyCars(r.cars, r.trusted),
      })),
    );
    const trustedSheet = views.map((v) => ({
      Placa: v.plateLabel,
      Conductor: v.driverName,
      'Celular del conductor': v.driverPhone ?? '',
      Coordinador: v.coordinatorName,
      Punto: v.points.join(' y '),
      'Anotada dos veces': v.duplicate ? 'SÍ' : '',
    }));
    const workbook = XLSX.utils.book_new();
    const sheet = (rows: object[]) => XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': 'No hay nada todavía' }]);
    XLSX.utils.book_append_sheet(workbook, sheet(pointsSheet), 'Puntos');
    XLSX.utils.book_append_sheet(workbook, sheet(coordinatorsSheet), 'Por coordinador');
    XLSX.utils.book_append_sheet(workbook, sheet(trustedSheet), 'Carros de confianza');
    const buffer: Buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    const s = await this.rawSettings();
    s.exportedAt = now;
    s.changedSinceExport = false;
    await this.settingsRepo.save(s);
    return { buffer, fileName: 'transporte-para-la-empresa.xlsx' };
  }

  // ---- El coordinador: sus carros y su inventario ----

  async mine(cedula: string, now = new Date()) {
    const [settings, splits, cars] = await Promise.all([
      this.settings(now),
      this.carsRepo.find({ where: { coordinatorCedula: cedula }, order: { id: 'ASC' } }),
      this.trustedRepo.find({ where: { coordinatorCedula: cedula }, order: { createdAt: 'ASC' } }),
    ]);
    const plans = splits.length ? await this.plans.createQueryBuilder('p').where('p.pointId IN (:...ids)', { ids: splits.map((s) => s.pointId ?? 0) }).getMany() : [];
    const info = await this.points.byIds(splits.map((s) => s.pointId).filter((id): id is number => id !== null));
    const dupRows: Array<{ plate: string }> = cars.length
      ? await this.trustedRepo.query(`SELECT DISTINCT plate FROM transport_trusted_cars WHERE plate = ANY($1) AND "coordinatorCedula" <> $2`, [cars.map((c) => c.plate), cedula])
      : [];
    const dups = new Set(dupRows.map((r) => r.plate));
    const total = splits.reduce((s, x) => s + x.cars, 0);
    return {
      settings: { electionDay: settings.electionDay, trustedClosesAt: settings.trustedClosesAt, trustedOpen: settings.trustedOpen },
      cars: total,
      trusted: cars.length,
      company: companyCars(total, cars.length),
      remaining: Math.max(0, total - cars.length),
      points: splits.map((s) => {
        const point: PointView | undefined = s.pointId ? info.get(s.pointId) : undefined;
        return { pointId: s.pointId, name: point?.name ?? null, address: point?.address ?? null, zone: point?.zone ?? null, deadline: plans.find((p) => p.pointId === s.pointId)?.deadline ?? null, cars: s.cars };
      }),
      list: cars.map((c) => ({ id: c.id, plate: c.plate, plateLabel: plateLabel(c.plate), driverName: c.driverName, driverPhone: c.driverPhone, duplicate: dups.has(c.plate), createdAt: c.createdAt })),
    };
  }

  private async assertOpen(cedula: string, now: Date) {
    const settings = await this.settings(now);
    if (!settings.trustedOpen) throw new ForbiddenException('La lista ya se cerró. Si hace falta un cambio, habla con el admin.');
    const total = (await this.carsRepo.find({ where: { coordinatorCedula: cedula } })).reduce((s, x) => s + x.cars, 0);
    if (total === 0) throw new ForbiddenException('Todavía no tienes carros. El admin te avisará.');
    return total;
  }

  async addTrusted(cedula: string, username: string, input: Record<string, unknown>, now = new Date()) {
    const total = await this.assertOpen(cedula, now);
    const clean = this.cleanTrusted(input);
    const count = await this.trustedRepo.count({ where: { coordinatorCedula: cedula } });
    if (count >= total) throw new BadRequestException(`Ya anotaste tus ${total} carros. Si consigues otro, habla con el admin.`);
    if (await this.trustedRepo.findOneBy({ plate: clean.plate, coordinatorCedula: cedula })) throw new BadRequestException('Ya anotaste esa placa');
    await this.trustedRepo.save(this.trustedRepo.create({ ...clean, coordinatorCedula: cedula, createdBy: username }));
    await this.markChanged();
    return this.mine(cedula, now);
  }

  async updateTrusted(cedula: string, id: number, input: Record<string, unknown>, now = new Date()) {
    await this.assertOpen(cedula, now);
    const car = await this.trustedOrFail(id);
    if (car.coordinatorCedula !== cedula) throw new NotFoundException('Ese carro ya no está en tu lista');
    const clean = this.cleanTrusted(input);
    if (clean.plate !== car.plate && (await this.trustedRepo.findOneBy({ plate: clean.plate, coordinatorCedula: cedula }))) throw new BadRequestException('Ya anotaste esa placa');
    Object.assign(car, clean);
    await this.trustedRepo.save(car);
    await this.markChanged();
    return this.mine(cedula, now);
  }

  async removeTrusted(cedula: string, id: number, now = new Date()) {
    await this.assertOpen(cedula, now);
    const car = await this.trustedOrFail(id);
    if (car.coordinatorCedula !== cedula) throw new NotFoundException('Ese carro ya no está en tu lista');
    await this.trustedRepo.delete({ id: car.id });
    await this.markChanged();
    return this.mine(cedula, now);
  }
}

export function settingsView(s: Pick<TransportSettings, 'electionDay' | 'trustedClosesAt' | 'exportedAt' | 'changedSinceExport'>, now = new Date()): SettingsView {
  return {
    electionDay: s.electionDay,
    trustedClosesAt: s.trustedClosesAt,
    exportedAt: s.exportedAt,
    changedSinceExport: !!s.changedSinceExport,
    practice: isPractice(s.electionDay, now),
    dayOver: !!s.electionDay && now.getTime() >= dayEnd(s.electionDay).getTime(),
    trustedOpen: !s.trustedClosesAt || now.getTime() < new Date(s.trustedClosesAt).getTime(),
  };
}

// Un id que nunca choca con una cédula real (que es solo dígitos), como el del staff
const syntheticId = () => `${POINT_ID_PREFIX}-${Math.floor(10_000_000 + Math.random() * 90_000_000)}`;
