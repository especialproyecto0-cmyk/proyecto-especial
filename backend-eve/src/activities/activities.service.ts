import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Activity, ActivityDelivery } from './activity.entities.js';
import {
  type ActivityInput,
  type CoordinatorsQuery,
  type DeliverersQuery,
  EXPORT_COLUMNS,
  type ExportRow,
  type FieldView,
  type LeaderState,
  type LeadersQuery,
  MINE_PAGE_MAX,
  ROLE_TEXT,
  cleanActivityInput,
  cleanCedula,
  cleanClientId,
  cleanDeliveredAt,
  cleanFieldView,
  cleanNote,
  cleanReason,
  fieldViewOf,
  isErr,
  pct,
  toExportRow,
  whoOf,
} from './activities.rules.js';
import {
  activityPhotoKey,
  deletePhoto,
  existingPhotoKeys,
  isActivityPhotoKey,
  photoThumbUrl,
  photoUploadTicket,
  photoViewUrl,
} from '../storage/photo-storage.js';
import { normText, numberedParams, personSearchCondition, wordsCondition } from '../people/person-search.js';
import { readInParts } from '../shared/in-parts.js';
import type { XlsxSheet } from '../shared/xlsx-stream.js';

// «Actividades» con los líderes (punto 64, ADR 0016): el Admin las crea y las abre o cierra; los
// coordinadores y los pedagogos de líderes entregan desde el celular, con foto, solo a sus líderes.

// Quien entrega desde el celular (req.user de un coordinador o un pedagogo de líderes)
export interface FieldUser {
  role: 'coordinator' | 'pedagogo';
  cedula: string;
  userId: number;
}
export function fieldUserOf(user: { role?: string; personCedula?: string | null; userId?: number } | undefined): FieldUser {
  if ((user?.role !== 'coordinator' && user?.role !== 'pedagogo') || !user.personCedula) throw new ForbiddenException('Esto es para coordinadores y pedagogos de líderes');
  return { role: user.role, cedula: user.personCedula, userId: Number(user.userId) };
}

const NAME = (a: string) => `NULLIF(TRIM(COALESCE(${a}."firstName", '') || ' ' || COALESCE(${a}."lastName", '')), '')`;
const bad = (v: unknown) => {
  if (isErr(v)) throw new BadRequestException(v.error);
};
const shortDay = (at: Date | string) =>
  new Date(at).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' });

// Borra la foto de Amazon (y su miniatura); si falla, queda en Amazon y no afecta nada más
async function discard(key: string | null | undefined) {
  if (!key) return;
  await deletePhoto(key).catch(() => undefined);
}

@Injectable()
export class ActivitiesService {
  private readonly logger = new Logger('Actividades');

  constructor(
    @InjectRepository(Activity) private readonly activities: Repository<Activity>,
    @InjectRepository(ActivityDelivery) private readonly deliveries: Repository<ActivityDelivery>,
  ) {}

