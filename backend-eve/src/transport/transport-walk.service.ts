import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { onlyFormatChanged, distanceMeters } from '../shared/google-geocoding.util.js';
import { geocodeBatch, GEOCODE_STOP, type GeocodeTarget } from '../shared/geocode-batch.js';
import { walkMatrix, type LatLng } from '../shared/google-routes.util.js';
import { geocodeAddress } from '../shared/google-geocoding.util.js';
import { normalizeAddress } from '../scripts/normalize-address.js';
import { InMemoryJobs, Jobs, PlatformJobs } from '../jobs/platform-jobs.service.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { GOOGLE_OFF_MESSAGE, GoogleUsageService, type GooglePool } from '../google-maps/google-usage.service.js';
import { inTown, placeQueries, type PlaceToFind } from './place-search.js';
import { chunks, dayOf, hourOf, inColombia, PRECISION_TEXT, WALK_KEY_SQL, type HousePrecision } from '../google-maps/google-maps.rules.js';
import { titleCase } from './transport.rules.js';
import { CAMPAIGN_PLACES_SQL } from '../voting-places/campaign-places.js';
import { numberedParams, personSearchCondition } from '../people/person-search.js';

// Transporte › Distancia al puesto, a pie como en Google Maps (docs/contexto.md,
// punto 44). Para toda la campaña o unos coordinadores:
// 1. Ubica la casa de cada afiliado con Google y guarda qué tan exacta quedó.
//    Las que no quedaron exactas («solo la calle», «solo el barrio»…) salen en
//    «Revisa la dirección» y no se miden hasta corregirlas o ponerlas en el mapa.
// 2. Mide el camino a pie de la casa al puesto (solo con el puesto bien ubicado)
//    y lo guarda; se vuelve a medir solo si cambia la casa o el puesto.
// Antes de cada consulta a Google se aparta lo que se va a usar (lo gratis del
// mes o el tope del Super Admin, ver GoogleUsageService): si no alcanza, se
// detiene y lo que falta sigue después. Cada noche, si la campaña lo tiene
// prendido, se mide solo lo nuevo y lo que cambió.

export type WalkState = 'needs' | 'ok' | 'check' | 'no_address' | 'no_census' | 'no_place' | 'no_route' | 'pending';
export const WALK_STATES: WalkState[] = ['needs', 'ok', 'check', 'no_address', 'no_census', 'no_place', 'no_route', 'pending'];

// Por qué se detuvo (en el progreso va el número: los nuevos van siempre al final).
// Cada paso de Google dice cuál falló y qué hacer (punto 44): «key» y «quota» son al
// ubicar las casas («Geocoding API»); «route_key» y «route_quota», al medir el camino
// («Routes API»). El motivo exacto que da Google queda en el registro de Railway.
const STOPS = ['key', 'quota', 'limit', 'other', 'paused', 'off', 'route_key', 'route_quota', 'suspended'] as const;
type Stop = (typeof STOPS)[number];
const CHECK_HINT = 'El Super Admin lo revisa con «Probar Google» (Super Admin › Google Maps).';
export const PLACES_STOP_TEXT = {
  key: `Google no dejó buscar los puestos: en Google Cloud, prende «Geocoding API» y permítela en la clave de Google Maps (o falta la clave en Railway). Los puestos que faltaban siguen igual. ${CHECK_HINT}`,
  quota: `Google no dejó seguir buscando los puestos: se acabó el cupo o falta activar la facturación de Google Maps. Los puestos que faltaban siguen igual. ${CHECK_HINT}`,
};
export const STOP_TEXT: Record<Stop, string> = {
  key: `Google no dejó ubicar las casas: en Google Cloud, prende «Geocoding API» y permítela en la clave de Google Maps (o falta la clave en Railway). Lo que faltaba quedó pendiente. ${CHECK_HINT}`,
  quota: `Google no dejó seguir ubicando las casas: se acabó el cupo o falta activar la facturación de Google Maps. Lo que faltaba quedó pendiente. ${CHECK_HINT}`,
  route_key: `Google no dejó medir el camino a pie: en Google Cloud, prende «Routes API» y permítela en la clave de Google Maps. Las casas ya ubicadas quedaron guardadas; lo que faltaba quedó pendiente. ${CHECK_HINT}`,
  route_quota: `Google no dejó seguir midiendo caminos: se acabó el cupo o falta activar la facturación de «Routes API». Las casas ya ubicadas quedaron guardadas; lo que faltaba quedó pendiente. ${CHECK_HINT}`,
  limit: GEOCODE_STOP.limit,
  other: 'Google no respondió varias veces seguidas. Lo que faltaba quedó pendiente: vuelve a intentarlo en un rato.',
  paused: 'Lo pausaste. Lo que faltaba quedó pendiente: sigue cuando vuelvas a calcular.',
  // Hallazgo n.º 154: una campaña suspendida no sigue mandando direcciones a Google
  suspended: 'La campaña está suspendida: se dejó de calcular. Lo que faltaba quedó pendiente.',
  off: 'El Super Admin apagó Google Maps para esta campaña. Lo que faltaba quedó pendiente.',
};

