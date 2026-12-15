import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { tenantStorage, type TenantStore } from '../tenancy/tenant-context.js';
import { schemaFor } from '../tenancy/entities.js';
import { describeDevice, type DeviceDescription } from '../auth/session-device.js';
import { hourText } from '../digitizers/activity-history.js';
import { RateLimiter } from '../digitizers/digitizer-rate.js';
import type { XlsxSheet } from '../shared/xlsx-stream.js';
import { colombiaDay } from '../digitizers/digitizer-sheets.rules.js';
import { deletionCounts, deletionDetail, countsText, inOut } from '../movements/movement-rules.js';
import {
  cleanEntry,
  DEFAULT_ALERT_FROM,
  es,
  type Fact,
  type HistoryFilters,
  isBigDownload,
  KEEP_AFTER_DELETE_DAYS,
  KIND_TEXT,
  roleLabel,
  type SensitiveInput,
  type SensitiveKind,
} from './sensitive-rules.js';
import { likePattern, searchWords } from '../people/person-search.js';

const HOUR = 3_600_000;
const PAGE = 50;
const EXPORT_PART = 5000;
const EXPORT_MAX = 100_000;
// Avisos de descarga (los manda la pantalla): nadie descarga 30 archivos por minuto a mano. Sin tope, una cuenta
// llenaba el Historial y su Excel frenaba el servidor de todas las campañas (hallazgo n.º 115)
const NOTICES_PER_ACCOUNT = { max: 30, windowMs: 60_000 };
const NOTICES_PER_CAMPAIGN = { max: 600, windowMs: 60_000 };
const PURGE_PART = 5000;
const PURGE_LOCK = 724_392;
const NAME_TTL = 10 * 60_000;
// El mismo clic dos veces seguidas (o la vista previa que vuelve a avisar): una sola fila
const SAME_EXPORT_MS = 20_000;
const BIG_FROM_PLATFORM = 1000;

type StoreUser = NonNullable<TenantStore['user']>;
export type Actor = { username: string | null; name: string | null; role: string | null; bySuperAdmin: boolean };

export interface RecordContext {
  campaignId?: number;
  user?: StoreUser;
  // El Super Admin desde su panel (sin campaña en la petición): su usuario y su equipo
  superadmin?: { username: string; device?: DeviceDescription };
}

export interface HistoryEntry {
  id: number;
  at: string;
  kind: SensitiveKind;
  title: string;
  actorUsername: string | null;
  actorName: string | null;
  actorRole: string | null;
  device: { device: string | null; os: string | null; browser: string | null };
  people: number | null;
  hasPhone: boolean;
  hasAddress: boolean;
  hasPasswords: boolean;
  tags: string[];
  facts: Fact[];
  fileName: string | null;
  campaignId?: number;
  campaignName?: string | null;
  bySuperAdmin?: boolean;
}

type Row = {
  id: string;
  at: Date;
  kind: SensitiveKind;
  title: string;
  actorUsername: string | null;
  actorName: string | null;
  actorRole: string | null;
  device: string | null;
  os: string | null;
  browser: string | null;
  people: number | null;
  hasPhone: boolean;
  hasAddress: boolean;
  hasPasswords: boolean;
  tags: string[];
  facts: Fact[];
  fileName: string | null;
  campaignId: number;
  campaignName: string | null;
  bySuperAdmin: boolean;
};

const COLUMNS = `id, at, kind, title, "actorUsername", "actorName", "actorRole", device, os, browser, people, "hasPhone", "hasAddress",
  "hasPasswords", tags, facts, "fileName", "campaignId", "campaignName", "bySuperAdmin"`;

// "Computador con Windows · Chrome", "iPhone · Safari"
export function deviceText(d: { device: string | null; os: string | null; browser: string | null }): string {
  if (!d.device) return '';
  const what =
    d.device === 'phone'
      ? d.os === 'iPhone'
        ? 'iPhone'
        : `Celular${d.os ? ` ${d.os}` : ''}`
      : d.device === 'tablet'
        ? d.os === 'iPad'
          ? 'iPad'
          : `Tableta${d.os ? ` ${d.os}` : ''}`
        : `Computador${d.os ? ` con ${d.os}` : ''}`;
  return d.browser ? `${what} · ${d.browser}` : what;
}

