import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  costUsd,
  estimate,
  GOOGLE_KINDS,
  grant,
  limitsFrom,
  monthOf,
  type GoogleKind,
  type GoogleMode,
  type GoogleSettingsView,
  type Usage,
} from './google-maps.rules.js';

// Lleva la cuenta de lo usado de Google Maps en el mes (toda la plataforma) y
// no deja pasar de lo que permite el Super Admin (ver google-maps.rules.ts).
// Antes de cada consulta a Google se aparta lo que se va a usar; si no alcanza,
// la corrida se detiene y lo que falta sigue el mes siguiente.

const GOOGLE_LOCK = 734_401;
type Q = DataSource | EntityManager;

export interface GooglePool {
  // Cuántos de los n se pueden usar (0: se acabó lo del mes)
  take(n: number): Promise<number>;
  // Unos que se apartaron y no se usaron (Google falló): vuelven a quedar libres
  giveBack(n: number): void;
  // Al terminar: lo apartado que sobró vuelve a quedar libre
  finish(): Promise<void>;
  readonly used: number;
}

// Lo que se responde cuando el Super Admin apagó Google para la campaña (Transporte y Pedagogía, hallazgo n.º 22)
export const GOOGLE_OFF_MESSAGE = 'El Super Admin tiene apagado Google Maps para esta campaña.';

@Injectable()
export class GoogleUsageService {
  readonly limits = limitsFrom(process.env);

  constructor(private readonly main: DataSource) {}

  async settings(q: Q = this.main): Promise<GoogleSettingsView> {
    const rows: Array<{ mode: string; budgetUsd: number }> = await q.query(`SELECT mode, "budgetUsd" FROM public.google_settings WHERE id = 1`);
    return { mode: rows[0]?.mode === 'budget' ? 'budget' : 'free', budgetUsd: Number(rows[0]?.budgetUsd ?? 0) };
  }

  async saveSettings(input: { mode?: unknown; budgetUsd?: unknown }): Promise<GoogleSettingsView> {
    const current = await this.settings();
    const mode: GoogleMode = input.mode === 'budget' ? 'budget' : input.mode === 'free' ? 'free' : current.mode;
    let budgetUsd = current.budgetUsd;
    if (input.budgetUsd !== undefined) {
      const n = Number(input.budgetUsd);
      if (!Number.isFinite(n) || n < 0 || n > 100_000) throw new BadRequestException('El tope del mes va de US$0 a US$100.000');
      budgetUsd = Math.round(n);
    }
    await this.main.query(
      `INSERT INTO public.google_settings (id, mode, "budgetUsd", "updatedAt") VALUES (1, $1, $2, now())
       ON CONFLICT (id) DO UPDATE SET mode = EXCLUDED.mode, "budgetUsd" = EXCLUDED."budgetUsd", "updatedAt" = now()`,
      [mode, budgetUsd],
    );
    return { mode, budgetUsd };
  }

  async usage(month = monthOf(new Date()), q: Q = this.main): Promise<Usage> {
    const rows: Array<{ kind: string; used: number }> = await q.query(`SELECT kind, used FROM public.google_usage WHERE month = $1`, [month]);
    const out: Usage = {};
    for (const r of rows) if ((GOOGLE_KINDS as string[]).includes(r.kind)) out[r.kind as GoogleKind] = Number(r.used);
    return out;
  }

