import { describe, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';
import { GoogleUsageService } from './google-usage.service.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Hallazgo n.º 82: el cupo de Google del mes es uno para toda la plataforma, y el Admin de una campaña podía gastarlo
// entero: las demás se quedaban sin Google hasta el mes siguiente.
describe('el cupo de Google por campaña', () => {
  // Una base de mentira: lo gratis (10.000 al mes de fábrica), 4 campañas activas con Google prendido
  function db(campaigns = 4) {
    const total = new Map<string, number>();
    const perCampaign = new Map<string, number>();
    const query = async (sql: string, p: unknown[] = []) => {
      if (
        sql.includes('pg_advisory_xact_lock') ||
        sql.includes('google_settings')
      )
        return [];
      if (sql.includes('count(*)::int AS n FROM public.campaigns'))
        return [{ n: campaigns }];
      if (sql.startsWith('SELECT kind, used FROM public.google_usage'))
        return [...total].map(([kind, used]) => ({ kind, used }));
      if (sql.startsWith('SELECT used FROM public.google_campaign_usage')) {
        const used = perCampaign.get(`${String(p[1])}:${String(p[2])}`);
        return used === undefined ? [] : [{ used }];
      }
      if (sql.includes('INSERT INTO public.google_campaign_usage')) {
        const k = `${String(p[1])}:${String(p[2])}`;
        perCampaign.set(k, (perCampaign.get(k) ?? 0) + Number(p[3]));
        return [];
      }
      if (sql.includes('UPDATE public.google_campaign_usage')) {
        const k = `${String(p[1])}:${String(p[2])}`;
        perCampaign.set(
          k,
          Math.max(0, (perCampaign.get(k) ?? 0) - Number(p[3])),
        );
        return [];
      }
      if (sql.includes('INSERT INTO public.google_usage')) {
        total.set(String(p[1]), (total.get(String(p[1])) ?? 0) + Number(p[2]));
        return [];
      }
      return [];
    };
    const main = {
      query,
      transaction: async (fn: (m: unknown) => unknown) => fn({ query }),
    } as unknown as DataSource;
    return { service: new GoogleUsageService(main), total, perCampaign };
  }
  const inCampaign = <T>(id: number, fn: () => Promise<T>) =>
    tenantStorage.run({ campaignId: id } as never, fn);

  it('una campaña no pasa de su parte (el cupo entre las campañas activas con Google prendido)', async () => {
    const { service } = db(4);
    // 10.000 gratis entre 4 campañas: 2.500 cada una
    expect(await inCampaign(1, () => service.take('geocode', 9_000))).toBe(
      2_500,
    );
    expect(await inCampaign(1, () => service.take('geocode', 10))).toBe(0);
    // Las demás siguen teniendo la suya
    expect(await inCampaign(2, () => service.take('geocode', 3_000))).toBe(
      2_500,
    );
  });

  it('lo que se devuelve sin usar vuelve a la parte de la campaña', async () => {
    const { service, perCampaign } = db(4);
    await inCampaign(3, () => service.take('route', 1_000));
    await inCampaign(3, () => service.giveBack('route', 400));
    expect(perCampaign.get('3:route')).toBe(600);
  });

  it('sin campaña (el Super Admin) solo manda el tope de toda la plataforma', async () => {
    const { service } = db(4);
    expect(await service.take('geocode', 9_000)).toBe(9_000);
  });
});