// La casa ya ubicada con la dirección de hoy
const LOCATED = `(p."geocodedAt" IS NOT NULL AND p."geocodedAddress" IS NOT DISTINCT FROM p.address)`;
const HAS_ADDRESS = `coalesce(btrim(p.address), '') <> ''`;
const PLACE_OK = `(vp.lat IS NOT NULL AND vp.lng IS NOT NULL AND coalesce(vp.precision, '') IN ('exacto', 'manual'))`;
const HOUSE_OK = `(${LOCATED} AND p.lat IS NOT NULL AND p."geoPrecision" IN ('exact', 'manual'))`;
// Hay que ubicarla (otra vez): nunca, cambió la dirección, o se ubicó antes de guardar qué tan exacta quedó
const NEEDS_GEO = `(${HAS_ADDRESS} AND (NOT ${LOCATED} OR (p.lat IS NOT NULL AND p."geoPrecision" IS NULL)))`;
const NEEDS_WALK = `(${HOUSE_OK} AND ${PLACE_OK} AND (a."walkAt" IS NULL OR a."walkKey" IS DISTINCT FROM ${WALK_KEY_SQL}))`;
// El estado de cada afiliado ($2: desde cuántos metros a pie necesita transporte)
const STATE_SQL = `CASE
    WHEN NOT ${HAS_ADDRESS} THEN 'no_address'
    WHEN ${LOCATED} AND p.lat IS NULL THEN 'check'
    WHEN ${LOCATED} AND p."geoPrecision" IN ('street', 'barrio', 'city') THEN 'check'
    WHEN vp.key IS NULL THEN 'no_census'
    WHEN NOT ${PLACE_OK} THEN 'no_place'
    WHEN ${HOUSE_OK} AND a."walkAt" IS NOT NULL AND a."walkKey" = ${WALK_KEY_SQL}
      THEN CASE WHEN a."walkMeters" IS NULL THEN 'no_route' WHEN a."walkMeters" > $2 THEN 'needs' ELSE 'ok' END
    ELSE 'pending'
  END`;
const FROM_SQL = `FROM affiliates a
    JOIN persons p ON p.cedula = a."personCedula"
    JOIN leaders l ON l."personCedula" = a."leaderCedula"
    LEFT JOIN persons lp ON lp.cedula = l."personCedula"
    LEFT JOIN ${CAMPAIGN_PLACES_SQL} vp ON vp.key = a."votingPlaceKey"`;
// $1: las cédulas de los coordinadores (null: toda la campaña)
const SCOPE_SQL = `($1::text[] IS NULL OR l."coordinatorCedula" = ANY($1::text[]))`;

const PAGE = 100;
const GEO_PART = 400;
const WALK_BATCH = 25;
const ROUTES_PER_MINUTE = Math.max(60, Number(process.env.GOOGLE_ROUTES_PER_MINUTE ?? 2400) || 2400);
const HOUR = 3600_000;
const NIGHT_LOCK = 734_402;

const fullName = (first?: string | null, last?: string | null) => `${first ?? ''} ${last ?? ''}`.trim();
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export interface WalkScope {
  coordinators: string[] | null;
}

export function cleanScope(input: unknown): WalkScope {
  const raw = Array.isArray(input) ? input : typeof input === 'string' && input.trim() ? input.split(',') : [];
  const list = [...new Set(raw.map((c) => String(c ?? '').trim()).filter((c) => /^\d{3,15}$/.test(c)))].slice(0, 500);
  return { coordinators: list.length ? list : null };
}

const thresholdOf = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 100 && n <= 20_000 ? Math.round(n) : 1000;
};