  private q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.activities.query(sql, params);
  }

  private async find(id: number): Promise<Activity> {
    const activity = Number.isInteger(id) && id > 0 ? await this.activities.findOneBy({ id }) : null;
    if (!activity) throw new NotFoundException('Esa actividad ya no existe');
    return activity;
  }

  // Los líderes a los que va la actividad (alias l = leaders)
  private scope(a: Pick<Activity, 'coordinatorCedulas'>, params: unknown[], alias = 'l'): string {
    if (!a.coordinatorCedulas) return 'TRUE';
    params.push(a.coordinatorCedulas);
    return `${alias}."coordinatorCedula" = ANY($${params.length}::text[])`;
  }

  // Los líderes de quien entrega: el coordinador, los suyos; el pedagogo, los de sus
  // coordinadores asignados y los que le asignaron sueltos (como en Pedagogía de Líderes)
  private mine(me: FieldUser, params: unknown[], alias = 'l'): string {
    params.push(me.cedula);
    const p = `$${params.length}`;
    if (me.role === 'coordinator') return `${alias}."coordinatorCedula" = ${p}`;
    return `(${alias}."coordinatorCedula" IN (SELECT "coordinatorCedula" FROM pedagogy_assignments WHERE "pedagogoCedula" = ${p})
      OR ${alias}."personCedula" IN (SELECT "leaderCedula" FROM pedagogy_leader_assignments WHERE "pedagogoCedula" = ${p}))`;
  }

  // ---- El Admin ----

  async list() {
    const rows = await this.q(
      `SELECT a.id, a.name, a.description, a.deadline, a."forCoordinators", a."forPedagogos", a."coordinatorCedulas", a.open,
              a."closedAt", a."createdAt",
              (SELECT count(*)::int FROM leaders l WHERE a."coordinatorCedulas" IS NULL OR l."coordinatorCedula" = ANY(a."coordinatorCedulas")) AS total,
              (SELECT count(*)::int FROM activity_deliveries d JOIN leaders l ON l."personCedula" = d."leaderCedula"
                WHERE d."activityId" = a.id AND (a."coordinatorCedulas" IS NULL OR l."coordinatorCedula" = ANY(a."coordinatorCedulas"))) AS delivered,
              (SELECT count(*)::int FROM activity_deliveries d WHERE d."activityId" = a.id) AS deliveries
         FROM activities a
        ORDER BY a.open DESC, a."createdAt" DESC, a.id DESC
        LIMIT 500`,
    );
    return rows.map((r) => this.activityView(r));
  }

  private activityView(r: any) {
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      deadline: r.deadline,
      who: whoOf(r),
      scope: r.coordinatorCedulas ? 'some' : 'all',
      coordinators: r.coordinatorCedulas ?? [],
      open: r.open,
      closedAt: r.closedAt,
      createdAt: r.createdAt,
      total: Number(r.total ?? 0),
      delivered: Number(r.delivered ?? 0),
      deliveries: Number(r.deliveries ?? 0),
      pct: pct(Number(r.delivered ?? 0), Number(r.total ?? 0)),
    };
  }

  async get(id: number) {
    const a = await this.find(id);
    const summary = await this.summary(a);
    const counts = { total: summary.total, delivered: summary.delivered, deliveries: summary.deliveries };
    return { ...this.activityView(Object.assign({}, a, counts)), summary };
  }

  private async summary(a: Activity) {
    const params: unknown[] = [a.id];
    const scope = this.scope(a, params);
    const [r] = await this.q(
      `WITH s AS (SELECT l."personCedula", l."coordinatorCedula" FROM leaders l WHERE ${scope}),
            d AS (SELECT id, "leaderCedula", "deliveredByRole", "deliveredByCedula" FROM activity_deliveries WHERE "activityId" = $1)
       SELECT (SELECT count(*) FROM s)::int AS total,
              (SELECT count(*) FROM d)::int AS deliveries,
              (SELECT count(*) FROM d JOIN s ON s."personCedula" = d."leaderCedula")::int AS delivered,
              (SELECT count(*) FROM d JOIN s ON s."personCedula" = d."leaderCedula" WHERE d."deliveredByRole" = 'coordinator')::int AS "byCoordinators",
              (SELECT count(*) FROM d JOIN s ON s."personCedula" = d."leaderCedula" WHERE d."deliveredByRole" = 'pedagogo')::int AS "byPedagogos",
              (SELECT count(DISTINCT "deliveredByCedula") FROM d WHERE "deliveredByRole" = 'coordinator')::int AS coordinators,
              (SELECT count(DISTINCT "deliveredByCedula") FROM d WHERE "deliveredByRole" = 'pedagogo')::int AS pedagogos,
              (SELECT count(DISTINCT s."coordinatorCedula") FROM s WHERE NOT EXISTS (SELECT 1 FROM d WHERE d."leaderCedula" = s."personCedula"))::int AS "coordinatorsMissing",
              (SELECT count(*) FROM d WHERE NOT EXISTS (SELECT 1 FROM s WHERE s."personCedula" = d."leaderCedula"))::int AS former`,
      params,
    );
    const total = Number(r?.total ?? 0);
    const delivered = Number(r?.delivered ?? 0);
    return {
      total,
      delivered,
      missing: Math.max(0, total - delivered),
      deliveries: Number(r?.deliveries ?? 0),
      byCoordinators: Number(r?.byCoordinators ?? 0),
      byPedagogos: Number(r?.byPedagogos ?? 0),
      coordinators: Number(r?.coordinators ?? 0),
      pedagogos: Number(r?.pedagogos ?? 0),
      coordinatorsMissing: Number(r?.coordinatorsMissing ?? 0),
      former: Number(r?.former ?? 0),
      pct: pct(delivered, total),
    };
  }

  async create(input: unknown, by: string | null) {
    const clean = cleanActivityInput(input);
    bad(clean);
    const a = await this.activities.save(this.activities.create({ ...(clean as ActivityInput), open: true, closedAt: null, createdBy: by }));
    return this.get(a.id);
  }

  async update(id: number, input: unknown) {
    const a = await this.find(id);
    const clean = cleanActivityInput(input, true);
    bad(clean);
    await this.activities.update({ id: a.id }, clean as Partial<ActivityInput>);
    return this.get(a.id);
  }

  async setOpen(id: number, open: boolean) {
    const a = await this.find(id);
    if (a.open !== open) await this.activities.update({ id: a.id }, { open, closedAt: open ? null : new Date() });
    return this.get(a.id);
  }

  // Solo una sin entregas (creada por error): las que tienen entregas se cierran, no se borran
  async remove(id: number) {
    const a = await this.find(id);
    const n = await this.deliveries.count({ where: { activityId: a.id } });
    if (n > 0) throw new BadRequestException('Esta actividad ya tiene entregas: ciérrala en vez de borrarla, así queda lo entregado.');
    await this.activities.delete({ id: a.id });
    return { removed: true, name: a.name };
  }

  // Cómo va cada coordinador (los que más les falta primero)
  async coordinators(id: number, q: CoordinatorsQuery) {
    const a = await this.find(id);
    const params: unknown[] = [a.id];
    const scope = this.scope(a, params);
    const search = personSearchCondition('p', q.search, numberedParams(params));
    const where = search ? `WHERE ${search}` : '';
    const byName = `lower(${NAME('p')}) NULLS LAST, g.cedula`;
    const order =
      q.order === 'name'
        ? byName
        : q.order === 'progress'
          ? `(g.delivered::float / NULLIF(g.total, 0)) DESC NULLS LAST, ${byName}`
          : `(g.total - g.delivered) DESC, ${byName}`;
    params.push(q.limit, q.offset);
    const rows = await this.q(
      `WITH s AS (SELECT l."personCedula", l."coordinatorCedula" FROM leaders l WHERE ${scope}),
            g AS (SELECT s."coordinatorCedula" AS cedula, count(*)::int AS total, count(d.id)::int AS delivered
                    FROM s LEFT JOIN activity_deliveries d ON d."activityId" = $1 AND d."leaderCedula" = s."personCedula"
                   GROUP BY s."coordinatorCedula")
       SELECT g.cedula, g.total, g.delivered, ${NAME('p')} AS name, count(*) OVER()::int AS "all"
         FROM g LEFT JOIN persons p ON p.cedula = g.cedula
         ${where}
        ORDER BY ${order}
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return {
      total: Number(rows[0]?.all ?? 0),
      rows: rows.map((r) => ({
        cedula: r.cedula,
        name: r.name,
        total: r.total,
        delivered: r.delivered,
        missing: Math.max(0, r.total - r.delivered),
        pct: pct(r.delivered, r.total),
      })),
    };
  }

  // Quién entregó y cuántas
  async deliverers(id: number, q: DeliverersQuery) {
    const a = await this.find(id);
    const params: unknown[] = [a.id];
    const search = wordsCondition(normText('d."deliveredByName"'), q.search, numberedParams(params));
    const where = search ? `AND ${search}` : '';
    params.push(q.limit, q.offset);
    const rows = await this.q(
      `SELECT d."deliveredByCedula" AS cedula, max(d."deliveredByName") AS name, max(d."deliveredByRole") AS role,
              count(*)::int AS delivered, max(d."deliveredAt") AS "lastAt", count(*) OVER()::int AS "all"
         FROM activity_deliveries d
        WHERE d."activityId" = $1 ${where}
        GROUP BY d."deliveredByCedula"
        ORDER BY delivered DESC, lower(max(d."deliveredByName")) NULLS LAST, d."deliveredByCedula"
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return {
      total: Number(rows[0]?.all ?? 0),
      rows: rows.map((r) => ({ cedula: r.cedula, name: r.name, role: r.role, roleText: ROLE_TEXT[r.role] ?? r.role, delivered: r.delivered, lastAt: r.lastAt })),
    };
  }

  // Los filtros de las entregas (Entregadas y «Ya no es líder»): por coordinador, por rol o
  // persona que entregó, por fechas (días de Colombia) y por el nombre o la cédula del líder
  private deliveryFilters(q: LeadersQuery, params: unknown[], coordinatorCol: string): string {
    const parts: string[] = [];
    if (q.coordinator) {
      params.push(q.coordinator);
      parts.push(`${coordinatorCol} = $${params.length}`);
    }
    if (q.byRole) {
      params.push(q.byRole);
      parts.push(`d."deliveredByRole" = $${params.length}`);
    }
    if (q.by) {
      params.push(q.by);
      parts.push(`d."deliveredByCedula" = $${params.length}`);
    }
    if (q.from) {
      params.push(q.from);
      parts.push(`d."deliveredAt" >= (($${params.length})::date)::timestamp AT TIME ZONE 'America/Bogota'`);
    }
    if (q.to) {
      params.push(q.to);
      parts.push(`d."deliveredAt" < ((($${params.length})::date + 1)::timestamp AT TIME ZONE 'America/Bogota')`);
    }
    // El líder como está hoy, o como quedó en la entrega (si ya no existe)
    const add = numberedParams(params);
    const person = personSearchCondition('p', q.search, add);
    const saved = wordsCondition(normText('d."leaderName"', 'd."leaderCedula"'), q.search, add);
    if (person && saved) parts.push(`(${person} OR ${saved})`);
    return parts.map((s) => ` AND ${s}`).join('');
  }

  // La consulta de cada estado, con las mismas columnas (para la lista y para el Excel)
  private stateSql(a: Activity, state: LeaderState, q: LeadersQuery, params: unknown[]): string {
    if (state === 'missing') {
      const scope = this.scope(a, params);
      const parts: string[] = [];
      if (q.coordinator) {
        params.push(q.coordinator);
        parts.push(`l."coordinatorCedula" = $${params.length}`);
      }
      const search = personSearchCondition('p', q.search, numberedParams(params));
      if (search) parts.push(search);
      return `SELECT NULL::int AS id, l."personCedula" AS "leaderCedula", ${NAME('p')} AS "leaderName", p.neighborhood,
                     l."coordinatorCedula", ${NAME('cp')} AS "coordinatorName", 'missing'::text AS state,
                     NULL::text AS "deliveredByRole", NULL::text AS "deliveredByName", NULL::text AS "deliveredByCedula",
                     NULL::timestamptz AS "deliveredAt", NULL::text AS note, NULL::text AS "photoPath", NULL::timestamptz AS "updatedAt"
                FROM leaders l
                LEFT JOIN persons p ON p.cedula = l."personCedula"
                LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
               WHERE ${scope}
                 AND NOT EXISTS (SELECT 1 FROM activity_deliveries d WHERE d."activityId" = ${Number(a.id)} AND d."leaderCedula" = l."personCedula")
                 ${parts.map((s) => ` AND ${s}`).join('')}`;
    }
    if (state === 'delivered') {
      const scope = this.scope(a, params);
      const filters = this.deliveryFilters(q, params, 'l."coordinatorCedula"');
      return `SELECT d.id, d."leaderCedula", COALESCE(${NAME('p')}, d."leaderName") AS "leaderName", p.neighborhood,
                     l."coordinatorCedula", ${NAME('cp')} AS "coordinatorName", 'delivered'::text AS state,
                     d."deliveredByRole", d."deliveredByName", d."deliveredByCedula", d."deliveredAt", d.note, d."photoPath", d."updatedAt"
                FROM activity_deliveries d
                JOIN leaders l ON l."personCedula" = d."leaderCedula"
                LEFT JOIN persons p ON p.cedula = l."personCedula"
                LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
               WHERE d."activityId" = ${Number(a.id)} AND ${scope}${filters}`;
    }
    // «Ya no es líder»: se eliminó (o ya no está entre los líderes a los que va); la entrega y su foto quedan
    const scope = this.scope(a, params);
    const filters = this.deliveryFilters(q, params, 'd."coordinatorCedula"');
    return `SELECT d.id, d."leaderCedula", d."leaderName", p.neighborhood,
                   d."coordinatorCedula", ${NAME('cp')} AS "coordinatorName", 'former'::text AS state,
                   d."deliveredByRole", d."deliveredByName", d."deliveredByCedula", d."deliveredAt", d.note, d."photoPath", d."updatedAt"
              FROM activity_deliveries d
              LEFT JOIN leaders l ON l."personCedula" = d."leaderCedula"
              LEFT JOIN persons p ON p.cedula = d."leaderCedula"
              LEFT JOIN persons cp ON cp.cedula = d."coordinatorCedula"
             WHERE d."activityId" = ${Number(a.id)} AND (l."personCedula" IS NULL OR NOT (${scope}))${filters}`;
  }

  // Los líderes de una actividad por páginas: Entregadas (con su foto), Faltan o «Ya no es líder»
  async leaders(id: number, q: LeadersQuery) {
    const a = await this.find(id);
    const params: unknown[] = [];
    const sql = this.stateSql(a, q.state, q, params);
    const order = q.state === 'missing' ? 'lower("coordinatorName") NULLS LAST, lower("leaderName") NULLS LAST, "leaderCedula"' : '"deliveredAt" DESC, id DESC';
    params.push(q.limit, q.offset);
    const rows = await this.q(
      `SELECT x.*, count(*) OVER()::int AS "all" FROM (${sql}) x ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { total: Number(rows[0]?.all ?? 0), rows: await Promise.all(rows.map((r) => this.leaderRow(r))) };
  }

  private async leaderRow(r: any) {
    const signed = r.photoPath
      ? await Promise.all([photoThumbUrl(r.photoPath, r.updatedAt).catch(() => null), photoViewUrl(r.photoPath, r.updatedAt).catch(() => null)])
      : [null, null];
    return {
      id: r.id,
      leaderCedula: r.leaderCedula,
      leaderName: r.leaderName,
      neighborhood: r.neighborhood ?? null,
      coordinatorCedula: r.coordinatorCedula,
      coordinatorName: r.coordinatorName,
      state: r.state,
      deliveredByRole: r.deliveredByRole,
      deliveredByName: r.deliveredByName,
      deliveredByCedula: r.deliveredByCedula,
      deliveredAt: r.deliveredAt,
      note: r.note,
      thumbUrl: signed[0],
      photoUrl: signed[1],
    };
  }

  // El Excel: todos los estados (o uno) con los mismos filtros, leído por partes
  async exportSheet(id: number, q: LeadersQuery & { all: boolean }): Promise<{ total: number; sheet: XlsxSheet; name: string }> {
    const a = await this.find(id);
    const states: LeaderState[] = q.all ? ['delivered', 'missing', 'former'] : [q.state];
    const params: unknown[] = [];
    const union = states.map((s) => `(${this.stateSql(a, s, q, params)})`).join(' UNION ALL ');
    const [counted] = await this.q(`SELECT count(*)::int AS total FROM (${union}) x`, params);
    const sql = `SELECT * FROM (${union}) x ORDER BY lower("coordinatorName") NULLS LAST, lower("leaderName") NULLS LAST, "leaderCedula"`;
    const dataSource = this.activities.manager.connection;
    async function* rows() {
      for await (const part of readInParts<ExportRow>(dataSource, sql, params)) yield part.map(toExportRow);
    }
    return {
      total: Number(counted?.total ?? 0),
      name: a.name,
      sheet: { name: 'Actividad', columns: EXPORT_COLUMNS, rows: rows(), empty: 'No hay líderes con esos filtros' },
    };
  }

  // «Borrar entrega» (una equivocada): el líder vuelve a «Faltan» y la foto se borra
  async removeDelivery(id: number, reasonInput: unknown) {
    const reason = cleanReason(reasonInput);
    bad(reason);
    const d = Number.isInteger(id) && id > 0 ? await this.deliveries.findOne({ where: { id }, relations: ['activity'] }) : null;
    if (!d) throw new NotFoundException('Esa entrega ya no está');
    await this.deliveries.delete({ id: d.id });
    await discard(d.photoPath);
    return { removed: true, leaderName: d.leaderName, activityName: d.activity?.name ?? null, reason };
  }

  // La ficha del líder: las actividades que recibió (con su foto) y las abiertas que le faltan
  async forLeader(cedulaInput: string) {
    const cedula = cleanCedula(cedulaInput);
    bad(cedula);
    const [leader] = await this.q<{ coordinatorCedula: string }>(`SELECT "coordinatorCedula" FROM leaders WHERE "personCedula" = $1`, [cedula]);
    const rows = await this.q(
      `SELECT a.id, a.name, a.open, a."closedAt", a."forCoordinators", a."forPedagogos",
              d.id AS "deliveryId", d."deliveredAt", d."deliveredByName", d."deliveredByRole", d.note, d."photoPath", d."updatedAt"
         FROM activities a
         LEFT JOIN activity_deliveries d ON d."activityId" = a.id AND d."leaderCedula" = $1
        WHERE d.id IS NOT NULL
           OR ($2::text IS NOT NULL AND a.open AND (a."coordinatorCedulas" IS NULL OR $2 = ANY(a."coordinatorCedulas")))
        ORDER BY COALESCE(d."deliveredAt", a."createdAt") DESC, a.id DESC
        LIMIT 100`,
      [cedula, leader?.coordinatorCedula ?? null],
    );
    return Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        name: r.name,
        open: r.open,
        closedAt: r.closedAt,
        who: whoOf(r),
        delivered: !!r.deliveryId,
        deliveryId: r.deliveryId ?? null,
        deliveredAt: r.deliveredAt ?? null,
        deliveredByName: r.deliveredByName ?? null,
        deliveredByRole: r.deliveredByRole ?? null,
        note: r.note ?? null,
        thumbUrl: r.photoPath ? await photoThumbUrl(r.photoPath, r.updatedAt).catch(() => null) : null,
        photoUrl: r.photoPath ? await photoViewUrl(r.photoPath, r.updatedAt).catch(() => null) : null,
      })),
    );
  }

  // ---- Qué ve cada pedagogo de líderes en su celular (Pedagogía › Asignaciones) ----

  async pedagogos() {
    const rows = await this.q(
      `SELECT u.id, u."fieldTabs", u."suspendedAt", ${NAME('p')} AS name,
              (SELECT count(*)::int FROM pedagogy_assignments pa WHERE pa."pedagogoCedula" = u."personCedula") AS coordinators,
              (SELECT string_agg(n, ', ') FROM (
                 SELECT ${NAME('cp')} AS n FROM pedagogy_assignments pa LEFT JOIN persons cp ON cp.cedula = pa."coordinatorCedula"
                  WHERE pa."pedagogoCedula" = u."personCedula" ORDER BY 1 LIMIT 3) x) AS "coordinatorNames",
              (SELECT count(*)::int FROM leaders l
                WHERE l."coordinatorCedula" IN (SELECT "coordinatorCedula" FROM pedagogy_assignments WHERE "pedagogoCedula" = u."personCedula")
                   OR l."personCedula" IN (SELECT "leaderCedula" FROM pedagogy_leader_assignments WHERE "pedagogoCedula" = u."personCedula")) AS leaders
         FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula"
        WHERE u.role = 'pedagogo'
        ORDER BY lower(${NAME('p')}) NULLS LAST, u.id
        LIMIT 1000`,
    );
    return rows.map((r) => ({
      userId: r.id,
      name: r.name,
      suspended: !!r.suspendedAt,
      coordinators: r.coordinators,
      coordinatorNames: r.coordinatorNames ?? '',
      leaders: r.leaders,
      view: fieldViewOf(r.fieldTabs),
    }));
  }

  async setPedagogoView(userId: number, viewInput: unknown) {
    const view = cleanFieldView(viewInput);
    bad(view);
    const [user] = await this.q(`SELECT u.id, ${NAME('p')} AS name FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula" WHERE u.id = $1 AND u.role = 'pedagogo'`, [
      userId,
    ]);
    if (!user) throw new NotFoundException('Ese pedagogo ya no está');
    await this.q(`UPDATE users SET "fieldTabs" = $2 WHERE id = $1 AND role = 'pedagogo'`, [userId, view === 'both' ? null : view]);
    return { userId, name: user.name, view };
  }

  async fieldViewFor(userId: number): Promise<FieldView> {
    const [row] = await this.q<{ fieldTabs: string | null }>(`SELECT "fieldTabs" FROM users WHERE id = $1`, [userId]);
    return fieldViewOf(row?.fieldTabs);
  }

  // ---- En el celular (coordinador o pedagogo de líderes) ----

  // Las abiertas que le tocan, con cuántos de sus líderes ya la tienen. view: lo que ve el pedagogo
  async mineList(me: FieldUser) {
    const view: FieldView = me.role === 'pedagogo' ? await this.fieldViewFor(me.userId) : 'activities';
    if (view === 'visits') return { view, activities: [] };
    const params: unknown[] = [];
    const mine = this.mine(me, params);
    params.push(me.cedula, me.role);
    const rows = await this.q(
      `SELECT a.id, a.name, a.description, a.deadline, a."createdAt",
              count(l."personCedula")::int AS total, count(d.id)::int AS delivered,
              (count(d.id) FILTER (WHERE d."deliveredByCedula" = $${params.length - 1} AND d."deliveredByRole" = $${params.length}))::int AS mine
         FROM activities a
         JOIN leaders l ON (a."coordinatorCedulas" IS NULL OR l."coordinatorCedula" = ANY(a."coordinatorCedulas")) AND ${mine}
         LEFT JOIN activity_deliveries d ON d."activityId" = a.id AND d."leaderCedula" = l."personCedula"
        WHERE a.open AND ${me.role === 'coordinator' ? 'a."forCoordinators"' : 'a."forPedagogos"'}
        GROUP BY a.id
        ORDER BY a."createdAt" DESC, a.id DESC`,
      params,
    );
    return {
      view,
      activities: rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        deadline: r.deadline,
        total: r.total,
        delivered: r.delivered,
        mine: r.mine,
        pct: pct(r.delivered, r.total),
      })),
    };
  }

  // Una abierta que le toca (si no, el porqué)
  private async openFor(me: FieldUser, id: number): Promise<Activity> {
    const a = Number.isInteger(id) && id > 0 ? await this.activities.findOneBy({ id }) : null;
    if (!a) throw new NotFoundException('Esa actividad ya no existe');
    if (!a.open) throw new BadRequestException('Esta actividad ya se cerró');
    if (me.role === 'coordinator' ? !a.forCoordinators : !a.forPedagogos) throw new ForbiddenException('Esta actividad no es para ti');
    if (me.role === 'pedagogo' && (await this.fieldViewFor(me.userId)) === 'visits') throw new ForbiddenException('El admin no te tiene habilitadas las actividades');
    return a;
  }

  // ¿Este líder es suyo y le toca esta actividad?
  private async myLeader(me: FieldUser, a: Activity, cedula: string): Promise<{ name: string | null; coordinatorCedula: string } | null> {
    const params: unknown[] = [cedula];
    const scope = this.scope(a, params);
    const mine = this.mine(me, params);
    const [row] = await this.q(
      `SELECT ${NAME('p')} AS name, l."coordinatorCedula" FROM leaders l LEFT JOIN persons p ON p.cedula = l."personCedula"
        WHERE l."personCedula" = $1 AND ${scope} AND ${mine}`,
      params,
    );
    return row ?? null;
  }

  // Sus líderes de esa actividad, todos de una vez (para buscar y trabajar sin señal), sin fotos
  async mineLeaders(me: FieldUser, id: number, offsetInput: unknown) {
    const a = await this.openFor(me, id);
    const offset = Math.max(0, Math.min(1_000_000, Number.isInteger(Number(offsetInput)) ? Number(offsetInput) : 0));
    const params: unknown[] = [a.id];
    const scope = this.scope(a, params);
    const mine = this.mine(me, params);
    params.push(me.cedula, me.role, MINE_PAGE_MAX, offset);
    const n = params.length;
    const rows = await this.q(
      `SELECT l."personCedula" AS cedula, ${NAME('p')} AS name, p.neighborhood, l."coordinatorCedula", ${NAME('cp')} AS "coordinatorName",
              d.id AS "deliveryId", d."deliveredByName", d."deliveredByRole", d."deliveredAt", d.note,
              (d.id IS NOT NULL AND d."deliveredByCedula" = $${n - 3} AND d."deliveredByRole" = $${n - 2}) AS "byMe",
              count(*) OVER()::int AS "all"
         FROM leaders l
         LEFT JOIN persons p ON p.cedula = l."personCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
         LEFT JOIN activity_deliveries d ON d."activityId" = $1 AND d."leaderCedula" = l."personCedula"
        WHERE ${scope} AND ${mine}
        ORDER BY lower(${NAME('cp')}) NULLS LAST, lower(${NAME('p')}) NULLS LAST, l."personCedula"
        LIMIT $${n - 1} OFFSET $${n}`,
      params,
    );
    return {
      activity: { id: a.id, name: a.name, description: a.description, deadline: a.deadline },
      total: Number(rows[0]?.all ?? 0),
      rows: rows.map((r) => ({
        cedula: r.cedula,
        name: r.name,
        neighborhood: r.neighborhood,
        coordinatorCedula: r.coordinatorCedula,
        coordinatorName: r.coordinatorName,
        delivery: r.deliveryId
          ? { id: r.deliveryId, byMe: !!r.byMe, byName: r.deliveredByName, byRole: r.deliveredByRole, at: r.deliveredAt, note: r.byMe ? r.note : null }
          : null,
      })),
    };
  }

  // Un líder suyo, con la foto si ya la tiene (la suya o la de quien la entregó)
  async mineLeader(me: FieldUser, id: number, cedulaInput: string) {
    const a = await this.openFor(me, id);
    const cedula = cleanCedula(cedulaInput);
    bad(cedula);
    const leader = await this.myLeader(me, a, cedula as string);
    if (!leader) throw new ForbiddenException('Este líder no está entre los tuyos para esta actividad');
    const d = await this.deliveries.findOneBy({ activityId: a.id, leaderCedula: cedula as string });
    return { cedula, name: leader.name, delivery: d ? await this.deliveryView(d, me) : null };
  }

  private async deliveryView(d: ActivityDelivery, me?: FieldUser) {
    const byMe = !!me && d.deliveredByCedula === me.cedula && d.deliveredByRole === me.role;
    return {
      id: d.id,
      clientId: byMe ? d.clientId : undefined,
      leaderCedula: d.leaderCedula,
      byMe,
      byName: d.deliveredByName,
      byRole: d.deliveredByRole,
      at: d.deliveredAt,
      note: !me || byMe ? d.note : null,
      thumbUrl: await photoThumbUrl(d.photoPath, d.updatedAt).catch(() => null),
      photoUrl: await photoViewUrl(d.photoPath, d.updatedAt).catch(() => null),
    };
  }

  // Permiso para subir la foto directo a Amazon (antes de guardar la entrega, o para cambiarla).
  // mark: el id del celular para esta foto
  async photoTicket(me: FieldUser, id: number, cedulaInput: unknown, markInput: unknown) {
    const a = await this.openFor(me, id);
    const cedula = cleanCedula(cedulaInput);
    bad(cedula);
    const mark = cleanClientId(markInput);
    bad(mark);
    const d = await this.deliveries.findOneBy({ activityId: a.id, leaderCedula: cedula as string });
    const byMe = !!d && d.deliveredByCedula === me.cedula && d.deliveredByRole === me.role;
    // Para cambiar la suya basta con que la haya entregado; si no, el líder tiene que ser suyo
    // (y solo entonces se le dice quién se le adelantó)
    if (!byMe) {
      if (!(await this.myLeader(me, a, cedula as string))) throw new ForbiddenException('Este líder no está entre los tuyos para esta actividad');
      if (d) throw this.alreadyDelivered(d);
    }
    return photoUploadTicket(activityPhotoKey(a.id, cedula as string, mark as string));
  }

  private alreadyDelivered(d: ActivityDelivery) {
    const who = [d.deliveredByName, d.deliveredByRole ? `(${ROLE_TEXT[d.deliveredByRole] ?? d.deliveredByRole})` : null].filter(Boolean).join(' ');
    return new ConflictException({
      statusCode: 409,
      message: `Ya la entregó ${who || 'otra persona'} el ${shortDay(d.deliveredAt)}`,
      byName: d.deliveredByName,
      byRole: d.deliveredByRole,
      at: d.deliveredAt,
    });
  }

  private async personName(cedula: string): Promise<string | null> {
    const [row] = await this.q(`SELECT ${NAME('p')} AS name FROM persons p WHERE p.cedula = $1`, [cedula]);
    return row?.name ?? null;
  }

  private async photoArrived(key: string): Promise<boolean> {
    return (await existingPhotoKeys([key])).has(key);
  }

  // Una foto que llegó a Amazon pero el servidor no la dejó en ninguna entrega: se borra, pero
  // solo si ninguna entrega la usa (el camino lo manda el celular: nunca la de otra persona)
  private async discardUnused(key: string) {
    const [used] = await this.q(`SELECT 1 FROM activity_deliveries WHERE "photoPath" = $1 LIMIT 1`, [key]);
    if (!used) await discard(key);
  }

  // «Guardar entrega»: con la foto ya en Amazon. Si llega dos veces (sin señal), es la misma.
  async deliver(me: FieldUser, id: number, input: unknown, now = new Date()) {
    const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const clientId = cleanClientId(o.clientId);
    bad(clientId);
    const cedula = cleanCedula(o.leaderCedula);
    bad(cedula);
    const note = cleanNote(o.note);
    bad(note);
    const photoPath = o.photoPath;

    const same = await this.deliveries.findOneBy({ clientId: clientId as string });
    if (same) {
      if (same.activityId !== id || same.leaderCedula !== cedula || same.deliveredByCedula !== me.cedula || same.deliveredByRole !== me.role)
        throw new BadRequestException('Ese id del celular ya se usó');
      return this.deliveryView(same, me);
    }

    const validKey = Number.isInteger(id) && id > 0 && isActivityPhotoKey(photoPath, id, cedula as string);
    let a: Activity;
    let leader: { name: string | null; coordinatorCedula: string } | null = null;
    try {
      a = await this.openFor(me, id);
      leader = await this.myLeader(me, a, cedula as string);
      if (!leader) throw new ForbiddenException('Este líder no está entre los tuyos para esta actividad');
      const other = await this.deliveries.findOneBy({ activityId: a.id, leaderCedula: cedula as string });
      if (other) throw this.alreadyDelivered(other);
      if (!validKey) throw new BadRequestException('Falta la foto de la entrega');
      if (!(await this.photoArrived(photoPath as string))) throw new BadRequestException('La foto no alcanzó a subir. Vuelve a intentarlo.');
    } catch (err) {
      // La foto ya estaba en Amazon y no va a quedar en ninguna entrega
      if (validKey) await this.discardUnused(photoPath as string);
      throw err;
    }

    const byName = await this.personName(me.cedula);
    const inserted: ActivityDelivery[] = await this.q(
      `INSERT INTO activity_deliveries ("clientId", "activityId", "leaderCedula", "leaderName", "coordinatorCedula", "deliveredByRole",
                                        "deliveredByCedula", "deliveredByName", note, "photoPath", "deliveredAt")
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
        WHERE EXISTS (SELECT 1 FROM activities WHERE id = $2 AND open)
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [clientId, a.id, cedula, leader.name, leader.coordinatorCedula, me.role, me.cedula, byName, note, photoPath, cleanDeliveredAt(o.at, now)],
    );
    if (inserted[0]) return this.deliveryView(inserted[0], me);

    // No entró: llegó dos veces a la vez, otra persona se adelantó o se cerró la actividad
    const again = await this.deliveries.findOneBy({ clientId: clientId as string });
    if (again && again.activityId === a.id && again.leaderCedula === cedula && again.deliveredByCedula === me.cedula && again.deliveredByRole === me.role)
      return this.deliveryView(again, me);
    await this.discardUnused(photoPath as string);
    const other = await this.deliveries.findOneBy({ activityId: a.id, leaderCedula: cedula as string });
    if (other) throw this.alreadyDelivered(other);
    throw new BadRequestException('Esta actividad ya se cerró');
  }

  // «Cambiar la foto o la nota»: solo quien la entregó y mientras siga abierta
  async correct(me: FieldUser, deliveryId: number, input: unknown) {
    const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const d = Number.isInteger(deliveryId) && deliveryId > 0 ? await this.deliveries.findOneBy({ id: deliveryId }) : null;
    const newPhoto = 'photoPath' in o ? o.photoPath : undefined;
    const validKey = !!d && newPhoto !== undefined && isActivityPhotoKey(newPhoto, d.activityId, d.leaderCedula);
    try {
      if (!d) throw new NotFoundException('Esa entrega ya no está: puede que el admin la haya borrado');
      if (d.deliveredByCedula !== me.cedula || d.deliveredByRole !== me.role) throw new ForbiddenException('Solo quien la entregó la puede cambiar');
      await this.openFor(me, d.activityId);
      const patch: Partial<ActivityDelivery> = {};
      if ('note' in o) {
        const note = cleanNote(o.note);
        bad(note);
        patch.note = note as string | null;
      }
      if (newPhoto !== undefined && newPhoto !== d.photoPath) {
        if (!validKey) throw new BadRequestException('La foto no es válida');
        if (!(await this.photoArrived(newPhoto as string))) throw new BadRequestException('La foto no alcanzó a subir. Vuelve a intentarlo.');
        patch.photoPath = newPhoto as string;
      }
      const before = d.photoPath;
      if (Object.keys(patch).length > 0) await this.deliveries.update({ id: d.id }, patch);
      if (patch.photoPath) await this.discardUnused(before);
      const after = await this.deliveries.findOneBy({ id: d.id });
      if (!after) throw new NotFoundException('Esa entrega ya no está');
      return this.deliveryView(after, me);
    } catch (err) {
      if (validKey && newPhoto !== d?.photoPath) await this.discardUnused(newPhoto as string);
      throw err;
    }
  }
}
