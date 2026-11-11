import { Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { schemaFor } from '../tenancy/entities.js';
import { errorText } from '../backups/backup-format.js';
import { dayText, hourText, isoDayText, workbook } from '../digitizers/activity-history.js';
import type { MovementKind } from './movement.entities.js';
import {
  activityLines,
  cleanCounts,
  cleanDay,
  cleanMonth,
  colombiaDay,
  countsText,
  type Counts,
  deletionCounts,
  deletionDetail,
  type EntryHow,
  type EntryWhat,
  inOut,
  monthRange,
  optionalDay,
  ROLE_TEXT,
  UPLOAD_TITLE,
  uploadCounts,
  type UploadWhat,
} from './movement-rules.js';

const HOUR = 3_600_000;
const MOVEMENTS_LOCK = 724_391;
// Después de lo uno por uno, el total del día se vuelve a medir a lo más cada 10 minutos
const TOTALS_EVERY = 10 * 60_000;
const ACTOR_TTL = 10 * 60_000;
const EXPORT_PART = 5000;

export type Actor = { name: string; role: string | null };
type RequestUser = { username?: string; role?: string; personCedula?: string | null; impersonatedBy?: string | null } | undefined;

export const KIND_TEXT: Record<MovementKind, string> = {
  carga: 'Carga de Excel',
  borrado: 'Borrado',
  integracion: 'Integración',
  restauracion: 'Restauración',
};

type MovementInput = {
  kind: MovementKind;
  title: string;
  actor?: Actor | null;
  fileName?: string | null;
  counts: Record<string, unknown>;
  detail?: string | null;
  at?: Date;
};

const cut = (s: string | null | undefined, max: number) => (s ? String(s).replace(/\s+/g, ' ').trim().slice(0, max) || null : null);

// «Movimientos» de cada campaña (lo ve solo el Super Admin, ver ADR 0010):
// - lo que se hace de una vez (cargas, borrados, integraciones, restauraciones);
// - lo uno por uno, sumado por día y persona;
// - cuántos había al cierre de cada día.
// Si anotar algo falla, la acción de la persona sigue igual: esto nunca la frena.
@Injectable()
export class MovementsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Movimientos');
  private readonly started = new Set<number>();
  private readonly rebuilt = new Set<number>();
  private readonly lastTotals = new Map<number, number>();
  private readonly actors = new Map<string, { actor: Actor; at: number }>();
  private timers: NodeJS.Timeout[] = [];
  private ticking = false;

  constructor(
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
  ) {}

  // ---- Al arrancar y cada hora ----

  async onApplicationBootstrap() {
    // Desde hoy se registra: lo de antes se reconstruye con la fecha de registro
    try {
      await this.tenancy.refreshCampaigns();
      for (const c of this.tenancy.listCampaigns()) await this.ensureStart(c.id);
    } catch (err) {
      this.logger.warn(`No se pudo anotar desde cuándo se registra: ${errorText(err)}`);
    }
    if (process.env.MOVEMENTS_AUTO === 'false') return;
    this.timers.push(setTimeout(() => void this.tick(), 3 * 60_000).unref());
    this.timers.push(setInterval(() => void this.tick(), HOUR).unref());
  }

  onApplicationShutdown() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  // Cuántos hay en cada campaña (el total del día) y lo de antes, si falta
  async tick(now = new Date()): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    const qr = this.main.createQueryRunner();
    try {
      await qr.connect();
      const [{ ok }] = await qr.query('SELECT pg_try_advisory_lock($1) AS ok', [MOVEMENTS_LOCK]);
      if (!ok) return;
      try {
        for (const c of this.tenancy.listCampaigns()) {
          await this.ensureStart(c.id);
          await this.refreshTotals(c.id, now);
          await this.reconstruct(c.id).catch((err) => this.logger.warn(`Reconstruir la campaña ${c.id}: ${errorText(err)}`));
        }
      } finally {
        await qr.query('SELECT pg_advisory_unlock($1)', [MOVEMENTS_LOCK]);
      }
    } catch (err) {
      this.logger.warn(`Totales del día: ${errorText(err)}`);
    } finally {
      await qr.release().catch(() => undefined);
      this.ticking = false;
    }
  }

  // Desde cuándo se registra esa campaña (la primera vez que se ve)
  async ensureStart(campaignId: number): Promise<void> {
    if (this.started.has(campaignId)) return;
    await this.main.query(
      `INSERT INTO public.campaign_movement_starts ("campaignId", since) VALUES ($1, now()) ON CONFLICT ("campaignId") DO NOTHING`,
      [campaignId],
    );
    this.started.add(campaignId);
  }

  // Una campaña recién creada empieza sin historia: si su número ya se usó antes (una que se eliminó y
  // después la secuencia volvió atrás al restaurar un respaldo), lo de aquella no se le pega
  async startFresh(campaignId: number): Promise<void> {
    await this.main.transaction(async (m) => {
      for (const table of ['campaign_movements', 'campaign_day_activity', 'campaign_day_totals', 'campaign_movement_starts'])
        await m.query(`DELETE FROM public.${table} WHERE "campaignId" = $1`, [campaignId]);
      await m.query(`INSERT INTO public.campaign_movement_starts ("campaignId", since) VALUES ($1, now())`, [campaignId]);
    });
    this.started.add(campaignId);
    this.rebuilt.delete(campaignId);
    this.lastTotals.delete(campaignId);
  }

  // ---- Quién ----

  // El de la petición en curso: «Ana Gómez» (Admin). El Super Admin dando soporte: «superadmin (como admin1)».
  async currentActor(): Promise<Actor | null> {
    const store = tenantStorage.getStore();
    if (!store?.user) return null;
    return this.actorFor(store.campaignId, store.user);
  }

  async actorFor(campaignId: number, user: RequestUser): Promise<Actor | null> {
    if (!user?.username) return null;
    const key = `${campaignId}|${user.username}|${user.impersonatedBy ?? ''}`;
    const hit = this.actors.get(key);
    if (hit && Date.now() - hit.at < ACTOR_TTL) return hit.actor;
    let name = '';
    try {
      const [row] = (await this.main.query(
        `SELECT trim(concat_ws(' ', p."firstName", p."lastName")) AS name
           FROM ${schemaFor(campaignId)}.users u LEFT JOIN ${schemaFor(campaignId)}.persons p ON p.cedula = u."personCedula"
          WHERE u.username = $1`,
        [user.username],
      )) as Array<{ name: string | null }>;
      name = row?.name ?? '';
    } catch {
      // sin el nombre, queda el usuario
    }
    const base = name || user.username;
    const actor: Actor = {
      name: cut(user.impersonatedBy ? `${user.impersonatedBy} (como ${base})` : base, 160) ?? user.username,
      role: user.impersonatedBy ? 'superadmin' : (user.role ?? null),
    };
    this.actors.set(key, { actor, at: Date.now() });
    return actor;
  }

  // ---- Escribir ----

  async record(campaignId: number | undefined, m: MovementInput): Promise<void> {
    if (!campaignId) return;
    try {
      await this.ensureStart(campaignId);
      const counts = cleanCounts(m.counts);
      const { added, removed } = inOut(counts);
      const at = m.at ?? new Date();
      const actor = m.actor === undefined ? await this.currentActor() : m.actor;
      await this.main.query(
        `INSERT INTO public.campaign_movements ("campaignId", at, day, kind, title, "actorName", "actorRole", "fileName", added, removed, counts, detail)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)`,
        [
          campaignId,
          at,
          colombiaDay(at),
          m.kind,
          cut(m.title, 200) ?? 'Movimiento',
          cut(actor?.name, 160),
          cut(actor?.role, 30),
          cut(m.fileName, 200),
          added,
          removed,
          JSON.stringify(counts),
          cut(m.detail, 300),
        ],
      );
      await this.refreshTotals(campaignId, at);
    } catch (err) {
      this.logger.warn(`No se pudo anotar «${m.title}» en la campaña ${campaignId}: ${errorText(err)}`);
    }
  }

  // Un borrado con respaldo antes (ver BackupBeforeInterceptor)
  async recordDeletion(campaignId: number, reason: string, response: unknown, req: { body?: unknown; file?: { originalname?: string }; user?: RequestUser }) {
    try {
      await this.record(campaignId, {
        kind: 'borrado',
        title: reason,
        actor: await this.actorFor(campaignId, req.user).catch(() => null),
        fileName: req.file?.originalname ?? null,
        counts: deletionCounts(reason, response),
        detail: deletionDetail(req.body),
      });
    } catch (err) {
      this.logger.warn(`No se pudo anotar «${reason}»: ${errorText(err)}`);
    }
  }

  // Una carga de Excel (ver RecordUpload)
  async recordUpload(campaignId: number, what: UploadWhat, response: unknown, req: { body?: Record<string, unknown>; file?: { originalname?: string }; user?: RequestUser }) {
    try {
      await this.record(campaignId, {
        kind: 'carga',
        title: UPLOAD_TITLE[what],
        actor: await this.actorFor(campaignId, req.user).catch(() => null),
        fileName: req.file?.originalname ?? null,
        counts: uploadCounts(what, response),
        detail: await this.uploadDetail(campaignId, what, req.body ?? {}),
      });
    } catch (err) {
      this.logger.warn(`No se pudo anotar la carga de ${what}: ${errorText(err)}`);
    }
  }

  // «Todos para el líder Carlos Ruiz» (el nombre, nunca la cédula)
  private async uploadDetail(campaignId: number, what: UploadWhat, body: Record<string, unknown>): Promise<string | null> {
    const fixed = what === 'affiliates' ? body.leaderCedula : what === 'leaders' ? body.coordinatorCedula : null;
    if (what === 'coordinators' && typeof body.groupCode === 'string' && body.groupCode) {
      const [g] = (await this.main.query(`SELECT name FROM ${schemaFor(campaignId)}.groups WHERE code = $1`, [body.groupCode]).catch(() => [])) as Array<{
        name: string;
      }>;
      return g?.name ? `Todos en el grupo ${g.name}` : null;
    }
    if (typeof fixed !== 'string' || !fixed) return null;
    const [p] = (await this.main
      .query(`SELECT trim(concat_ws(' ', "firstName", "lastName")) AS name FROM ${schemaFor(campaignId)}.persons WHERE cedula = $1`, [fixed])
      .catch(() => [])) as Array<{ name: string }>;
    if (!p?.name) return null;
    return what === 'affiliates' ? `Todos para el líder ${p.name}` : `Todos para el coordinador ${p.name}`;
  }

  // Lo uno por uno: suma 1 (o lo que sea) al día, a qué, cómo y quién
  async countEntry(what: EntryWhat, how: EntryHow, delta: { added?: number; removed?: number }, actorName?: string | null): Promise<void> {
    const campaignId = this.tenancy.currentCampaignId();
    if (!campaignId) return;
    try {
      await this.ensureStart(campaignId);
      const name = cut(actorName ?? (await this.currentActor())?.name ?? '', 160) ?? '';
      const now = new Date();
      await this.main.query(
        `INSERT INTO public.campaign_day_activity ("campaignId", day, what, how, "actorName", added, removed)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT ("campaignId", day, what, how, "actorName")
         DO UPDATE SET added = campaign_day_activity.added + EXCLUDED.added, removed = campaign_day_activity.removed + EXCLUDED.removed`,
        [campaignId, colombiaDay(now), what, how, name, Math.max(0, delta.added ?? 0), Math.max(0, delta.removed ?? 0)],
      );
      const last = this.lastTotals.get(campaignId) ?? 0;
      if (now.getTime() - last > TOTALS_EVERY) void this.refreshTotals(campaignId, now);
    } catch (err) {
      this.logger.warn(`No se pudo sumar lo uno por uno en la campaña ${campaignId}: ${errorText(err)}`);
    }
  }

  // Cuántos hay ahora: el total de hoy (el último que se mide en el día queda como el del cierre)
  async refreshTotals(campaignId: number, now = new Date()): Promise<void> {
    this.lastTotals.set(campaignId, now.getTime());
    const S = schemaFor(campaignId);
    try {
      await this.main.query(
        `INSERT INTO public.campaign_day_totals ("campaignId", day, affiliates, leaders, coordinators, reconstructed, "measuredAt")
         SELECT $1, $2::date, (SELECT count(*)::int FROM ${S}.affiliates), (SELECT count(*)::int FROM ${S}.leaders), (SELECT count(*)::int FROM ${S}.coordinators), false, now()
         ON CONFLICT ("campaignId", day) DO UPDATE
           SET affiliates = EXCLUDED.affiliates, leaders = EXCLUDED.leaders, coordinators = EXCLUDED.coordinators, reconstructed = false, "measuredAt" = EXCLUDED."measuredAt"`,
        [campaignId, colombiaDay(now)],
      );
    } catch (err) {
      // Una campaña sin tablas todavía (recién creada): se mide en la próxima vuelta
      this.logger.debug(`Totales de la campaña ${campaignId}: ${errorText(err)}`);
    }
  }

  // Cuántos hay ahora (para el antes y el después de restaurar); null si no se pudo contar
  async liveCounts(campaignId: number): Promise<{ affiliates: number; leaders: number; coordinators: number } | null> {
    const S = schemaFor(campaignId);
    try {
      const [row] = (await this.main.query(
        `SELECT (SELECT count(*)::int FROM ${S}.affiliates) AS affiliates, (SELECT count(*)::int FROM ${S}.leaders) AS leaders, (SELECT count(*)::int FROM ${S}.coordinators) AS coordinators`,
      )) as Array<{ affiliates: number; leaders: number; coordinators: number }>;
      return row ?? null;
    } catch {
      return null;
    }
  }

  // ---- Lo de antes: con la fecha de registro de lo que hay (una vez por campaña) ----

  async reconstruct(campaignId: number): Promise<void> {
    if (this.rebuilt.has(campaignId)) return;
    await this.ensureStart(campaignId);
    const S = schemaFor(campaignId);
    await this.main.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1, $2)', [MOVEMENTS_LOCK, campaignId]);
      const [start] = (await m.query(`SELECT since, "reconstructedAt" FROM public.campaign_movement_starts WHERE "campaignId" = $1`, [campaignId])) as Array<{
        since: Date;
        reconstructedAt: Date | null;
      }>;
      if (!start || start.reconstructedAt) return;
      const per = (table: string, what: EntryWhat) =>
        `SELECT '${what}' AS what, (t."registeredAt" AT TIME ZONE 'America/Bogota')::date::text AS day, left(COALESCE(t."enteredByName", ''), 160) AS actor, count(*)::int AS n
           FROM ${S}.${table} t WHERE t."registeredAt" < $1 GROUP BY 2, 3`;
      const rows = (await m.query([per('affiliates', 'affiliate'), per('leaders', 'leader'), per('coordinators', 'coordinator')].join(' UNION ALL '), [
        start.since,
      ])) as Array<{ what: EntryWhat; day: string; actor: string; n: number }>;
      if (rows.length > 0) {
        await m.query(
          `INSERT INTO public.campaign_day_activity ("campaignId", day, what, how, "actorName", added, removed)
           SELECT $1, x.d::date, x.w, 'reconstruido', x.a, x.n, 0 FROM unnest($2::text[], $3::text[], $4::text[], $5::int[]) AS x(d, w, a, n)
           ON CONFLICT ("campaignId", day, what, how, "actorName") DO UPDATE SET added = EXCLUDED.added`,
          [campaignId, rows.map((r) => r.day), rows.map((r) => r.what), rows.map((r) => r.actor), rows.map((r) => r.n)],
        );
        // El total de cada día de antes: lo que hoy tiene fecha de registro hasta ese día
        const sinceDay = colombiaDay(new Date(start.since));
        const days = [...new Set(rows.map((r) => r.day))].sort();
        const run = { affiliate: 0, leader: 0, coordinator: 0 };
        const totals: Array<{ day: string; a: number; l: number; c: number }> = [];
        for (const day of days) {
          for (const r of rows) if (r.day === day) run[r.what] += r.n;
          if (day < sinceDay) totals.push({ day, a: run.affiliate, l: run.leader, c: run.coordinator });
        }
        if (totals.length > 0)
          await m.query(
            `INSERT INTO public.campaign_day_totals ("campaignId", day, affiliates, leaders, coordinators, reconstructed, "measuredAt")
             SELECT $1, x.d::date, x.a, x.l, x.c, true, NULL FROM unnest($2::text[], $3::int[], $4::int[], $5::int[]) AS x(d, a, l, c)
             ON CONFLICT ("campaignId", day) DO NOTHING`,
            [campaignId, totals.map((t) => t.day), totals.map((t) => t.a), totals.map((t) => t.l), totals.map((t) => t.c)],
          );
      }
      await m.query(`UPDATE public.campaign_movement_starts SET "reconstructedAt" = now() WHERE "campaignId" = $1`, [campaignId]);
    });
    this.rebuilt.add(campaignId);
  }

  // ---- Leer (Super Admin) ----

  private campaignOr404(campaignId: number) {
    const campaign = this.tenancy.findCampaign(campaignId);
    if (!campaign) throw new NotFoundException('Esa campaña no existe');
    return campaign;
  }

  // Lo de hoy, al día; y lo de antes, si todavía no se había reconstruido
  private async prepare(campaignId: number, now: Date) {
    await this.ensureStart(campaignId);
    await this.reconstruct(campaignId).catch((err) => this.logger.warn(`Reconstruir la campaña ${campaignId}: ${errorText(err)}`));
    await this.refreshTotals(campaignId, now);
    const [start] = (await this.main.query(`SELECT since FROM public.campaign_movement_starts WHERE "campaignId" = $1`, [campaignId])) as Array<{ since: Date }>;
    const [first] = (await this.main.query(
      `SELECT min(d)::text AS day FROM (
         SELECT min(day) AS d FROM public.campaign_day_activity WHERE "campaignId" = $1
         UNION ALL SELECT min(day) FROM public.campaign_movements WHERE "campaignId" = $1
         UNION ALL SELECT min(day) FROM public.campaign_day_totals WHERE "campaignId" = $1) x`,
      [campaignId],
    )) as Array<{ day: string | null }>;
    return { since: start ? colombiaDay(new Date(start.since)) : colombiaDay(now), firstDay: first?.day ?? null };
  }

  // Los totales hasta antes de `to`, desde el último que había antes de `from`
  private async totalsBetween(campaignId: number, from: string, to: string) {
    return (await this.main.query(
      `SELECT day::text AS day, affiliates, leaders, coordinators, reconstructed FROM public.campaign_day_totals
        WHERE "campaignId" = $1 AND day < $3::date
          AND day >= COALESCE((SELECT max(day) FROM public.campaign_day_totals WHERE "campaignId" = $1 AND day < $2::date), $2::date)
        ORDER BY day`,
      [campaignId, from, to],
    )) as Array<{ day: string; affiliates: number; leaders: number; coordinators: number; reconstructed: boolean }>;
  }

  // El calendario de un mes: por día, lo que entró y salió por tipo, y el total al cierre
  async month(campaignId: number, monthInput: unknown, now = new Date()) {
    const campaign = this.campaignOr404(campaignId);
    const month = cleanMonth(monthInput, now);
    const { since, firstDay } = await this.prepare(campaignId, now);
    const { from, to } = monthRange(month);
    const moves = (await this.main.query(
      `SELECT day::text AS day, kind, count(*)::int AS n, sum(added)::int AS added, sum(removed)::int AS removed
         FROM public.campaign_movements WHERE "campaignId" = $1 AND day >= $2::date AND day < $3::date GROUP BY 1, 2`,
      [campaignId, from, to],
    )) as Array<{ day: string; kind: MovementKind; n: number; added: number; removed: number }>;
    const acts = (await this.main.query(
      `SELECT day::text AS day, how = 'reconstruido' AS rebuilt, sum(added)::int AS added, sum(removed)::int AS removed
         FROM public.campaign_day_activity WHERE "campaignId" = $1 AND day >= $2::date AND day < $3::date GROUP BY 1, 2`,
      [campaignId, from, to],
    )) as Array<{ day: string; rebuilt: boolean; added: number; removed: number }>;
    const totals = await this.totalsBetween(campaignId, from, to);

    type Kinds = Record<string, { n?: number; added: number; removed: number }>;
    const byDay = new Map<string, Kinds>();
    const kindsOf = (day: string) => byDay.get(day) ?? (byDay.set(day, {}), byDay.get(day)!);
    for (const r of moves) kindsOf(r.day)[r.kind] = { n: r.n, added: r.added, removed: r.removed };
    for (const r of acts) kindsOf(r.day)[r.rebuilt ? 'reconstruido' : 'digitacion'] = { added: r.added, removed: r.removed };

    const today = colombiaDay(now);
    const days: Array<{ day: string; kinds: Kinds; totals: (typeof totals)[number] | null }> = [];
    let ti = 0;
    let last: (typeof totals)[number] | null = null;
    for (let d = from; d < to && d <= today; d = nextDay(d)) {
      while (ti < totals.length && totals[ti].day <= d) last = totals[ti++];
      const kinds = byDay.get(d) ?? {};
      if (Object.keys(kinds).length > 0 || last) days.push({ day: d, kinds, totals: last });
    }
    const before = totals.length && totals[0].day < from ? totals[0] : null;
    const sum = (key: 'added' | 'removed') => days.reduce((s, d) => s + Object.values(d.kinds).reduce((t, k) => t + (k[key] ?? 0), 0), 0);
    const count = (kind: string) => days.reduce((s, d) => s + (d.kinds[kind]?.n ?? 0), 0);
    return {
      campaign: { id: campaign.id, name: campaign.name },
      month,
      today,
      since,
      firstDay,
      days,
      summary: {
        added: sum('added'),
        removed: sum('removed'),
        uploads: count('carga'),
        deletions: count('borrado'),
        integrations: count('integracion'),
        restores: count('restauracion'),
        affiliatesBefore: before?.affiliates ?? null,
        affiliatesAfter: days.length ? (days[days.length - 1].totals?.affiliates ?? null) : null,
      },
    };
  }

  // Un día: cada movimiento con su hora, lo uno por uno por persona y el total al cierre
  async day(campaignId: number, dayInput: unknown, now = new Date()) {
    const campaign = this.campaignOr404(campaignId);
    const day = cleanDay(dayInput, now);
    const { since } = await this.prepare(campaignId, now);
    const movements = (await this.main.query(
      `SELECT id, at, kind, title, "actorName", "actorRole", "fileName", added, removed, counts, detail
         FROM public.campaign_movements WHERE "campaignId" = $1 AND day = $2::date ORDER BY at, id`,
      [campaignId, day],
    )) as Array<{
      id: number;
      at: Date;
      kind: MovementKind;
      title: string;
      actorName: string | null;
      actorRole: string | null;
      fileName: string | null;
      added: number;
      removed: number;
      counts: Counts;
      detail: string | null;
    }>;
    const rows = (await this.main.query(
      `SELECT "actorName", how, what, added, removed FROM public.campaign_day_activity WHERE "campaignId" = $1 AND day = $2::date`,
      [campaignId, day],
    )) as Array<{ actorName: string; how: string; what: string; added: number; removed: number }>;
    const totals = await this.totalsBetween(campaignId, previousDay(day), nextDay(day));
    const closing = [...totals].reverse().find((t) => t.day <= day) ?? null;
    const previous = [...totals].reverse().find((t) => t.day < day) ?? null;
    const lines = activityLines(rows);
    return {
      campaign: { id: campaign.id, name: campaign.name },
      day,
      today: colombiaDay(now),
      since,
      movements: movements.map((m) => ({
        id: m.id,
        at: m.at,
        kind: m.kind,
        title: m.title,
        actorName: m.actorName,
        actorRole: m.actorRole ? (ROLE_TEXT[m.actorRole] ?? m.actorRole) : null,
        fileName: m.fileName,
        added: m.added,
        removed: m.removed,
        detail: m.detail,
        summary: countsText(m.counts ?? {}, m.kind),
      })),
      activity: lines.filter((l) => l.how !== 'reconstruido'),
      reconstructed: lines.filter((l) => l.how === 'reconstruido'),
      totals: closing,
      previousTotals: previous && previous !== closing ? previous : null,
    };
  }

  // La curva de cada día (para la gráfica): todos los días que hay, o un rango
  async totals(campaignId: number, query: Record<string, unknown> = {}, now = new Date()) {
    this.campaignOr404(campaignId);
    const from = optionalDay(query.from);
    const to = optionalDay(query.to);
    await this.prepare(campaignId, now);
    const rows = (await this.main.query(
      `SELECT day::text AS day, affiliates, leaders, coordinators, reconstructed FROM public.campaign_day_totals
        WHERE "campaignId" = $1 AND ($2::date IS NULL OR day >= $2::date) AND ($3::date IS NULL OR day <= $3::date) ORDER BY day`,
      [campaignId, from, to],
    )) as Array<{ day: string; affiliates: number; leaders: number; coordinators: number; reconstructed: boolean }>;
    return { days: rows };
  }

  // El Excel de un rango (o de todo): por día, cada movimiento y lo uno por uno
  async excel(campaignId: number, query: Record<string, unknown> = {}, now = new Date()) {
    const campaign = this.campaignOr404(campaignId);
    let from = optionalDay(query.from);
    let to = optionalDay(query.to);
    if (from && to && from > to) [from, to] = [to, from];
    await this.prepare(campaignId, now);
    const range = `"campaignId" = $1 AND ($2::date IS NULL OR day >= $2::date) AND ($3::date IS NULL OR day <= $3::date)`;
    const params = [campaignId, from, to];

    const perDayRows = (await this.main.query(
      `WITH m AS (SELECT day, sum(added) a, sum(removed) r, count(*) FILTER (WHERE kind = 'carga') up, count(*) FILTER (WHERE kind = 'borrado') del
                    FROM public.campaign_movements WHERE ${range} GROUP BY day),
            act AS (SELECT day, sum(added) a, sum(removed) r, bool_or(how = 'reconstruido') rec FROM public.campaign_day_activity WHERE ${range} GROUP BY day),
            t AS (SELECT day, affiliates, leaders, coordinators, reconstructed FROM public.campaign_day_totals WHERE ${range})
       SELECT d.day::text AS day, COALESCE(m.a, 0)::int + COALESCE(act.a, 0)::int AS added, COALESCE(m.r, 0)::int + COALESCE(act.r, 0)::int AS removed,
              COALESCE(m.up, 0)::int AS uploads, COALESCE(m.del, 0)::int AS deletions, t.affiliates, t.leaders, t.coordinators,
              COALESCE(t.reconstructed, false) OR COALESCE(act.rec, false) AS rebuilt
         FROM (SELECT day FROM m UNION SELECT day FROM act UNION SELECT day FROM t) d
         LEFT JOIN m ON m.day = d.day LEFT JOIN act ON act.day = d.day LEFT JOIN t ON t.day = d.day
        ORDER BY d.day`,
      params,
    )) as Array<Record<string, any>>;
    const perDay = perDayRows.map((r) => ({
      Día: isoDayText(r.day),
      Entraron: r.added,
      Salieron: r.removed,
      'Cargas de Excel': r.uploads,
      Borrados: r.deletions,
      'Afiliados al cierre': r.affiliates ?? '',
      'Líderes al cierre': r.leaders ?? '',
      'Coordinadores al cierre': r.coordinators ?? '',
      Reconstruido: r.rebuilt ? 'Sí' : '',
    }));

    const moves: Array<Record<string, unknown>> = [];
    for (let lastId = 0; ; ) {
      const part = (await this.main.query(
        `SELECT id, at, kind, title, "actorName", "actorRole", "fileName", added, removed, counts, detail FROM public.campaign_movements
          WHERE ${range} AND id > $4 ORDER BY id LIMIT ${EXPORT_PART}`,
        [...params, lastId],
      )) as Array<Record<string, any>>;
      for (const m of part)
        moves.push({
          Día: dayText(m.at),
          Hora: hourText(m.at),
          Tipo: KIND_TEXT[m.kind as MovementKind] ?? m.kind,
          'Qué pasó': m.title,
          Quién: [m.actorName, m.actorRole ? `(${ROLE_TEXT[m.actorRole] ?? m.actorRole})` : null].filter(Boolean).join(' '),
          Archivo: m.fileName ?? '',
          Entraron: m.added,
          Salieron: m.removed,
          Detalle: [countsText(m.counts ?? {}, m.kind), m.detail].filter(Boolean).join(' · '),
        });
      if (part.length < EXPORT_PART) break;
      lastId = part[part.length - 1].id;
    }

    const actRows = (await this.main.query(
      `SELECT day::text AS day, "actorName", how, what, added, removed FROM public.campaign_day_activity WHERE ${range} ORDER BY day, how, "actorName"`,
      params,
    )) as Array<{ day: string; actorName: string; how: string; what: string; added: number; removed: number }>;
    const oneByOne: Array<Record<string, unknown>> = [];
    const byDay = new Map<string, typeof actRows>();
    for (const r of actRows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
    for (const [day, list] of byDay)
      for (const l of activityLines(list))
        oneByOne.push({ Día: isoDayText(day), 'Qué pasó': l.text, Entraron: l.added, Salieron: l.removed, Reconstruido: l.how === 'reconstruido' ? 'Sí' : '' });

    return {
      buffer: workbook([
        { name: 'Por día', rows: perDay },
        { name: 'Movimientos', rows: moves },
        { name: 'Uno por uno', rows: oneByOne },
      ]),
      fileName: movementsFileName(campaign.name, from, to),
    };
  }
}

const shiftDay = (day: string, by: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};
export const nextDay = (day: string) => shiftDay(day, 1);
export const previousDay = (day: string) => shiftDay(day, -1);

// "movimientos-concejo-2026-2026-11-01-a-2026-11-30.xlsx"
export function movementsFileName(name: string, from: string | null, to: string | null): string {
  const slug =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'campana';
  const when = from || to ? `-${from ?? 'inicio'}-a-${to ?? 'hoy'}` : '';
  return `movimientos-${slug}${when}.xlsx`;
}