  // Aparta hasta `want` consultas de este mes; devuelve cuántas se pueden hacer
  async take(kind: GoogleKind, want: number, now = new Date()): Promise<number> {
    if (want <= 0) return 0;
    const month = monthOf(now);
    return this.main.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1)', [GOOGLE_LOCK]);
      const granted = grant(kind, want, await this.usage(month, m), await this.settings(m), this.limits);
      if (granted > 0)
        await m.query(
          `INSERT INTO public.google_usage (month, kind, used, "updatedAt") VALUES ($1, $2, $3, now())
           ON CONFLICT (month, kind) DO UPDATE SET used = google_usage.used + EXCLUDED.used, "updatedAt" = now()`,
          [month, kind, granted],
        );
      return granted;
    });
  }

  async giveBack(kind: GoogleKind, n: number, now = new Date()): Promise<void> {
    if (n <= 0) return;
    await this.main.query(`UPDATE public.google_usage SET used = GREATEST(0, used - $3), "updatedAt" = now() WHERE month = $1 AND kind = $2`, [
      monthOf(now),
      kind,
      n,
    ]);
  }

  // Para una corrida: aparta de a varios (no una consulta a la base por cada una a Google)
  pool(kind: GoogleKind, chunk = 50): GooglePool {
    let left = 0;
    let used = 0;
    let empty = false;
    return {
      take: async (n: number) => {
        let got = 0;
        while (got < n) {
          if (left === 0) {
            if (empty) break;
            const g = await this.take(kind, Math.max(chunk, n - got));
            if (g === 0) {
              empty = true;
              break;
            }
            left += g;
          }
          const use = Math.min(left, n - got);
          left -= use;
          got += use;
        }
        used += got;
        return got;
      },
      giveBack: (n: number) => {
        left += n;
        used -= n;
      },
      finish: async () => {
        const rest = left;
        left = 0;
        await this.giveBack(kind, rest);
      },
      get used() {
        return used;
      },
    };
  }

  // ---- Por campaña ----

  async campaign(campaignId: number): Promise<{ enabled: boolean; nightly: boolean; lastNightlyDay: string | null }> {
    const rows: Array<{ enabled: boolean; nightly: boolean; lastNightlyDay: string | null }> = await this.main.query(
      `SELECT enabled, nightly, "lastNightlyDay" FROM public.google_campaign_settings WHERE "campaignId" = $1`,
      [campaignId],
    );
    return rows[0] ?? { enabled: true, nightly: false, lastNightlyDay: null };
  }

  async saveCampaign(campaignId: number, input: { enabled?: unknown; nightly?: unknown; lastNightlyDay?: string }): Promise<void> {
    const current = await this.campaign(campaignId);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : current.enabled;
    const nightly = typeof input.nightly === 'boolean' ? input.nightly : current.nightly;
    const last = input.lastNightlyDay ?? current.lastNightlyDay;
    await this.main.query(
      `INSERT INTO public.google_campaign_settings ("campaignId", enabled, nightly, "lastNightlyDay") VALUES ($1, $2, $3, $4)
       ON CONFLICT ("campaignId") DO UPDATE SET enabled = EXCLUDED.enabled, nightly = EXCLUDED.nightly, "lastNightlyDay" = EXCLUDED."lastNightlyDay"`,
      [campaignId, enabled, nightly, last],
    );
  }

  // ---- Lo que se calculó ----

  async record(run: { campaignId: number | null; who: string; kind: string; what: string; geocodes: number; routes: number; costUsd: number }, now = new Date()) {
    if (run.geocodes <= 0 && run.routes <= 0) return;
    await this.main.query(
      `INSERT INTO public.google_runs ("campaignId", month, at, who, kind, what, geocodes, routes, "costUsd") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [run.campaignId, monthOf(now), now, run.who, run.kind, run.what.slice(0, 500), run.geocodes, run.routes, run.costUsd],
    );
  }

  // Lo que cuesta lo usado hasta ahora este mes
  async spentUsd(now = new Date()): Promise<number> {
    return costUsd(await this.usage(monthOf(now)), this.limits);
  }

  // Lo que ve el admin antes de calcular: el modo, lo gratis que queda y lo que costaría
  async outlook(more: Usage, now = new Date()) {
    const month = monthOf(now);
    const [settings, usage] = await Promise.all([this.settings(), this.usage(month)]);
    const { usd, free } = estimate(more, usage, this.limits);
    const spent = costUsd(usage, this.limits);
    // Lo que se podrá hacer de verdad con lo que queda este mes
    const can: Record<GoogleKind, number> = {
      geocode: grant('geocode', more.geocode ?? 0, usage, settings, this.limits),
      route: grant('route', more.route ?? 0, usage, settings, this.limits),
    };
    return { month, mode: settings.mode, budgetUsd: settings.budgetUsd, spentUsd: spent, used: usage, freeLeft: free, costUsd: usd, can };
  }

  async runs(limit = 30): Promise<Array<Record<string, unknown>>> {
    return this.main.query(
      `SELECT r.id, r."campaignId", c.name AS campaign, r.at, r.who, r.kind, r.what, r.geocodes, r.routes, r."costUsd"
         FROM public.google_runs r LEFT JOIN public.campaigns c ON c.id = r."campaignId"
        ORDER BY r.at DESC, r.id DESC LIMIT $1`,
      [limit],
    );
  }

  async usedByCampaign(month = monthOf(new Date())): Promise<Map<number, { geocodes: number; routes: number; costUsd: number }>> {
    const rows: Array<{ campaignId: number; geocodes: number; routes: number; costUsd: string }> = await this.main.query(
      `SELECT "campaignId", sum(geocodes)::int AS geocodes, sum(routes)::int AS routes, sum("costUsd") AS "costUsd"
         FROM public.google_runs WHERE month = $1 AND "campaignId" IS NOT NULL GROUP BY 1`,
      [month],
    );
    return new Map(rows.map((r) => [Number(r.campaignId), { geocodes: Number(r.geocodes), routes: Number(r.routes), costUsd: Number(r.costUsd) }]));
  }
}
