import { describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { TenancyService } from './tenancy.service.js';
import { Campaign } from './campaign.entity.js';

// Hallazgo n.º 91: si una campaña quedaba en la lista sin su tabla de cuentas (un momento al crearla o al borrarla, o
// si eso fallaba a medias), la búsqueda del usuario fallaba para todas: nadie de ninguna campaña podía entrar.
describe('encontrar de qué campaña es un usuario', () => {
  function tenancy() {
    const campaigns = [
      { id: 1, name: 'Uno', active: true },
      { id: 2, name: 'A medio borrar', active: true },
      { id: 3, name: 'Tres', active: true },
    ] as Campaign[];
    const query = vi.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('UNION ALL') || sql.includes('"campaign_2".users')) {
        throw Object.assign(
          new Error('relation "campaign_2.users" does not exist'),
          { code: '42P01' },
        );
      }
      if (sql.includes('"campaign_3".users') && params[0] === 'ana.tres')
        return [{ '?column?': 1 }];
      return [];
    });
    const main = {
      query,
      getRepository: () => ({
        find: vi.fn().mockResolvedValue(campaigns),
        findOneBy: vi.fn().mockResolvedValue(null), // no es el Super Admin
        save: vi.fn(async (row: object) => row), // el modo discreto (refreshLook)
      }),
    } as unknown as DataSource;
    return { service: new TenancyService(main), query };
  }

  it('una campaña sin su tabla de cuentas no deja sin entrar a las demás', async () => {
    const { service } = tenancy();
    await service.refreshCampaigns();
    const found = await service.locateUsername('ana.tres');
    expect(found).toMatchObject({ kind: 'campaign', campaign: { id: 3 } });
  });

  it('un usuario que no está en ninguna sigue sin encontrarse (sin errores)', async () => {
    const { service } = tenancy();
    await service.refreshCampaigns();
    await expect(service.locateUsername('nadie')).resolves.toBeNull();
  });
});