const likeText = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// El historial de lo delicado (ver sensitive-rules.ts y ADR 0012). Anotar nunca frena la acción de
// la persona: si falla, queda en el registro del servidor y ya.
@Injectable()
export class SensitiveLogService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Historial');
  private readonly names = new Map<string, { name: string; at: number }>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly main: DataSource,
    private readonly tenancy: TenancyService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.purge(), HOUR);
    this.timer.unref?.();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---- Quién ----

  private async actorOf(campaignId: number, ctx: RecordContext): Promise<Actor> {
    if (ctx.superadmin) return { username: ctx.superadmin.username, name: ctx.superadmin.username, role: 'superadmin', bySuperAdmin: true };
    const user = ctx.user;
    if (!user?.username) return { username: null, name: null, role: null, bySuperAdmin: false };
    // El Super Admin dando soporte: lo hizo él, no el Admin (y el Admin no lo ve)
    if (user.impersonatedBy) return { username: user.impersonatedBy, name: user.impersonatedBy, role: 'superadmin', bySuperAdmin: true };
    return { username: user.username, name: await this.nameOf(campaignId, user.username), role: user.role ?? null, bySuperAdmin: false };
  }

  private async nameOf(campaignId: number, username: string): Promise<string> {
    const key = `${campaignId}|${username}`;
    const hit = this.names.get(key);
    if (hit && Date.now() - hit.at < NAME_TTL) return hit.name;
    let name = username;
    try {
      const [row] = (await this.main.query(
        `SELECT trim(concat_ws(' ', p."firstName", p."lastName")) AS name
           FROM ${schemaFor(campaignId)}.users u LEFT JOIN ${schemaFor(campaignId)}.persons p ON p.cedula = u."personCedula"
          WHERE u.username = $1`,
        [username],
      )) as Array<{ name: string | null }>;
      if (row?.name) name = row.name;
    } catch {
      // sin el nombre, queda el usuario
    }
    this.names.set(key, { name, at: Date.now() });
    return name;
  }

  // Nombres (nunca cédulas) de unas personas de la campaña: los primeros `limit` y cuántas son
  async peopleNames(campaignId: number, cedulas: unknown, limit = 3): Promise<{ names: string[]; total: number }> {
    const list = [...new Set((Array.isArray(cedulas) ? cedulas : [cedulas]).map((c) => String(c ?? '').trim()).filter(Boolean))];
    if (list.length === 0) return { names: [], total: 0 };
    const rows = (await this.main
      .query(
        `SELECT trim(concat_ws(' ', "firstName", "lastName")) AS name FROM ${schemaFor(campaignId)}.persons WHERE cedula = ANY($1::text[]) LIMIT $2`,
        [list.slice(0, 200), limit],
      )
      .catch(() => [])) as Array<{ name: string }>;
    return { names: rows.map((r) => r.name).filter(Boolean), total: list.length };
  }

  // Nombre y rol de unas cuentas (para «Le cambió la clave a Ana Torres (Coordinador)»)
  async accountsOf(campaignId: number, cedulas: unknown, limit = 3): Promise<{ people: Array<{ name: string; role: string | null }>; total: number }> {
    const list = [...new Set((Array.isArray(cedulas) ? cedulas : [cedulas]).map((c) => String(c ?? '').trim()).filter(Boolean))];
    if (list.length === 0) return { people: [], total: 0 };
    const rows = (await this.main
      .query(
        `SELECT trim(concat_ws(' ', p."firstName", p."lastName")) AS name, u.role
           FROM ${schemaFor(campaignId)}.persons p LEFT JOIN ${schemaFor(campaignId)}.users u ON u."personCedula" = p.cedula
          WHERE p.cedula = ANY($1::text[]) LIMIT $2`,
        [list.slice(0, 200), limit],
      )
      .catch(() => [])) as Array<{ name: string; role: string | null }>;
    return { people: rows.filter((r) => r.name), total: list.length };
  }

  // Consulta de solo lectura en el schema de la campaña (para lo de antes de un cambio)
  tenantQuery<T = Record<string, unknown>>(campaignId: number, sql: (schema: string) => string, params: unknown[] = []): Promise<T[]> {
    return this.main.query(sql(schemaFor(campaignId)), params).catch(() => []) as Promise<T[]>;
  }

  // ---- Escribir ----

  async record(input: SensitiveInput | null | undefined, ctx: RecordContext = {}): Promise<number | null> {
    if (!input) return null;
    const store = tenantStorage.getStore();
    const campaignId = ctx.campaignId ?? store?.campaignId;
    if (!campaignId) return null;
    try {
      const entry = cleanEntry(input);
      if (!entry) return null;
      const full = { ...ctx, user: ctx.user ?? store?.user };
      const actor = await this.actorOf(campaignId, full);
      const device = ctx.superadmin?.device ?? full.user?.device ?? null;
      const [row] = (await this.main.query(
        `INSERT INTO public.sensitive_log ("campaignId", "campaignName", at, kind, title, "actorUsername", "actorName", "actorRole", "bySuperAdmin",
                device, os, browser, people, "hasPhone", "hasAddress", "hasPasswords", tags, facts, "fileName")
         VALUES ($1, $2, now(), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17::jsonb, $18)
         RETURNING id`,
        [
          campaignId,
          this.tenancy.findCampaign(campaignId)?.name?.slice(0, 160) ?? null,
          entry.kind,
          entry.title,
          actor.username?.slice(0, 120) ?? null,
          actor.name?.slice(0, 160) ?? null,
          actor.role?.slice(0, 30) ?? null,
          actor.bySuperAdmin,
          device?.device ?? null,
          device?.os ?? null,
          device?.browser ?? null,
          entry.people,
          entry.hasPhone,
          entry.hasAddress,
          entry.hasPasswords,
          JSON.stringify(entry.tags),
          JSON.stringify(entry.facts),
          entry.fileName,
        ],
      )) as Array<{ id: string }>;
      return row ? Number(row.id) : null;
    } catch (err) {
      this.logger.warn(`No se pudo anotar «${String(input.title).slice(0, 80)}» en la campaña ${campaignId}: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  // Una descarga, impresión o «Compartir» desde la vista previa: el mismo archivo de la misma
  // persona en pocos segundos cuenta una sola vez
  // El freno de los avisos de descarga (en la memoria de cada servidor, como el de digitar)
  private readonly notices = new RateLimiter();

  async recordExport(entry: SensitiveInput, ctx: RecordContext = {}): Promise<boolean> {
    const store = tenantStorage.getStore();
    const campaignId = ctx.campaignId ?? store?.campaignId;
    const user = ctx.user ?? store?.user;
    if (!campaignId || !user?.username) return false;
    // Pasado el tope no se anota más por un minuto; queda una sola fila que lo dice, para que el Admin lo vea
    const mine = this.notices.hit(`${campaignId}|${user.username}`, NOTICES_PER_ACCOUNT);
    const all = mine.ok ? this.notices.hit(`${campaignId}|*`, NOTICES_PER_CAMPAIGN) : mine;
    if (!all.ok) {
      if (all.firstBlock)
        await this.record(
          { kind: 'descarga', title: 'Muchos avisos de descarga seguidos: se dejaron de anotar por un minuto', tags: ['Frenado'] },
          { campaignId, user },
        );
      return false;
    }
    const actor = await this.actorOf(campaignId, { user });
    const [dup] = (await this.main
      .query(
        `SELECT 1 FROM public.sensitive_log
          WHERE "campaignId" = $1 AND kind = 'descarga' AND "actorUsername" = $2 AND title = $3 AND "fileName" IS NOT DISTINCT FROM $4
            AND at > now() - ($5::int * interval '1 millisecond') LIMIT 1`,
        [campaignId, actor.username, String(entry.title).slice(0, 200), entry.fileName ?? null, SAME_EXPORT_MS],
      )
      .catch(() => [])) as unknown[];
    if (dup) return false;
    return (await this.record(entry, { campaignId, user })) !== null;
  }

  // Un borrado con respaldo antes (ver BackupBeforeInterceptor)
  async recordDeletion(campaignId: number, reason: string, response: unknown, req: { body?: unknown; file?: { originalname?: string }; user?: unknown }) {
    const counts = deletionCounts(reason, response);
    const { removed } = inOut(counts);
    const detail = deletionDetail(req.body);
    const text = countsText(counts, 'borrado');
    await this.record(
      {
        kind: 'borrado',
        title: reason,
        people: removed || null,
        tags: [text !== 'Sin cambios en los registros' ? text : null, detail, 'Quedó un respaldo'],
        facts: [
          ['Qué', reason],
          ['Cuánto', text],
          ['Motivo', detail?.replace(/^Motivo: /, '')],
          ['Archivo', req.file?.originalname ?? null],
          ['Respaldo', 'Se guardó un respaldo antes de borrar. El Super Admin lo puede restaurar.'],
        ],
        fileName: req.file?.originalname ?? null,
      },
      { campaignId, user: userOf(req.user) },
    );
  }

  // ---- Leer ----

  private where(f: HistoryFilters, scope: { campaignId: number } | 'platform', params: unknown[]): string {
    const parts: string[] = [];
    const add = (sql: string, ...values: unknown[]) => {
      let out = sql;
      for (const v of values) {
        params.push(v);
        out = out.replace('?', `$${params.length}`);
      }
      parts.push(out);
    };
    if (scope === 'platform') {
      if (f.campaignId) add(`"campaignId" = ?`, f.campaignId);
      if (f.big) add(`kind = 'descarga' AND people > ? AND ("hasPhone" OR "hasAddress")`, BIG_FROM_PLATFORM);
    } else {
      add(`"campaignId" = ?`, scope.campaignId);
      // Lo del Super Admin no le sale al Admin (decidido el 14 nov 2026)
      parts.push(`NOT "bySuperAdmin"`);
    }
    if (f.kind) add(`kind = ?`, f.kind);
    if (f.who) add(`"actorUsername" = ?`, f.who);
    if (f.from) add(`at >= (?::date::timestamp AT TIME ZONE 'America/Bogota')`, f.from);
    if (f.to) add(`at < ((?::date + 1)::timestamp AT TIME ZONE 'America/Bogota')`, f.to);
    // Palabra por palabra, sin tildes, en el título, quién, el archivo y las marcas (ver person-search.ts)
    for (const word of searchWords(f.q))
      add(`public.eve_norm(concat_ws(' ', title, "actorName", "fileName", tags::text)) LIKE ?`, likePattern(word));
    if (f.before) add(`id < ?`, f.before);
    return parts.length ? `WHERE ${parts.join(' AND ')}` : '';
  }

  private toEntry(r: Row, platform: boolean): HistoryEntry {
    return {
      id: Number(r.id),
      at: new Date(r.at).toISOString(),
      kind: r.kind,
      title: r.title,
      actorUsername: r.actorUsername,
      actorName: r.actorName,
      actorRole: r.actorRole,
      device: { device: r.device, os: r.os, browser: r.browser },
      people: r.people,
      hasPhone: r.hasPhone,
      hasAddress: r.hasAddress,
      hasPasswords: r.hasPasswords,
      tags: Array.isArray(r.tags) ? r.tags : [],
      facts: Array.isArray(r.facts) ? r.facts : [],
      fileName: r.fileName,
      ...(platform ? { campaignId: r.campaignId, campaignName: r.campaignName, bySuperAdmin: r.bySuperAdmin } : {}),
    };
  }

  async page(f: HistoryFilters, scope: { campaignId: number } | 'platform'): Promise<{ entries: HistoryEntry[]; next: number | null }> {
    const params: unknown[] = [];
    const where = this.where(f, scope, params);
    params.push(PAGE + 1);
    const rows = (await this.main.query(`SELECT ${COLUMNS} FROM public.sensitive_log ${where} ORDER BY id DESC LIMIT $${params.length}`, params)) as Row[];
    const more = rows.length > PAGE;
    const shown = rows.slice(0, PAGE);
    return { entries: shown.map((r) => this.toEntry(r, scope === 'platform')), next: more ? Number(shown[shown.length - 1].id) : null };
  }

  // Lo de arriba: los últimos 7 días
  async summary(scope: { campaignId: number } | 'platform') {
    const params: unknown[] = scope === 'platform' ? [] : [scope.campaignId];
    const filter = scope === 'platform' ? '' : `AND "campaignId" = $1 AND NOT "bySuperAdmin"`;
    const rows = (await this.main.query(
      `SELECT kind, count(*)::int AS n, count(*) FILTER (WHERE "hasPhone" OR "hasAddress")::int AS contact,
              coalesce(sum(people), 0)::bigint AS people, count(DISTINCT "campaignId")::int AS campaigns,
              count(*) FILTER (WHERE kind = 'descarga' AND people > ${BIG_FROM_PLATFORM} AND ("hasPhone" OR "hasAddress"))::int AS big,
              count(DISTINCT "campaignId") FILTER (WHERE kind = 'descarga' AND people > ${BIG_FROM_PLATFORM} AND ("hasPhone" OR "hasAddress"))::int AS "bigCampaigns"
         FROM public.sensitive_log WHERE at > now() - interval '7 days' ${filter} GROUP BY kind`,
      params,
    )) as Array<{ kind: SensitiveKind; n: number; contact: number; people: string | number; campaigns: number; big: number; bigCampaigns: number }>;
    const out: Record<string, { count: number; contact: number; people: number; campaigns: number; big: number; bigCampaigns: number }> = {};
    for (const k of Object.keys(KIND_TEXT)) out[k] = { count: 0, contact: 0, people: 0, campaigns: 0, big: 0, bigCampaigns: 0 };
    // La suma va en bigint: con lo que reporta la vista previa ya no se desborda y la pantalla no falla (hallazgo n.º 109)
    for (const r of rows)
      out[r.kind] = { count: r.n, contact: r.contact, people: Number(r.people) || 0, campaigns: r.campaigns, big: r.big, bigCampaigns: r.bigCampaigns };
    return out;
  }

  // Para «Quién»: los que aparecen en el historial de la campaña (sin el Super Admin)
  async actors(campaignId: number): Promise<Array<{ username: string; name: string; role: string | null }>> {
    const rows = (await this.main.query(
      `SELECT DISTINCT ON ("actorUsername") "actorUsername" AS username, "actorName" AS name, "actorRole" AS role
         FROM public.sensitive_log WHERE "campaignId" = $1 AND NOT "bySuperAdmin" AND "actorUsername" IS NOT NULL
        ORDER BY "actorUsername", id DESC LIMIT 300`,
      [campaignId],
    )) as Array<{ username: string; name: string | null; role: string | null }>;
    return rows.map((r) => ({ username: r.username, name: r.name ?? r.username, role: r.role })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  // Para el Super Admin: las campañas que tienen historial (también las ya borradas)
  async campaigns(): Promise<Array<{ id: number; name: string; deleted: boolean }>> {
    const rows = (await this.main.query(
      `SELECT DISTINCT ON ("campaignId") "campaignId" AS id, "campaignName" AS name, "purgeAfter" IS NOT NULL AS deleted
         FROM public.sensitive_log ORDER BY "campaignId", id DESC`,
    )) as Array<{ id: number; name: string | null; deleted: boolean }>;
    return rows
      .map((r) => ({ id: r.id, name: this.tenancy.findCampaign(r.id)?.name ?? r.name ?? `Campaña ${r.id}`, deleted: r.deleted }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  // ---- El aviso de descargas grandes (Inicio del Admin) ----

  private async alertFrom(campaignId: number): Promise<number> {
    const [row] = await this.tenantQuery<{ n: number | null }>(campaignId, (s) => `SELECT "bigDownloadAlert" AS n FROM ${s}.system_settings WHERE id = 1`);
    return typeof row?.n === 'number' ? row.n : DEFAULT_ALERT_FROM;
  }

  // Los más viejos sin ver primero (hasta 5) y cuántos más quedan. «Entendido» guarda el mayor que se mostró: así
  // nunca da por visto uno que no salió (antes salían los 5 más nuevos, y con 5 avisos nuevos de cualquier cuenta
  // un aviso grande viejo se daba por visto sin que el Admin lo viera, hallazgo n.º 114)
  async alerts(campaignId: number, username: string): Promise<{ from: number; alerts: HistoryEntry[]; more: number }> {
    const from = await this.alertFrom(campaignId);
    if (from <= 0) return { from, alerts: [], more: 0 };
    const where = `l."campaignId" = $1 AND l.kind = 'descarga' AND NOT l."bySuperAdmin" AND l."actorUsername" IS DISTINCT FROM $2
          AND l.people > $3 AND (l."hasPhone" OR l."hasAddress") AND l.at > now() - interval '30 days'
          AND l.id > coalesce((SELECT "lastId" FROM public.sensitive_alert_seen s WHERE s."campaignId" = $1 AND s.username = $2), 0)`;
    const params = [campaignId, username, from];
    const rows = (await this.main.query(`SELECT ${COLUMNS} FROM public.sensitive_log l WHERE ${where} ORDER BY l.id ASC LIMIT 5`, params)) as Row[];
    const [total] = (await this.main.query(`SELECT count(*)::int AS n FROM public.sensitive_log l WHERE ${where}`, params)) as Array<{ n: number }>;
    const alerts = rows
      .map((r) => this.toEntry(r, false))
      .filter((e) => isBigDownload(e, from))
      .reverse();
    return { from, alerts, more: Math.max(0, (total?.n ?? rows.length) - rows.length) };
  }

  async seen(campaignId: number, username: string, upTo: unknown): Promise<void> {
    const id = Number(upTo);
    if (!Number.isInteger(id) || id <= 0) return;
    await this.main.query(
      `INSERT INTO public.sensitive_alert_seen ("campaignId", username, "lastId") VALUES ($1, $2, $3)
       ON CONFLICT ("campaignId", username) DO UPDATE SET "lastId" = GREATEST(public.sensitive_alert_seen."lastId", EXCLUDED."lastId")`,
      [campaignId, username.slice(0, 120), id],
    );
  }

  // ---- El Excel (por partes) ----

  // El nombre del archivo, con las fechas del filtro
  excelName(f: HistoryFilters): string {
    const when = f.from || f.to ? `-${f.from ?? 'inicio'}-a-${f.to ?? 'hoy'}` : `-${colombiaDay(new Date())}`;
    return `historial${when}.xlsx`;
  }

  // La hoja del Historial, hasta EXPORT_MAX filas, de a EXPORT_PART: sale por partes (shared/xlsx-stream.ts) y el
  // servidor sigue atendiendo a las demás campañas mientras se arma (antes se armaba entera en la memoria, n.º 115)
  excelSheet(f: HistoryFilters, scope: { campaignId: number } | 'platform'): XlsxSheet {
    const platform = scope === 'platform';
    const titles = ['Fecha', 'Hora', ...(platform ? ['Campaña'] : []), 'Quién', 'Rol', 'Tipo', 'Qué', 'Cuántos', 'Con celular o dirección', 'Detalle', 'Equipo'];
    const parts = async function* (self: SensitiveLogService) {
      let before = f.before;
      let total = 0;
      while (total < EXPORT_MAX) {
        const params: unknown[] = [];
        const where = self.where({ ...f, before }, scope, params);
        params.push(Math.min(EXPORT_PART, EXPORT_MAX - total));
        const limit = '$' + String(params.length);
        const part = (await self.main.query(`SELECT ${COLUMNS} FROM public.sensitive_log ${where} ORDER BY id DESC LIMIT ${limit}`, params)) as Row[];
        yield part.map((r) => ({
          Fecha: colombiaDay(new Date(r.at)),
          Hora: hourText(r.at),
          ...(platform ? { Campaña: self.tenancy.findCampaign(r.campaignId)?.name ?? r.campaignName ?? '' } : {}),
          Quién: r.actorName ?? r.actorUsername ?? '',
          Rol: roleLabel(r.actorRole),
          Tipo: KIND_TEXT[r.kind] ?? r.kind,
          Qué: r.title,
          Cuántos: r.people ?? '',
          'Con celular o dirección': r.hasPhone || r.hasAddress ? 'Sí' : '',
          Detalle: (Array.isArray(r.facts) ? r.facts : []).map((x) => `${x.k}: ${x.v}`).join(' · '),
          Equipo: deviceText(r),
        }));
        total += part.length;
        if (part.length < EXPORT_PART) break;
        before = Number(part[part.length - 1].id);
      }
    };
    return { name: 'Historial', columns: titles.map((title) => ({ title })), rows: parts(this), empty: 'No hay nada en esas fechas' };
  }

  // ---- Cuánto se guarda: mientras exista la campaña y un año más ----

  async campaignDeleted(campaignId: number): Promise<void> {
    await this.main
      .query(
        `UPDATE public.sensitive_log SET "purgeAfter" = now() + ($2::int * interval '1 day') WHERE "campaignId" = $1 AND "purgeAfter" IS NULL`,
        [campaignId, KEEP_AFTER_DELETE_DAYS],
      )
      .catch((err) => this.logger.warn(`No se marcó el historial de la campaña ${campaignId}: ${err instanceof Error ? err.message : String(err)}`));
    await this.main.query(`DELETE FROM public.sensitive_alert_seen WHERE "campaignId" = $1`, [campaignId]).catch(() => undefined);
  }

  // Cada hora: lo que ya cumplió el año después de borrada su campaña, por partes. Con candado,
  // para que dos servidores no lo hagan a la vez.
  async purge(): Promise<number> {
    let total = 0;
    try {
      await this.main.transaction(async (m) => {
        const [lock] = (await m.query(`SELECT pg_try_advisory_xact_lock($1) AS ok`, [PURGE_LOCK])) as Array<{ ok: boolean }>;
        if (!lock?.ok) return;
        for (;;) {
          const gone = (await m.query(
            `DELETE FROM public.sensitive_log WHERE id IN (SELECT id FROM public.sensitive_log WHERE "purgeAfter" < now() LIMIT $1) RETURNING id`,
            [PURGE_PART],
          )) as unknown[];
          const n = Array.isArray(gone[0]) ? (gone[0] as unknown[]).length : gone.length;
          total += n;
          if (n < PURGE_PART) break;
        }
      });
    } catch (err) {
      this.logger.warn(`No se pudo limpiar el historial: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (total) this.logger.log(`Historial: se borraron ${es(total)} filas de campañas borradas hace más de un año`);
    return total;
  }

  // Para las pruebas y el Super Admin: el equipo de una petición sin campaña
  static deviceOf(userAgent: unknown): DeviceDescription {
    return describeDevice(userAgent);
  }
}

// El usuario de la petición (req.user de Nest) en la forma del contexto
export function userOf(user: unknown): StoreUser | undefined {
  const u = user as { username?: unknown; role?: unknown; impersonatedBy?: unknown } | undefined;
  if (!u || typeof u.username !== 'string') return undefined;
  const store = tenantStorage.getStore()?.user;
  return {
    username: u.username,
    role: typeof u.role === 'string' ? u.role : '',
    ...(typeof u.impersonatedBy === 'string' && u.impersonatedBy ? { impersonatedBy: u.impersonatedBy } : {}),
    ...(store?.device ? { device: store.device } : {}),
  };
}
