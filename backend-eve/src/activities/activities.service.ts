import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Activity, ActivityDelivery } from './activity.entities.js';
import {
  type ActivityInput,
  COORDINATOR_EXPORT_COLUMNS,
  type CoordinatorExportRow,
  type CoordinatorsQuery,
  type DeliverersQuery,
  EXPORT_COLUMNS,
  type ExportRow,
  type FieldView,
  type HandoutQuery,
  type LeaderState,
  type LeadersQuery,
  MINE_PAGE_MAX,
  ROLE_TEXT,
  cleanActivityInput,
  cleanCedula,
  cleanClientId,
  cleanDeliveredAt,
  cleanFieldView,
  cleanFieldViewsChange,
  cleanHandoutChange,
  cleanNote,
  cleanReason,
  fieldViewOf,
  isErr,
  officeCedula,
  pct,
  storedFieldView,
  targetOf,
  toCoordinatorExportRow,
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
// Las de coordinadores (punto 87): cada coordinador recibe la suya; la registra él mismo (si el Admin
// lo deja), la pedagoga que el Admin le repartió en esa actividad o el Admin desde la oficina. Usan
// las mismas entregas: «el líder» de la entrega es el coordinador (ver activity.entities.ts).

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

// Quien registra desde la oficina (el Admin, en una actividad para coordinadores)
export interface OfficeUser {
  userId: number;
  support: boolean;
}
export function officeUserOf(user: { userId?: number; impersonatedBy?: unknown } | undefined): OfficeUser {
  return { userId: Number(user?.userId), support: !!user?.impersonatedBy };
}

// Quien deja una entrega: lo que se guarda de él
interface Deliverer {
  role: 'coordinator' | 'pedagogo' | 'admin';
  cedula: string;
}
// A quién se le entrega: el líder (o el coordinador, en las de coordinadores), como está hoy
interface Recipient {
  name: string | null;
  coordinatorCedula: string;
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

  // Los coordinadores a los que va una actividad para coordinadores (alias c = coordinators)
  private coordScope(a: Pick<Activity, 'coordinatorCedulas'>, params: unknown[], alias = 'c'): string {
    if (!a.coordinatorCedulas) return 'TRUE';
    params.push(a.coordinatorCedulas);
    return `${alias}."personCedula" = ANY($${params.length}::text[])`;
  }

  private leadersOnly(a: Activity) {
    if (targetOf(a) === 'coordinators') throw new BadRequestException('Esta actividad es para coordinadores: mira «Repartir»');
  }

  private coordinatorsOnly(a: Activity) {
    if (targetOf(a) !== 'coordinators') throw new BadRequestException('Esto es solo para las actividades de coordinadores');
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
      `SELECT a.id, a.name, a.description, a.deadline, a.target, a."forCoordinators", a."forPedagogos", a."coordinatorCedulas", a.open,
              a."closedAt", a."createdAt",
              CASE WHEN a.target = 'coordinators'
                   THEN (SELECT count(*)::int FROM coordinators c WHERE a."coordinatorCedulas" IS NULL OR c."personCedula" = ANY(a."coordinatorCedulas"))
                   ELSE (SELECT count(*)::int FROM leaders l WHERE a."coordinatorCedulas" IS NULL OR l."coordinatorCedula" = ANY(a."coordinatorCedulas"))
              END AS total,
              CASE WHEN a.target = 'coordinators'
                   THEN (SELECT count(*)::int FROM activity_deliveries d JOIN coordinators c ON c."personCedula" = d."leaderCedula"
                          WHERE d."activityId" = a.id AND (a."coordinatorCedulas" IS NULL OR c."personCedula" = ANY(a."coordinatorCedulas")))
                   ELSE (SELECT count(*)::int FROM activity_deliveries d JOIN leaders l ON l."personCedula" = d."leaderCedula"
                          WHERE d."activityId" = a.id AND (a."coordinatorCedulas" IS NULL OR l."coordinatorCedula" = ANY(a."coordinatorCedulas")))
              END AS delivered,
              (SELECT count(*)::int FROM activity_deliveries d WHERE d."activityId" = a.id) AS deliveries
         FROM activities a
        ORDER BY a.open DESC, a."createdAt" DESC, a.id DESC
        LIMIT 500`,
    );
    return rows.map((r) => this.activityView(r));
  }

  private activityView(r: any) {
    const target = targetOf(r);
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      deadline: r.deadline,
      target,
      // Las de coordinadores: si cada coordinador la registra él mismo
      self: target === 'coordinators' ? !!r.forCoordinators : false,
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
    const summary = targetOf(a) === 'coordinators' ? await this.coordinatorSummary(a) : await this.summary(a);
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

  // Cómo va una actividad para coordinadores: cuántos la tienen, quién la registró y cuántos están repartidos
  private async coordinatorSummary(a: Activity) {
    const params: unknown[] = [a.id];
    const scope = this.coordScope(a, params);
    const [r] = await this.q(
      `WITH s AS (SELECT c."personCedula" AS cedula FROM coordinators c WHERE ${scope}),
            d AS (SELECT id, "leaderCedula", "deliveredByRole", "deliveredByCedula" FROM activity_deliveries WHERE "activityId" = $1),
            h AS (SELECT "coordinatorCedula" FROM activity_handouts WHERE "activityId" = $1)
       SELECT (SELECT count(*) FROM s)::int AS total,
              (SELECT count(*) FROM d)::int AS deliveries,
              (SELECT count(*) FROM d JOIN s ON s.cedula = d."leaderCedula")::int AS delivered,
              (SELECT count(*) FROM d JOIN s ON s.cedula = d."leaderCedula" WHERE d."deliveredByRole" = 'coordinator')::int AS "bySelf",
              (SELECT count(*) FROM d JOIN s ON s.cedula = d."leaderCedula" WHERE d."deliveredByRole" = 'pedagogo')::int AS "byPedagogos",
              (SELECT count(*) FROM d JOIN s ON s.cedula = d."leaderCedula" WHERE d."deliveredByRole" = 'admin')::int AS "byOffice",
              (SELECT count(DISTINCT "deliveredByCedula") FROM d WHERE "deliveredByRole" = 'pedagogo')::int AS pedagogos,
              (SELECT count(*) FROM s JOIN h ON h."coordinatorCedula" = s.cedula)::int AS "handedOut",
              (SELECT count(*) FROM d WHERE NOT EXISTS (SELECT 1 FROM s WHERE s.cedula = d."leaderCedula"))::int AS former`,
      params,
    );
    const n = (k: string) => Number(r?.[k] ?? 0);
    const total = n('total');
    const delivered = n('delivered');
    return {
      total,
      delivered,
      missing: Math.max(0, total - delivered),
      deliveries: n('deliveries'),
      bySelf: n('bySelf'),
      byPedagogos: n('byPedagogos'),
      byOffice: n('byOffice'),
      pedagogos: n('pedagogos'),
      handedOut: n('handedOut'),
      unassigned: Math.max(0, total - n('handedOut')),
      former: n('former'),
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
    const clean = cleanActivityInput(input, true, targetOf(a));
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
    this.leadersOnly(a);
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
    this.leadersOnly(a);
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
    if (targetOf(a) === 'coordinators') return this.coordinatorSheet(a);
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

  // ---- Actividades para coordinadores (punto 87) ----

  // El Excel de una de coordinadores: cada coordinador (Registrada o Falta, con su pedagoga) y las de
  // quien ya no es coordinador de esta actividad
  private async coordinatorSheet(a: Activity): Promise<{ total: number; sheet: XlsxSheet; name: string }> {
    const params: unknown[] = [a.id];
    const inScope = this.coordScope(a, params);
    const stillIn = this.coordScope(a, params);
    const union = `SELECT c."personCedula" AS "coordinatorCedula", ${NAME('p')} AS "coordinatorName", g.name AS "groupName",
                          CASE WHEN d.id IS NULL THEN 'missing' ELSE 'delivered' END AS state, ${NAME('pp')} AS "pedagogoName",
                          d."deliveredByName", d."deliveredByRole", d."deliveredAt", d.note
                     FROM coordinators c
                     LEFT JOIN persons p ON p.cedula = c."personCedula"
                     LEFT JOIN groups g ON g.code = c."groupCode"
                     LEFT JOIN activity_handouts h ON h."activityId" = $1 AND h."coordinatorCedula" = c."personCedula"
                     LEFT JOIN persons pp ON pp.cedula = h."pedagogoCedula"
                     LEFT JOIN activity_deliveries d ON d."activityId" = $1 AND d."leaderCedula" = c."personCedula"
                    WHERE ${inScope}
                   UNION ALL
                   SELECT d."leaderCedula", d."leaderName", NULL, 'former', NULL, d."deliveredByName", d."deliveredByRole", d."deliveredAt", d.note
                     FROM activity_deliveries d
                     LEFT JOIN coordinators c ON c."personCedula" = d."leaderCedula"
                    WHERE d."activityId" = $1 AND (c."personCedula" IS NULL OR NOT (${stillIn}))`;
    const [counted] = await this.q(`SELECT count(*)::int AS total FROM (${union}) x`, params);
    const sql = `SELECT * FROM (${union}) x ORDER BY lower("coordinatorName") NULLS LAST, "coordinatorCedula"`;
    const dataSource = this.activities.manager.connection;
    async function* rows() {
      for await (const part of readInParts<CoordinatorExportRow>(dataSource, sql, params)) yield part.map(toCoordinatorExportRow);
    }
    return {
      total: Number(counted?.total ?? 0),
      name: a.name,
      sheet: { name: 'Actividad', columns: COORDINATOR_EXPORT_COLUMNS, rows: rows(), empty: 'No hay coordinadores en esta actividad' },
    };
  }

  // «Repartir»: los coordinadores de la actividad con la pedagoga que se la registra y cómo va cada uno
  async handout(id: number, q: HandoutQuery) {
    const a = await this.find(id);
    this.coordinatorsOnly(a);
    const params: unknown[] = [a.id];
    const scope = this.coordScope(a, params);
    const parts: string[] = [];
    if (q.group) {
      params.push(q.group);
      parts.push(`c."groupCode" = $${params.length}`);
    }
    if (q.pedagogo) {
      params.push(q.pedagogo);
      parts.push(`h."pedagogoCedula" = $${params.length}`);
    }
    if (q.state === 'unassigned') parts.push('h.id IS NULL');
    if (q.state === 'missing') parts.push('d.id IS NULL');
    if (q.state === 'delivered') parts.push('d.id IS NOT NULL');
    const search = personSearchCondition('p', q.search, numberedParams(params));
    if (search) parts.push(search);
    params.push(q.limit, q.offset);
    const rows = await this.q(
      `SELECT c."personCedula" AS cedula, ${NAME('p')} AS name, c."groupCode", g.name AS "groupName",
              h."pedagogoCedula", ${NAME('pp')} AS "pedagogoName",
              d.id AS "deliveryId", d."deliveredByRole", d."deliveredByName", d."deliveredByCedula", d."deliveredAt", d.note,
              d."photoPath", d."updatedAt", count(*) OVER()::int AS "all"
         FROM coordinators c
         LEFT JOIN persons p ON p.cedula = c."personCedula"
         LEFT JOIN groups g ON g.code = c."groupCode"
         LEFT JOIN activity_handouts h ON h."activityId" = $1 AND h."coordinatorCedula" = c."personCedula"
         LEFT JOIN persons pp ON pp.cedula = h."pedagogoCedula"
         LEFT JOIN activity_deliveries d ON d."activityId" = $1 AND d."leaderCedula" = c."personCedula"
        WHERE ${scope}${parts.map((x) => ` AND ${x}`).join('')}
        ORDER BY lower(${NAME('p')}) NULLS LAST, c."personCedula"
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return {
      total: Number(rows[0]?.all ?? 0),
      rows: await Promise.all(
        rows.map(async (r) => ({
          cedula: r.cedula,
          name: r.name,
          groupCode: r.groupCode ?? null,
          groupName: r.groupName ?? null,
          pedagogoCedula: r.pedagogoCedula ?? null,
          pedagogoName: r.pedagogoName ?? null,
          delivery: r.deliveryId
            ? {
                id: r.deliveryId,
                byRole: r.deliveredByRole,
                byName: r.deliveredByName,
                at: r.deliveredAt,
                note: r.note,
                thumbUrl: await photoThumbUrl(r.photoPath, r.updatedAt).catch(() => null),
                photoUrl: await photoViewUrl(r.photoPath, r.updatedAt).catch(() => null),
              }
            : null,
        })),
      ),
    };
  }

  // Un pedagogo de líderes de la campaña, por su cédula (para repartirle)
  private async pedagogoByCedula(cedula: string): Promise<{ name: string | null } | null> {
    const [row] = await this.q(
      `SELECT ${NAME('p')} AS name FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula" WHERE u.role = 'pedagogo' AND u."personCedula" = $1 LIMIT 1`,
      [cedula],
    );
    return row ?? null;
  }

  // «Que se la registre: [pedagoga]» a uno o a varios (o quitarla). Solo cuenta a los coordinadores
  // que existen y a los que va la actividad; los demás se saltan y se dice cuántos.
  async setHandout(id: number, input: unknown) {
    const a = await this.find(id);
    this.coordinatorsOnly(a);
    const change = cleanHandoutChange(input);
    bad(change);
    const { coordinators, pedagogo } = change as { coordinators: string[]; pedagogo: string | null };
    const ped = pedagogo ? await this.pedagogoByCedula(pedagogo) : null;
    if (pedagogo && !ped) throw new BadRequestException('Esa persona no es pedagogo de líderes de esta campaña');
    const params: unknown[] = [coordinators];
    const scope = this.coordScope(a, params);
    const valid = (await this.q<{ cedula: string }>(`SELECT c."personCedula" AS cedula FROM coordinators c WHERE c."personCedula" = ANY($1::text[]) AND ${scope}`, params)).map(
      (r) => r.cedula,
    );
    if (valid.length > 0) {
      if (pedagogo)
        await this.q(
          `INSERT INTO activity_handouts ("activityId", "coordinatorCedula", "pedagogoCedula")
           SELECT $1, x, $3 FROM unnest($2::text[]) AS x
           ON CONFLICT ("activityId", "coordinatorCedula") DO UPDATE SET "pedagogoCedula" = EXCLUDED."pedagogoCedula", "updatedAt" = now()`,
          [a.id, valid, pedagogo],
        );
      else await this.q(`DELETE FROM activity_handouts WHERE "activityId" = $1 AND "coordinatorCedula" = ANY($2::text[])`, [a.id, valid]);
    }
    return { changed: valid.length, skipped: coordinators.length - valid.length, pedagogo, pedagogoName: ped?.name ?? null };
  }

  // «Traer lo de Pedagogía › Asignaciones»: a cada coordinador SIN pedagoga en esta actividad le pone la
  // que lo tiene asignado en Pedagogía (si tiene varias, la primera que se le asignó). No toca a los que
  // ya tienen una: lo que el Admin ya repartió se respeta.
  async handoutFromPedagogy(id: number) {
    const a = await this.find(id);
    this.coordinatorsOnly(a);
    const params: unknown[] = [a.id];
    const scope = this.coordScope(a, params);
    const filled = await this.q(
      `INSERT INTO activity_handouts ("activityId", "coordinatorCedula", "pedagogoCedula")
       SELECT $1, c."personCedula", x."pedagogoCedula"
         FROM coordinators c
         JOIN LATERAL (
           SELECT pa."pedagogoCedula" FROM pedagogy_assignments pa
             JOIN users u ON u."personCedula" = pa."pedagogoCedula" AND u.role = 'pedagogo'
            WHERE pa."coordinatorCedula" = c."personCedula"
            ORDER BY pa.id LIMIT 1) x ON TRUE
        WHERE ${scope}
          AND NOT EXISTS (SELECT 1 FROM activity_handouts h WHERE h."activityId" = $1 AND h."coordinatorCedula" = c."personCedula")
       ON CONFLICT ("activityId", "coordinatorCedula") DO NOTHING
       RETURNING 1`,
      params,
    );
    const summary = await this.coordinatorSummary(a);
    return { filled: filled.length, handedOut: summary.handedOut, unassigned: summary.unassigned };
  }

  // Una de coordinadores abierta, para registrar desde la oficina
  private async openForOffice(id: number): Promise<Activity> {
    const a = await this.find(id);
    this.coordinatorsOnly(a);
    if (!a.open) throw new BadRequestException('Esta actividad ya se cerró');
    return a;
  }

  // ¿Este coordinador existe y le toca esta actividad?
  private async coordinatorIn(a: Activity, cedula: string): Promise<Recipient | null> {
    const params: unknown[] = [cedula];
    const scope = this.coordScope(a, params);
    const [row] = await this.q(
      `SELECT ${NAME('p')} AS name, c."personCedula" AS "coordinatorCedula" FROM coordinators c LEFT JOIN persons p ON p.cedula = c."personCedula"
        WHERE c."personCedula" = $1 AND ${scope}`,
      params,
    );
    return row ?? null;
  }

  // «Registrar» desde la oficina: permiso para subir la foto
  async officeTicket(id: number, cedulaInput: unknown, markInput: unknown) {
    const a = await this.openForOffice(id);
    const cedula = cleanCedula(cedulaInput);
    bad(cedula);
    const mark = cleanClientId(markInput);
    bad(mark);
    if (!(await this.coordinatorIn(a, cedula as string))) throw new NotFoundException('Ese coordinador no está en esta actividad');
    const d = await this.deliveries.findOneBy({ activityId: a.id, leaderCedula: cedula as string });
    if (d) throw this.alreadyDelivered(d, a);
    return photoUploadTicket(activityPhotoKey(a.id, cedula as string, mark as string));
  }

  // «Registrar» desde la oficina: con la foto ya en Amazon (body como el del celular: clientId, leaderCedula, photoPath, note)
  async officeDeliver(office: OfficeUser, id: number, input: unknown, now = new Date()) {
    const by: Deliverer = { role: 'admin', cedula: officeCedula(office.userId) };
    const [me] = await this.q(`SELECT ${NAME('p')} AS name, u.username FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula" WHERE u.id = $1`, [
      office.userId,
    ]);
    const name = office.support ? 'Soporte de EVE' : (me?.name ?? me?.username ?? 'La oficina');
    return this.saveDelivery(by, name, id, input, now, async (cedula) => {
      const a = await this.openForOffice(id);
      const recipient = await this.coordinatorIn(a, cedula);
      if (!recipient) throw new NotFoundException('Ese coordinador no está en esta actividad');
      return { a, recipient };
    });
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

  // La ficha: las actividades que recibió (con su foto) y las abiertas que le faltan. Sirve para el
  // líder y, desde el punto 87, para el coordinador (las de coordinadores: «Recibió …»).
  async forLeader(cedulaInput: string) {
    const cedula = cleanCedula(cedulaInput);
    bad(cedula);
    const [leader] = await this.q<{ coordinatorCedula: string }>(`SELECT "coordinatorCedula" FROM leaders WHERE "personCedula" = $1`, [cedula]);
    const [coordinator] = await this.q(`SELECT 1 AS yes FROM coordinators WHERE "personCedula" = $1`, [cedula]);
    const rows = await this.q(
      `SELECT a.id, a.name, a.open, a."closedAt", a.target, a."forCoordinators", a."forPedagogos",
              d.id AS "deliveryId", d."deliveredAt", d."deliveredByName", d."deliveredByRole", d.note, d."photoPath", d."updatedAt"
         FROM activities a
         LEFT JOIN activity_deliveries d ON d."activityId" = a.id AND d."leaderCedula" = $1
        WHERE d.id IS NOT NULL
           OR (a.target <> 'coordinators' AND $2::text IS NOT NULL AND a.open AND (a."coordinatorCedulas" IS NULL OR $2 = ANY(a."coordinatorCedulas")))
           OR (a.target = 'coordinators' AND $3::boolean AND a.open AND (a."coordinatorCedulas" IS NULL OR $1 = ANY(a."coordinatorCedulas")))
        ORDER BY COALESCE(d."deliveredAt", a."createdAt") DESC, a.id DESC
        LIMIT 100`,
      [cedula, leader?.coordinatorCedula ?? null, !!coordinator],
    );
    return Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        name: r.name,
        open: r.open,
        closedAt: r.closedAt,
        target: targetOf(r),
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
      `SELECT u.id, u."personCedula" AS cedula, u."fieldTabs", u."suspendedAt", ${NAME('p')} AS name,
              (SELECT count(*)::int FROM pedagogy_assignments pa WHERE pa."pedagogoCedula" = u."personCedula") AS coordinators,
              (SELECT string_agg(n, ', ') FROM (
                 SELECT ${NAME('cp')} AS n FROM pedagogy_assignments pa LEFT JOIN persons cp ON cp.cedula = pa."coordinatorCedula"
                  WHERE pa."pedagogoCedula" = u."personCedula" ORDER BY 1 LIMIT 3) x) AS "coordinatorNames",
              (SELECT count(*)::int FROM leaders l
                WHERE l."coordinatorCedula" IN (SELECT "coordinatorCedula" FROM pedagogy_assignments WHERE "pedagogoCedula" = u."personCedula")
                   OR l."personCedula" IN (SELECT "leaderCedula" FROM pedagogy_leader_assignments WHERE "pedagogoCedula" = u."personCedula")) AS leaders,
              (SELECT json_agg(x ORDER BY x.name) FROM (
                 SELECT a.id, a.name, count(*)::int AS coordinators
                   FROM activity_handouts h
                   JOIN activities a ON a.id = h."activityId" AND a.open AND a.target = 'coordinators'
                   JOIN coordinators c ON c."personCedula" = h."coordinatorCedula"
                  WHERE h."pedagogoCedula" = u."personCedula"
                  GROUP BY a.id, a.name) x) AS handouts
         FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula"
        WHERE u.role = 'pedagogo'
        ORDER BY lower(${NAME('p')}) NULLS LAST, u.id
        LIMIT 1000`,
    );
    return rows.map((r) => ({
      userId: r.id,
      cedula: r.cedula ?? null,
      name: r.name,
      suspended: !!r.suspendedAt,
      // Las actividades para coordinadores abiertas en que le repartieron coordinadores
      handouts: (r.handouts ?? []).map((h: any) => ({ activityId: h.id, name: h.name, coordinators: Number(h.coordinators) })),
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
    await this.q(`UPDATE users SET "fieldTabs" = $2 WHERE id = $1 AND role = 'pedagogo'`, [userId, storedFieldView(view as FieldView)]);
    return { userId, name: user.name, view };
  }

  // Varios de una vez (las casillas, o «Prendérselas a todos» al crear una actividad de pedagogos)
  async setPedagogoViews(input: unknown) {
    const change = cleanFieldViewsChange(input);
    bad(change);
    const { userIds, view } = change as { userIds: number[]; view: FieldView };
    const changed = await this.q<{ id: number }>(`UPDATE users SET "fieldTabs" = $2 WHERE id = ANY($1::int[]) AND role = 'pedagogo' RETURNING id`, [
      userIds,
      storedFieldView(view),
    ]);
    return { changed: changed.length, view };
  }

  async fieldViewFor(userId: number): Promise<FieldView> {
    const [row] = await this.q<{ fieldTabs: string | null }>(`SELECT "fieldTabs" FROM users WHERE id = $1`, [userId]);
    return fieldViewOf(row?.fieldTabs);
  }

  // ---- En el celular (coordinador o pedagogo de líderes) ----

  // Las abiertas que le tocan, con cuántos de sus líderes ya la tienen. view: lo que ve el pedagogo.
  // También las de coordinadores (target 'coordinators'): al coordinador, la suya si la registra él
  // mismo; a la pedagoga, las que le repartieron, aunque tenga «Solo Visitas».
  async mineList(me: FieldUser) {
    const view: FieldView = me.role === 'pedagogo' ? await this.fieldViewFor(me.userId) : 'activities';
    const forCoordinators = await this.mineCoordinatorList(me);
    const forLeaders = view === 'visits' ? [] : await this.mineLeaderList(me);
    return { view, activities: [...forCoordinators, ...forLeaders] };
  }

  private async mineCoordinatorList(me: FieldUser) {
    if (me.role === 'coordinator') {
      const rows = await this.q(
        `SELECT a.id, a.name, a.description, a.deadline, ${NAME('p')} AS "myName",
                d.id AS "deliveryId", d."deliveredByName", d."deliveredByRole", d."deliveredByCedula", d."deliveredAt", d.note
           FROM activities a
           JOIN coordinators c ON c."personCedula" = $1
           LEFT JOIN persons p ON p.cedula = c."personCedula"
           LEFT JOIN activity_deliveries d ON d."activityId" = a.id AND d."leaderCedula" = $1
          WHERE a.open AND a.target = 'coordinators' AND a."forCoordinators"
            AND (a."coordinatorCedulas" IS NULL OR $1 = ANY(a."coordinatorCedulas"))
          ORDER BY a."createdAt" DESC, a.id DESC`,
        [me.cedula],
      );
      return rows.map((r) => {
        const byMe = !!r.deliveryId && r.deliveredByCedula === me.cedula && r.deliveredByRole === me.role;
        return {
          id: r.id,
          name: r.name,
          description: r.description,
          deadline: r.deadline,
          target: 'coordinators' as const,
          total: 1,
          delivered: r.deliveryId ? 1 : 0,
          mine: byMe ? 1 : 0,
          pct: r.deliveryId ? 100 : 0,
          // Él es quien la recibe (en el celular, la fila de la entrega)
          me: { cedula: me.cedula, name: r.myName ?? null },
          // La suya: quién la registró (la nota solo si fue él)
          delivery: r.deliveryId
            ? { id: r.deliveryId, byMe, byName: r.deliveredByName, byRole: r.deliveredByRole, at: r.deliveredAt, note: byMe ? r.note : null }
            : null,
        };
      });
    }
    const rows = await this.q(
      `SELECT a.id, a.name, a.description, a.deadline,
              count(c."personCedula")::int AS total, count(d.id)::int AS delivered,
              (count(d.id) FILTER (WHERE d."deliveredByCedula" = $1 AND d."deliveredByRole" = 'pedagogo'))::int AS mine
         FROM activities a
         JOIN activity_handouts h ON h."activityId" = a.id AND h."pedagogoCedula" = $1
         JOIN coordinators c ON c."personCedula" = h."coordinatorCedula"
         LEFT JOIN activity_deliveries d ON d."activityId" = a.id AND d."leaderCedula" = c."personCedula"
        WHERE a.open AND a.target = 'coordinators' AND (a."coordinatorCedulas" IS NULL OR c."personCedula" = ANY(a."coordinatorCedulas"))
        GROUP BY a.id
        ORDER BY a."createdAt" DESC, a.id DESC`,
      [me.cedula],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      deadline: r.deadline,
      target: 'coordinators' as const,
      total: r.total,
      delivered: r.delivered,
      mine: r.mine,
      pct: pct(r.delivered, r.total),
    }));
  }

  private async mineLeaderList(me: FieldUser) {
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
        WHERE a.open AND a.target <> 'coordinators' AND ${me.role === 'coordinator' ? 'a."forCoordinators"' : 'a."forPedagogos"'}
        GROUP BY a.id
        ORDER BY a."createdAt" DESC, a.id DESC`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      deadline: r.deadline,
      target: 'leaders' as const,
      total: r.total,
      delivered: r.delivered,
      mine: r.mine,
      pct: pct(r.delivered, r.total),
    }));
  }

  // Una abierta que le toca (si no, el porqué)
  private async openFor(me: FieldUser, id: number): Promise<Activity> {
    const a = Number.isInteger(id) && id > 0 ? await this.activities.findOneBy({ id }) : null;
    if (!a) throw new NotFoundException('Esa actividad ya no existe');
    if (!a.open) throw new BadRequestException('Esta actividad ya se cerró');
    if (targetOf(a) === 'coordinators') {
      // La suya, si la registra él mismo; a la pedagoga, si le repartieron alguno (aunque tenga «Solo Visitas»)
      if (me.role === 'coordinator') {
        if (!a.forCoordinators) throw new ForbiddenException('Esta actividad no es para ti');
      } else {
        const [h] = await this.q(`SELECT 1 FROM activity_handouts WHERE "activityId" = $1 AND "pedagogoCedula" = $2 LIMIT 1`, [a.id, me.cedula]);
        if (!h) throw new ForbiddenException('Esta actividad no es para ti');
      }
      return a;
    }
    if (me.role === 'coordinator' ? !a.forCoordinators : !a.forPedagogos) throw new ForbiddenException('Esta actividad no es para ti');
    if (me.role === 'pedagogo' && (await this.fieldViewFor(me.userId)) === 'visits') throw new ForbiddenException('El admin no te tiene habilitadas las actividades');
    return a;
  }

  // Lo que se dice si no es suyo
  private notYours(a: Activity) {
    return new ForbiddenException(
      targetOf(a) === 'coordinators' ? 'Este coordinador no está entre los tuyos para esta actividad' : 'Este líder no está entre los tuyos para esta actividad',
    );
  }

  // ¿Este líder es suyo y le toca esta actividad? En las de coordinadores: ¿es él mismo, o se lo repartieron a la pedagoga?
  private async myLeader(me: FieldUser, a: Activity, cedula: string): Promise<Recipient | null> {
    if (targetOf(a) === 'coordinators') {
      if (me.role === 'coordinator') return cedula === me.cedula ? this.coordinatorIn(a, cedula) : null;
      const [h] = await this.q(`SELECT 1 FROM activity_handouts WHERE "activityId" = $1 AND "coordinatorCedula" = $2 AND "pedagogoCedula" = $3`, [
        a.id,
        cedula,
        me.cedula,
      ]);
      return h ? this.coordinatorIn(a, cedula) : null;
    }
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
    if (targetOf(a) === 'coordinators') return this.mineCoordinators(me, a, offset);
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
      activity: { id: a.id, name: a.name, description: a.description, deadline: a.deadline, target: 'leaders' as const },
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

  // Los coordinadores de una actividad para coordinadores: al coordinador, él mismo; a la pedagoga, los
  // que le repartieron. Con las mismas columnas que los líderes (el «líder» es el coordinador).
  private async mineCoordinators(me: FieldUser, a: Activity, offset: number) {
    const params: unknown[] = [a.id];
    const scope = this.coordScope(a, params);
    params.push(me.cedula);
    const mine =
      me.role === 'coordinator'
        ? `c."personCedula" = $${params.length}`
        : `EXISTS (SELECT 1 FROM activity_handouts h WHERE h."activityId" = $1 AND h."coordinatorCedula" = c."personCedula" AND h."pedagogoCedula" = $${params.length})`;
    params.push(me.role, MINE_PAGE_MAX, offset);
    const n = params.length;
    const rows = await this.q(
      `SELECT c."personCedula" AS cedula, ${NAME('p')} AS name, p.neighborhood, g.name AS "groupName",
              d.id AS "deliveryId", d."deliveredByName", d."deliveredByRole", d."deliveredAt", d.note,
              (d.id IS NOT NULL AND d."deliveredByCedula" = $${n - 3} AND d."deliveredByRole" = $${n - 2}) AS "byMe",
              count(*) OVER()::int AS "all"
         FROM coordinators c
         LEFT JOIN persons p ON p.cedula = c."personCedula"
         LEFT JOIN groups g ON g.code = c."groupCode"
         LEFT JOIN activity_deliveries d ON d."activityId" = $1 AND d."leaderCedula" = c."personCedula"
        WHERE ${scope} AND ${mine}
        ORDER BY lower(${NAME('p')}) NULLS LAST, c."personCedula"
        LIMIT $${n - 1} OFFSET $${n}`,
      params,
    );
    return {
      activity: { id: a.id, name: a.name, description: a.description, deadline: a.deadline, target: 'coordinators' as const },
      total: Number(rows[0]?.all ?? 0),
      rows: rows.map((r) => ({
        cedula: r.cedula,
        name: r.name,
        neighborhood: r.neighborhood,
        groupName: r.groupName ?? null,
        coordinatorCedula: null,
        coordinatorName: null,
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
    if (!leader) throw this.notYours(a);
    const d = await this.deliveries.findOneBy({ activityId: a.id, leaderCedula: cedula as string });
    return { cedula, name: leader.name, delivery: d ? await this.deliveryView(d, me) : null };
  }

  private async deliveryView(d: ActivityDelivery, me?: Deliverer) {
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
      if (!(await this.myLeader(me, a, cedula as string))) throw this.notYours(a);
      if (d) throw this.alreadyDelivered(d, a);
    }
    return photoUploadTicket(activityPhotoKey(a.id, cedula as string, mark as string));
  }

  // Las de coordinadores se «registran»; las de líderes se «entregan»
  private alreadyDelivered(d: ActivityDelivery, a?: Pick<Activity, 'target'>) {
    const who = [d.deliveredByName, d.deliveredByRole ? `(${ROLE_TEXT[d.deliveredByRole] ?? d.deliveredByRole})` : null].filter(Boolean).join(' ');
    const verb = a && targetOf(a) === 'coordinators' ? 'registró' : 'entregó';
    return new ConflictException({
      statusCode: 409,
      message: `Ya la ${verb} ${who || 'otra persona'} el ${shortDay(d.deliveredAt)}`,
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
    return this.saveDelivery(me, null, id, input, now, async (cedula) => {
      const a = await this.openFor(me, id);
      const recipient = await this.myLeader(me, a, cedula);
      if (!recipient) throw this.notYours(a);
      return { a, recipient };
    });
  }

  // Guarda una entrega de quien sea (celular u oficina). resolve: la actividad abierta y a quién se le
  // entrega, o el porqué no (lo que no se puede, lanza el error). name: el de quien entrega (si no, el de su cédula).
  private async saveDelivery(
    by: Deliverer,
    name: string | null,
    id: number,
    input: unknown,
    now: Date,
    resolve: (cedula: string) => Promise<{ a: Activity; recipient: Recipient }>,
  ) {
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
      if (same.activityId !== id || same.leaderCedula !== cedula || same.deliveredByCedula !== by.cedula || same.deliveredByRole !== by.role)
        throw new BadRequestException('Ese id del celular ya se usó');
      return this.deliveryView(same, by);
    }

    const validKey = Number.isInteger(id) && id > 0 && isActivityPhotoKey(photoPath, id, cedula as string);
    let a: Activity;
    let recipient: Recipient;
    try {
      ({ a, recipient } = await resolve(cedula as string));
      const other = await this.deliveries.findOneBy({ activityId: a.id, leaderCedula: cedula as string });
      if (other) throw this.alreadyDelivered(other, a);
      if (!validKey) throw new BadRequestException('Falta la foto de la entrega');
      if (!(await this.photoArrived(photoPath as string))) throw new BadRequestException('La foto no alcanzó a subir. Vuelve a intentarlo.');
    } catch (err) {
      // La foto ya estaba en Amazon y no va a quedar en ninguna entrega
      if (validKey) await this.discardUnused(photoPath as string);
      throw err;
    }

    const byName = name ?? (await this.personName(by.cedula));
    const inserted: ActivityDelivery[] = await this.q(
      `INSERT INTO activity_deliveries ("clientId", "activityId", "leaderCedula", "leaderName", "coordinatorCedula", "deliveredByRole",
                                        "deliveredByCedula", "deliveredByName", note, "photoPath", "deliveredAt")
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
        WHERE EXISTS (SELECT 1 FROM activities WHERE id = $2 AND open)
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [clientId, a.id, cedula, recipient.name, recipient.coordinatorCedula, by.role, by.cedula, byName, note, photoPath, cleanDeliveredAt(o.at, now)],
    );
    if (inserted[0]) return this.deliveryView(inserted[0], by);

    // No entró: llegó dos veces a la vez, otra persona se adelantó o se cerró la actividad
    const again = await this.deliveries.findOneBy({ clientId: clientId as string });
    if (again && again.activityId === a.id && again.leaderCedula === cedula && again.deliveredByCedula === by.cedula && again.deliveredByRole === by.role)
      return this.deliveryView(again, by);
    await this.discardUnused(photoPath as string);
    const other = await this.deliveries.findOneBy({ activityId: a.id, leaderCedula: cedula as string });
    if (other) throw this.alreadyDelivered(other, a);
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
