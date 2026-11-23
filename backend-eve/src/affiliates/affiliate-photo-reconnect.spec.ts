import { describe, expect, it, vi } from 'vitest';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { reconnectAffiliatePhotos } from './affiliate-photo-reconnect.js';

// En la campaña 7, como si fuera una petición de esa campaña
const inCampaign = <T>(fn: () => Promise<T>) => tenantStorage.run({ campaignId: 7, dataSource: {} as any }, fn);

describe('reconnectAffiliatePhotos: la foto del volante vuelve por cédula', () => {
  it('sin cédulas no consulta nada', async () => {
    const query = vi.fn();
    const existing = vi.fn();
    expect(await inCampaign(() => reconnectAffiliatePhotos(query, [], existing))).toBe(0);
    expect(existing).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('solo las que están en Amazon; con su decisión de Revisión de Fotos si la había, si no pendiente de revisar', async () => {
    const reviewedAt = new Date('2026-11-10T15:00:00Z');
    const query = vi.fn(async (sql: string) =>
      sql.includes('FROM affiliate_photo_reviews') ? [{ cedula: '222', decision: 'approved', reviewedAt, reviewedByCedula: '900' }] : undefined,
    );
    const existing = vi.fn(async (keys: string[]) => new Set(keys.filter((k) => !k.includes('/333.jpg'))));
    const n = await inCampaign(() => reconnectAffiliatePhotos(query, ['111', '222', '333'], existing));

    expect(n).toBe(2);
    expect(existing).toHaveBeenCalledWith(['c7/afiliados/111.jpg', 'c7/afiliados/222.jpg', 'c7/afiliados/333.jpg']);
    const pending = query.mock.calls.find(([sql]) => sql.includes("'uploaded'"));
    expect(pending?.[1]).toEqual(['111', 'c7/afiliados/111.jpg']);
    const reviewed = query.mock.calls.find(([sql]) => sql.includes('"reviewedByCedula" = $5'));
    expect(reviewed?.[1]).toEqual(['222', 'c7/afiliados/222.jpg', 'approved', reviewedAt, '900']);
    expect(query.mock.calls.some(([, params]) => JSON.stringify(params ?? []).includes('333'))).toBe(false);
  });

  it('si Amazon falla, no revienta la carga: no cambia nada', async () => {
    const query = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const n = await inCampaign(() =>
      reconnectAffiliatePhotos(query, ['111'], async () => {
        throw new Error('sin conexión');
      }),
    );
    expect(n).toBe(0);
    expect(query).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