@Injectable()
export class TransportWalkService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Distancia a pie');
  private readonly jobs: Jobs;
  private timers: NodeJS.Timeout[] = [];
  private ticking = false;

  constructor(
    @InjectRepository(Affiliate) private readonly affiliates: Repository<Affiliate>,
    private readonly google: GoogleUsageService,
    private readonly main: DataSource,
    @Optional() private readonly tenancy?: TenancyService,
    @Optional() platformJobs?: PlatformJobs,
  ) {
    this.jobs = platformJobs ?? new InMemoryJobs();
  }

  private campaignId(): number {
    return tenantStorage.getStore()?.campaignId ?? 0;
  }
  private jobKey(campaignId = this.campaignId()): string {
    return `walk-transport:${campaignId}`;
  }
  private q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.affiliates.query(sql, params);
  }

  // ---- Lo que se ve ----

  // Cuántos hay en cada estado, lo que falta ubicar y medir, y lo gratis que queda
  async summary(scopeInput: unknown, thresholdInput?: unknown) {
    const scope = cleanScope(scopeInput);
    const threshold = thresholdOf(thresholdInput);
    const [row] = await this.q<Record<string, number>>(
      `SELECT count(*)::int AS total,
              ${WALK_STATES.map((s) => `(count(*) FILTER (WHERE st = '${s}'))::int AS "${s}"`).join(', ')},
              (count(*) FILTER (WHERE needs_geo))::int AS "toLocate",
              (count(*) FILTER (WHERE needs_walk))::int AS "toMeasure"
         FROM (SELECT ${STATE_SQL} AS st, ${NEEDS_GEO} AS needs_geo, (${NEEDS_WALK}) OR (${NEEDS_GEO} AND ${PLACE_OK}) AS needs_walk
                 ${FROM_SQL} WHERE ${SCOPE_SQL}) x`,
      [scope.coordinators, threshold],
    );
    const counts = Object.fromEntries(WALK_STATES.map((s) => [s, Number(row?.[s] ?? 0)])) as Record<WalkState, number>;
    const toLocate = Number(row?.toLocate ?? 0);
    const toMeasure = Number(row?.toMeasure ?? 0);
    const [outlook, setting, job] = await Promise.all([
      this.google.outlook({ geocode: toLocate, route: toMeasure }),
      this.google.campaign(this.campaignId()),
      this.status(),
    ]);
    return { total: Number(row?.total ?? 0), counts, measured: counts.needs + counts.ok + counts.no_route, toLocate, toMeasure, threshold, google: { ...outlook, enabled: setting.enabled, nightly: setting.nightly }, job };
  }

  // La lista, de a 100: estado, filtros y buscador
  async report(query: Record<string, unknown>) {
    const scope = cleanScope(query.coordinators);
    const threshold = thresholdOf(query.threshold);
    const params: unknown[] = [scope.coordinators, threshold];
    // $2 (el límite) va siempre, aunque solo lo use el estado
    const where = [SCOPE_SQL, '$2::int > 0'];
    const leader = text(query.leader);
    if (/^\d{3,15}$/.test(leader)) {
      params.push(leader);
      where.push(`a."leaderCedula" = $${params.length}`);
    }
    const state = text(query.state);
    if ((WALK_STATES as string[]).includes(state)) {
      params.push(state);
      where.push(`(${STATE_SQL}) = $${params.length}`);
    }
    const reason = text(query.reason);
    if (state === 'check' && ['street', 'barrio', 'city', 'none'].includes(reason)) {
      if (reason === 'none') where.push(`p.lat IS NULL`);
      else {
        params.push(reason);
        where.push(`p."geoPrecision" = $${params.length}`);
      }
    }
    const search = text(query.q).slice(0, 60);
    if (search.replace(/[^0-9A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '').length >= 2) {
      // Palabra por palabra, con el índice (ver person-search.ts)
      const condition = personSearchCondition('p', search, numberedParams(params));
      if (condition) where.push(condition);
    }
    const page = Math.max(1, Math.min(10_000, Math.floor(Number(query.page) || 1)));
    const [{ total }] = await this.q<{ total: number }>(`SELECT count(*)::int AS total ${FROM_SQL} WHERE ${where.join(' AND ')}`, params);
    const rows = await this.q<Record<string, any>>(
      `SELECT a."personCedula" AS cedula, p."firstName", p."lastName", p.address, p.neighborhood, p.municipality, p.lat, p.lng, p."geoPrecision",
              a."leaderCedula", lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
              a."votingPlace", a."votingPlaceKey", vp.name AS "placeName", vp.lat AS "placeLat", vp.lng AS "placeLng",
              coalesce(nullif(btrim(vp.address), ''), a."votingAddress") AS "placeAddress",
              a."walkMeters", a."walkSeconds", ${STATE_SQL} AS state
         ${FROM_SQL}
        WHERE ${where.join(' AND ')}
        ORDER BY lp."firstName", lp."lastName", p."firstName", p."lastName", a."personCedula"
        LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`,
      params,
    );
    let reasons: Record<string, number> | null = null;
    if (state === 'check') {
      const [r] = await this.q<Record<string, number>>(
        `SELECT (count(*) FILTER (WHERE p.lat IS NULL))::int AS none,
                (count(*) FILTER (WHERE p."geoPrecision" = 'street'))::int AS street,
                (count(*) FILTER (WHERE p."geoPrecision" = 'barrio'))::int AS barrio,
                (count(*) FILTER (WHERE p."geoPrecision" = 'city'))::int AS city
           ${FROM_SQL} WHERE ${SCOPE_SQL} AND (${STATE_SQL}) = 'check'`,
        [scope.coordinators, threshold],
      );
      reasons = { none: Number(r?.none ?? 0), street: Number(r?.street ?? 0), barrio: Number(r?.barrio ?? 0), city: Number(r?.city ?? 0) };
    }
    return {
      total: Number(total),
      page,
      pageSize: PAGE,
      threshold,
      reasons,
      rows: rows.map((r) => {
        const home = r.lat != null && r.lng != null ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
        const place = r.placeLat != null && r.placeLng != null ? { lat: Number(r.placeLat), lng: Number(r.placeLng) } : null;
        return {
          cedula: r.cedula,
          name: fullName(r.firstName, r.lastName),
          address: r.address ?? null,
          // La dirección limpia, la que se le manda a Google: con ella busca «Buscarlo en Google Maps ↗» (punto 81)
          searchAddress: r.address ? normalizeAddress(r.address) : null,
          neighborhood: r.neighborhood ?? null,
          municipality: r.municipality ?? null,
          leaderCedula: r.leaderCedula,
          leaderName: fullName(r.leaderFirst, r.leaderLast),
          place: r.placeName ?? r.votingPlace ?? null,
          // La dirección del puesto (la de la Registraduría o la del censo), debajo del nombre
          placeAddress: r.placeAddress ?? null,
          placeKey: r.votingPlaceKey ?? null,
          state: r.state as WalkState,
          precision: (r.geoPrecision as HousePrecision | null) ?? null,
          walkMeters: r.state === 'needs' || r.state === 'ok' ? r.walkMeters : null,
          walkSeconds: r.state === 'needs' || r.state === 'ok' ? r.walkSeconds : null,
          straightMeters: home && place ? Math.round(distanceMeters(home.lat, home.lng, place.lat, place.lng)) : null,
          home,
          placePoint: place,
        };
      }),
    };
  }

  // Los coordinadores para escoger, con cuántos afiliados tiene cada uno
  async coordinators() {
    const rows = await this.q<{ cedula: string; firstName: string; lastName: string; affiliates: number }>(
      `SELECT c."personCedula" AS cedula, cp."firstName", cp."lastName", count(a."personCedula")::int AS affiliates
         FROM coordinators c
         LEFT JOIN persons cp ON cp.cedula = c."personCedula"
         LEFT JOIN leaders l ON l."coordinatorCedula" = c."personCedula"
         LEFT JOIN affiliates a ON a."leaderCedula" = l."personCedula"
        GROUP BY 1, 2, 3
        ORDER BY cp."firstName", cp."lastName"`,
    );
    return rows.map((r) => ({ cedula: r.cedula, name: fullName(r.firstName, r.lastName) || r.cedula, affiliates: Number(r.affiliates) }));
  }

  // Los líderes de esos coordinadores (para filtrar la lista)
  async leaders(scopeInput: unknown) {
    const scope = cleanScope(scopeInput);
    const rows = await this.q<{ cedula: string; firstName: string; lastName: string }>(
      `SELECT l."personCedula" AS cedula, lp."firstName", lp."lastName"
         FROM leaders l LEFT JOIN persons lp ON lp.cedula = l."personCedula"
        WHERE ${SCOPE_SQL}
        ORDER BY lp."firstName", lp."lastName"`,
      [scope.coordinators],
    );
    return rows.map((r) => ({ cedula: r.cedula, name: fullName(r.firstName, r.lastName) || r.cedula }));
  }

  // Quién lo hizo, para la lista del Super Admin: «Ana Gómez (Admin)»
  async whoOf(user: { username?: string; personCedula?: string; role?: string } | undefined): Promise<string> {
    const rows = user?.personCedula
      ? await this.q<{ firstName: string; lastName: string }>(`SELECT "firstName", "lastName" FROM persons WHERE cedula = $1`, [user.personCedula]).catch(() => [])
      : [];
    const name = rows[0] ? titleCase(fullName(rows[0].firstName, rows[0].lastName)) : '';
    const role = user?.role === 'superadmin' ? 'Super Admin' : 'Admin';
    return `${name || user?.username || 'Alguien'} (${role})`;
  }

  // ---- Calcular ----

  async status() {
    const job = await this.jobs.status(this.jobKey());
    const p = job.progress ?? {};
    const stop = STOPS[(p.stoppedBy ?? 0) - 1] as Stop | undefined;
    return {
      running: job.running,
      phase: Number(p.phase ?? 0),
      geoDone: Number(p.geoDone ?? 0),
      geoTotal: Number(p.geoTotal ?? 0),
      walkDone: Number(p.walkDone ?? 0),
      walkTotal: Number(p.walkTotal ?? 0),
      check: Number(p.check ?? 0),
      stoppedBy: stop ?? null,
      problem: stop ? STOP_TEXT[stop] : null,
    };
  }

  async start(scopeInput: unknown, who: string, kind: 'manual' | 'nightly' = 'manual'): Promise<{ started: boolean }> {
    const scope = cleanScope(scopeInput);
    const campaignId = this.campaignId();
    const setting = await this.google.campaign(campaignId);
    if (!setting.enabled) throw new ForbiddenException(GOOGLE_OFF_MESSAGE);
    const key = this.jobKey(campaignId);
    if (!(await this.jobs.tryStart(key))) return { started: false };
    await this.jobs.finish(`${key}:pause`).catch(() => undefined);
    this.jobs.runApart(key, 'Distancia a pie', () => this.run(key, campaignId, scope, who, kind));
    return { started: true };
  }

  async pause(): Promise<{ paused: boolean }> {
    const key = this.jobKey();
    if (!(await this.jobs.status(key)).running) return { paused: false };
    await this.jobs.tryStart(`${key}:pause`);
    return { paused: true };
  }

  private async paused(key: string, campaignId: number): Promise<Stop | null> {
    if ((await this.jobs.status(`${key}:pause`)).running) return 'paused';
    if (!(await this.google.campaign(campaignId)).enabled) return 'off';
    if (this.tenancy?.findCampaign(campaignId)?.active === false) return 'suspended';
    return null;
  }

  private async scopeText(scope: WalkScope): Promise<string> {
    if (!scope.coordinators) return 'Toda la campaña';
    const rows = await this.q<{ firstName: string; lastName: string }>(`SELECT "firstName", "lastName" FROM persons WHERE cedula = ANY($1::text[]) ORDER BY "firstName"`, [
      scope.coordinators,
    ]);
    const names = rows.map((r) => titleCase(fullName(r.firstName, r.lastName)));
    if (names.length <= 3) return names.join(', ');
    return `${names.slice(0, 3).join(', ')} y ${names.length - 3} más`;
  }

  private async run(key: string, campaignId: number, scope: WalkScope, who: string, kind: 'manual' | 'nightly'): Promise<void> {
    const before = await this.google.spentUsd();
    const geoPool = this.google.pool('geocode');
    const routePool = this.google.pool('route');
    const progress: Record<string, number> = { phase: 1, geoDone: 0, geoTotal: 0, walkDone: 0, walkTotal: 0, check: 0, stoppedBy: 0 };
    const save = () => this.jobs.progress(key, progress);
    let stop: Stop | null = null;
    try {
      // 1. Ubicar las casas que falten
      const targets = await this.q<Record<string, any>>(
        `SELECT DISTINCT ON (p.cedula) p.cedula, p.address, p.neighborhood, p.municipality, p."geocodedAt", p."geocodedAddress", p."geoPrecision"
           ${FROM_SQL} WHERE ${SCOPE_SQL} AND ${NEEDS_GEO}`,
        [scope.coordinators],
      );
      progress.geoTotal = targets.length;
      await save();
      for (const part of chunks(targets, GEO_PART)) {
        stop = await this.paused(key, campaignId);
        if (stop) break;
        const list: GeocodeTarget[] = part.map((r) => ({
          cedula: r.cedula,
          address: r.address,
          query: [normalizeAddress(r.address), r.neighborhood, r.municipality, 'Colombia'].filter(Boolean).join(', '),
          formatOnly: r.geoPrecision != null && onlyFormatChanged({ geocodedAt: r.geocodedAt, geocodedAddress: r.geocodedAddress, address: r.address }),
        }));
        const tally = await geocodeBatch(
          list,
          {
            coords: async (t, coords, precision) => {
              await this.q(`UPDATE persons SET lat = $2, lng = $3, "geoPrecision" = $4, "geocodedAt" = now(), "geocodedAddress" = $5 WHERE cedula = $1`, [
                t.cedula,
                coords?.lat ?? null,
                coords?.lng ?? null,
                coords ? (precision ?? 'city') : null,
                t.address,
              ]);
              if (!coords || precision !== 'exact') progress.check++;
            },
            formatOnly: async (t) => {
              await this.q(`UPDATE persons SET "geocodedAddress" = $2 WHERE cedula = $1`, [t.cedula, t.address]);
            },
          },
          { take: (n) => geoPool.take(n), giveBack: (n) => geoPool.giveBack(n) },
        );
        progress.geoDone += part.length - tally.pending;
        await save();
        if (tally.stoppedBy) {
          stop = tally.stoppedBy;
          break;
        }
      }

      // 2. Medir el camino a pie hasta el puesto
      if (!stop) {
        progress.phase = 2;
        const rows = await this.q<{ cedula: string; lat: number; lng: number; placeKey: string; placeLat: number; placeLng: number; walkKey: string }>(
          `SELECT a."personCedula" AS cedula, p.lat, p.lng, vp.key AS "placeKey", vp.lat AS "placeLat", vp.lng AS "placeLng", ${WALK_KEY_SQL} AS "walkKey"
             ${FROM_SQL} WHERE ${SCOPE_SQL} AND ${NEEDS_WALK}
            ORDER BY vp.key`,
          [scope.coordinators],
        );
        // Por puesto, y una sola consulta por casa (una familia en la misma casa)
        const byPlace = new Map<string, { place: LatLng; homes: Map<string, { point: LatLng; key: string; cedulas: string[] }> }>();
        for (const r of rows) {
          const g = byPlace.get(r.placeKey) ?? { place: { lat: Number(r.placeLat), lng: Number(r.placeLng) }, homes: new Map() };
          const homeKey = r.walkKey.split('|')[0];
          const h = g.homes.get(homeKey) ?? { point: { lat: Number(r.lat), lng: Number(r.lng) }, key: r.walkKey, cedulas: [] };
          h.cedulas.push(r.cedula);
          g.homes.set(homeKey, h);
          byPlace.set(r.placeKey, g);
        }
        progress.walkTotal = rows.length;
        await save();
        let windowStart = Date.now();
        let inWindow = 0;
        let failures = 0;
        outer: for (const g of byPlace.values()) {
          for (const batch of chunks([...g.homes.values()], WALK_BATCH)) {
            stop = await this.paused(key, campaignId);
            if (stop) break outer;
            const granted = await routePool.take(batch.length);
            const part = batch.slice(0, granted);
            if (part.length === 0) {
              stop = 'limit';
              break outer;
            }
            // Sin pasar de las que deja Google por minuto
            if (Date.now() - windowStart >= 60_000) {
              windowStart = Date.now();
              inWindow = 0;
            }
            if (inWindow + part.length > ROUTES_PER_MINUTE) {
              await new Promise((r) => setTimeout(r, Math.max(0, 60_000 - (Date.now() - windowStart))));
              windowStart = Date.now();
              inWindow = 0;
            }
            inWindow += part.length;
            let result = await walkMatrix(
              part.map((h) => h.point),
              g.place,
            );
            if (result.kind === 'error' && result.reason === 'rate') {
              await new Promise((r) => setTimeout(r, 5_000));
              result = await walkMatrix(
                part.map((h) => h.point),
                g.place,
              );
            }
            if (result.kind === 'error') {
              // Google no contestó con caminos: esos no se cobran
              routePool.giveBack(part.length);
              if (result.reason === 'key' || result.reason === 'quota' || result.reason === 'rate') {
                stop = result.reason === 'key' ? 'route_key' : 'route_quota';
                break outer;
              }
              if (++failures >= 5) {
                stop = 'other';
                break outer;
              }
              continue;
            }
            failures = 0;
            const values: unknown[] = [];
            const tuples: string[] = [];
            part.forEach((h, i) => {
              const it = result.kind === 'ok' ? result.items[i] : { meters: null, seconds: null };
              for (const cedula of h.cedulas) {
                values.push(cedula, it.meters, it.seconds, h.key);
                const n = values.length;
                tuples.push(`($${n - 3}::text, $${n - 2}::int, $${n - 1}::int, $${n}::text)`);
              }
            });
            await this.q(
              `UPDATE affiliates a SET "walkMeters" = v.m, "walkSeconds" = v.s, "walkKey" = v.k, "walkAt" = now()
                 FROM (VALUES ${tuples.join(', ')}) AS v(cedula, m, s, k) WHERE a."personCedula" = v.cedula`,
              values,
            );
            progress.walkDone += part.reduce((s, h) => s + h.cedulas.length, 0);
            await save();
            if (part.length < batch.length) {
              stop = 'limit';
              break outer;
            }
          }
        }
      }
      progress.phase = 3;
    } finally {
      await geoPool.finish().catch(() => undefined);
      await routePool.finish().catch(() => undefined);
      if (stop) progress.stoppedBy = STOPS.indexOf(stop) + 1;
      await save().catch(() => undefined);
      await this.jobs.finish(`${key}:pause`).catch(() => undefined);
      const after = await this.google.spentUsd().catch(() => before);
      await this.google
        .record({
          campaignId,
          who,
          kind,
          what: await this.scopeText(scope).catch(() => ''),
          geocodes: geoPool.used,
          routes: routePool.used,
          costUsd: Math.max(0, Math.round((after - before) * 100) / 100),
        })
        .catch((err) => this.logger.warn(`No se anotó la corrida: ${err instanceof Error ? err.message : String(err)}`));
      // Sin cédulas ni direcciones en los registros
      this.logger.log(`Campaña ${campaignId}: ${geoPool.used} casas ubicadas, ${routePool.used} caminos medidos${stop ? `, se detuvo (${stop})` : ''}.`);
    }
  }

  // ---- Poner la casa en el mapa ----

  async setHome(cedulaInput: string, body: { lat?: unknown; lng?: unknown }) {
    const point = inColombia(body?.lat, body?.lng);
    if (!point) throw new BadRequestException('Ese punto no está en Colombia');
    const cedula = text(cedulaInput);
    const rows = await this.q<{ address: string | null }>(
      `SELECT p.address FROM affiliates a JOIN persons p ON p.cedula = a."personCedula" WHERE a."personCedula" = $1`,
      [cedula],
    );
    if (rows.length === 0) throw new NotFoundException('Esa persona no es afiliada de esta campaña');
    await this.q(`UPDATE persons SET lat = $2, lng = $3, "geoPrecision" = 'manual', "geocodedAt" = now(), "geocodedAddress" = address WHERE cedula = $1`, [
      cedula,
      point.lat,
      point.lng,
    ]);
    return { ok: true, precision: 'manual' as const, text: PRECISION_TEXT.manual };
  }

  // ---- Puestos de votación ----

  async places(scopeInput: unknown) {
    const scope = cleanScope(scopeInput);
    const rows = await this.q<Record<string, any>>(
      `SELECT vp.key, vp.name, vp.municipality, vp.address, vp.lat, vp.lng, vp.precision, vp."placedBy", vp."placedAt", vp."placedHere", count(*)::int AS affiliates
         ${FROM_SQL} WHERE ${SCOPE_SQL} AND vp.key IS NOT NULL
        GROUP BY vp.key, vp.name, vp.municipality, vp.address, vp.lat, vp.lng, vp.precision, vp."placedBy", vp."placedAt", vp."placedHere"
        ORDER BY count(*) DESC, vp.name`,
      [scope.coordinators],
    );
    const [noKey] = await this.q<{ n: number }>(`SELECT count(*)::int AS n ${FROM_SQL} WHERE ${SCOPE_SQL} AND vp.key IS NULL`, [scope.coordinators]);
    const list = rows.map((r) => {
      const ok = r.lat != null && r.lng != null && ['exacto', 'manual'].includes(r.precision);
      const street = !ok && r.lat != null && r.precision === 'calle';
      return {
        key: r.key,
        name: r.name ?? r.key,
        municipality: r.municipality ?? null,
        address: r.address ?? null,
        status: ok ? 'exact' : street ? 'street' : 'none',
        manual: r.precision === 'manual',
        // Quién lo puso a mano, solo si fue esta campaña (hallazgo n.º 9)
        placedBy: r.placedHere ? (r.placedBy ?? null) : null,
        point: r.lat != null && r.lng != null ? { lat: Number(r.lat), lng: Number(r.lng) } : null,
        affiliates: Number(r.affiliates),
      };
    });
    const count = (s: string) => list.filter((p) => p.status === s).length;
    return { places: list, counts: { exact: count('exact'), street: count('street'), none: count('none') }, withoutPlace: Number(noKey?.n ?? 0) };
  }

  // Le pregunta a Google por un puesto (punto 80): primero por la dirección con el barrio y el municipio y, si no
  // sale exacto, por el nombre (como mucho 2 búsquedas, cada una del cupo del mes). Sirve solo si sale exacto y en
  // el municipio del puesto (ver place-search.ts). stop: por qué no se puede seguir con los demás (la clave, el cupo,
  // el tope del mes); failed: Google no respondió, el puesto queda para otra vez.
  private async askGoogle(
    place: PlaceToFind,
    pool: GooglePool,
  ): Promise<{ point: { lat: number; lng: number } | null; stop: string | null; failed: boolean }> {
    for (const query of placeQueries(place)) {
      if ((await pool.take(1)) < 1) return { point: null, stop: GEOCODE_STOP.limit, failed: false };
      const res = await geocodeAddress(query);
      if (res.kind === 'error') {
        pool.giveBack(1);
        if (res.reason === 'key' || res.reason === 'quota') return { point: null, stop: PLACES_STOP_TEXT[res.reason], failed: false };
        return { point: null, stop: null, failed: true };
      }
      if (res.kind === 'found' && res.precision === 'exact' && inTown(res.towns, place.municipality)) {
        return { point: { lat: res.lat, lng: res.lng }, stop: null, failed: false };
      }
    }
    return { point: null, stop: null, failed: false };
  }

  // Buscar con Google los puestos de la campaña que no están exactos (de a 500)
  async locatePlaces(who: string) {
    const campaignId = this.campaignId();
    if (!(await this.google.campaign(campaignId)).enabled) throw new ForbiddenException(GOOGLE_OFF_MESSAGE);
    const rows = await this.q<{ key: string; name: string; address: string | null; municipality: string | null }>(
      `SELECT DISTINCT vp.key, vp.name, vp.address, vp.municipality
         FROM affiliates a JOIN ${CAMPAIGN_PLACES_SQL} vp ON vp.key = a."votingPlaceKey"
        WHERE NOT (vp.lat IS NOT NULL AND coalesce(vp.precision, '') IN ('exacto', 'manual'))
          AND (vp."googleTriedAt" IS NULL OR vp."googleTriedAt" < now() - interval '30 days')
        LIMIT 500`,
    );
    const pool = this.google.pool('geocode', 20);
    const before = await this.google.spentUsd();
    let located = 0;
    let stopped: string | null = null;
    try {
      for (const r of rows) {
        const got = await this.askGoogle(r, pool);
        if (got.stop) {
          stopped = got.stop;
          break;
        }
        if (got.failed) continue;
        if (got.point) {
          located++;
          await this.main.query(
            `UPDATE public.voting_places SET lat = $2, lng = $3, precision = 'exacto', "placedBy" = 'Google', "placedAt" = now(), "googleTriedAt" = now() WHERE key = $1`,
            [r.key, got.point.lat, got.point.lng],
          );
        } else await this.main.query(`UPDATE public.voting_places SET "googleTriedAt" = now() WHERE key = $1`, [r.key]);
      }
    } finally {
      await pool.finish().catch(() => undefined);
      const after = await this.google.spentUsd().catch(() => before);
      await this.google
        .record({ campaignId, who, kind: 'places', what: `Puestos: ${located} ubicados de ${rows.length}`, geocodes: pool.used, routes: 0, costUsd: Math.max(0, after - before) })
        .catch(() => undefined);
    }
    return { tried: rows.length, located, problem: stopped };
  }

  // «Preguntarle a Google» desde «Poner el puesto en el mapa» (punto 80): ya, sin esperar los 30 días, y SIN
  // guardar: el admin revisa en el mapa dónde quedó y lo guarda con «Guardar el puesto» (queda a mano, solo para su
  // campaña). Solo los puestos de los afiliados de la campaña.
  async askPlace(keyInput: string, who: string): Promise<{ point: { lat: number; lng: number } | null; problem: string | null }> {
    const campaignId = this.campaignId();
    if (!(await this.google.campaign(campaignId)).enabled) throw new ForbiddenException(GOOGLE_OFF_MESSAGE);
    const key = text(keyInput);
    const [place] = await this.q<{ key: string; name: string; address: string | null; municipality: string | null }>(
      `SELECT vp.key, vp.name, vp.address, vp.municipality FROM ${CAMPAIGN_PLACES_SQL} vp
        WHERE vp.key = $1 AND EXISTS (SELECT 1 FROM affiliates a WHERE a."votingPlaceKey" = vp.key)`,
      [key],
    );
    if (!place) throw new NotFoundException('No se encontró ese puesto en la campaña');
    const pool = this.google.pool('geocode', 2);
    const before = await this.google.spentUsd();
    let got: Awaited<ReturnType<TransportWalkService['askGoogle']>> = { point: null, stop: null, failed: false };
    try {
      got = await this.askGoogle(place, pool);
    } finally {
      await pool.finish().catch(() => undefined);
      const after = await this.google.spentUsd().catch(() => before);
      await this.google
        .record({
          campaignId,
          who,
          kind: 'places',
          what: `Un puesto: ${got.point ? 'Google lo ubicó (falta que lo guarden)' : 'Google no lo ubicó exacto'}`,
          geocodes: pool.used,
          routes: 0,
          costUsd: Math.max(0, after - before),
        })
        .catch(() => undefined);
    }
    const problem = got.stop ?? (got.failed ? 'Google no respondió. Vuelve a intentarlo en un rato.' : null);
    return { point: got.point, problem };
  }

  // Mover un puesto en el mapa: queda «manual» SOLO para esta campaña (hallazgo n.º 9: antes se movía para todas, ver
  // voting-places/campaign-places.ts) y se vuelven a medir sus afiliados
  async setPlace(keyInput: string, body: { lat?: unknown; lng?: unknown }, who: string) {
    const point = inColombia(body?.lat, body?.lng);
    if (!point) throw new BadRequestException('Ese punto no está en Colombia');
    const key = text(keyInput);
    const found: unknown[] = await this.main.query(`SELECT 1 FROM public.voting_places WHERE key = $1`, [key]);
    if (!Array.isArray(found) || found.length === 0) throw new NotFoundException('No se encontró ese puesto');
    await this.q(
      `INSERT INTO voting_place_marks ("placeKey", lat, lng, "placedBy", "placedAt") VALUES ($1, $2, $3, $4, now())
       ON CONFLICT ("placeKey") DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, "placedBy" = EXCLUDED."placedBy", "placedAt" = EXCLUDED."placedAt"`,
      [key, point.lat, point.lng, who],
    );
    const [{ n }] = await this.q<{ n: number }>(`SELECT count(*)::int AS n FROM affiliates WHERE "votingPlaceKey" = $1`, [key]);
    return { ok: true, remeasure: Number(n) };
  }

  // ---- Cada noche: lo nuevo y lo que cambió ----

  onApplicationBootstrap() {
    if (process.env.WALK_NIGHTLY === 'false' || !this.tenancy) return;
    this.timers.push(setInterval(() => void this.tick(), HOUR).unref());
  }

  onApplicationShutdown() {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  async tick(now = new Date()): Promise<void> {
    if (this.ticking || !this.tenancy || hourOf(now) !== 2) return;
    this.ticking = true;
    const qr = this.main.createQueryRunner();
    try {
      await qr.connect();
      const [{ ok }] = await qr.query('SELECT pg_try_advisory_lock($1) AS ok', [NIGHT_LOCK]);
      if (!ok) return;
      try {
        const today = dayOf(now);
        for (const c of this.tenancy.listCampaigns()) {
          // Una campaña suspendida no corre (hallazgo n.º 154): no gasta el cupo de Google de todas ni le manda sus
          // direcciones. Y si la de una falla, siguen las demás (n.º 181)
          if (!c.active) continue;
          try {
            const setting = await this.google.campaign(c.id);
            if (!setting.enabled || !setting.nightly || setting.lastNightlyDay === today) continue;
            await this.google.saveCampaign(c.id, { lastNightlyDay: today });
            await this.tenancy.run(c.id, async () => {
              const key = this.jobKey(c.id);
              if (!(await this.jobs.tryStart(key))) return;
              try {
                await this.run(key, c.id, { coordinators: null }, 'Cada noche', 'nightly');
              } finally {
                await this.jobs.finish(key);
              }
            });
          } catch (err) {
            this.logger.warn(`Cada noche, campaña ${c.id}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      } finally {
        await qr.query('SELECT pg_advisory_unlock($1)', [NIGHT_LOCK]);
      }
    } catch (err) {
      this.logger.warn(`Cada noche: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      await qr.release().catch(() => undefined);
      this.ticking = false;
    }
  }
}
