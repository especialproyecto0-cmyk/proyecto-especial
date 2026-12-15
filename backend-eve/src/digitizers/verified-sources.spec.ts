import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { DigitizersService } from './digitizers.service.js';

// Hallazgo n.º 81: con «Verificar antes de integrar», el Admin de la campaña que verifica seguía viendo en el historial
// de sus digitadores la cédula y el nombre de las personas de la otra campaña después de que el Super Admin apagaba la
// verificación o suspendía la campaña de origen.
describe('lo verificado de otra campaña, en el historial del digitador', () => {
  function service(
    campaigns: Record<number, { name: string; active: boolean }>,
    enabledSources: number[],
  ) {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('campaign_verify_setups')) {
        // La consulta tiene que pedir solo las prendidas
        expect(sql).toContain('AND enabled');
        return enabledSources.map((sourceId) => ({ sourceId }));
      }
      return [{ total: 0 }];
    });
    const tenancy = {
      currentCampaignId: () => 1,
      findCampaign: (id: number) => campaigns[id],
    };
    const none = {} as never;
    const s = new DigitizersService(
      ...([
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
        none,
      ] as const),
      tenancy as never,
      { query } as never,
      none,
    );
    const priv = s as unknown as Record<string, unknown>;
    priv.digitizerByCedula = vi.fn(async () => ({ username: 'dig.uno' }));
    return { s, query };
  }

  it('mientras se verifica, se ve; con la campaña de origen suspendida o la verificación apagada, no', async () => {
    const campaigns = {
      5: { name: 'Origen', active: true },
      6: { name: 'Suspendida', active: false },
    };
    const { s } = service(campaigns, [5, 6]);
    await expect(s.verifiedOn('D1', '2026-12-10', 5, 0)).resolves.toMatchObject(
      { total: 0 },
    );
    await expect(s.verifiedOn('D1', '2026-12-10', 6, 0)).rejects.toThrow(
      NotFoundException,
    );
    // 7 no está entre las prendidas
    await expect(s.verifiedOn('D1', '2026-12-10', 7, 0)).rejects.toThrow(
      'Esa campaña no se verifica para entrar a esta',
    );
  });
});
