import { describe, expect, it, vi } from 'vitest';
import { CampaignVerifyService } from './campaign-verify.service.js';

// Hallazgo n.º 97: al verificar personas de otra campaña, el aviso «el mismo celular (o la misma dirección) lo tienen N
// personas» contaba también a personas que la otra campaña ya quitó.
describe('los avisos de celular y dirección repetidos', () => {
  it('cuentan solo a la gente que hoy se verifica en la campaña de origen', async () => {
    const sql: string[] = [];
    const query = vi.fn(async (q: string) => {
      sql.push(q.replace(/\s+/g, ' '));
      return [];
    });
    const tenancy = { findCampaign: () => ({ name: 'Destino' }) };
    const service = new CampaignVerifyService(
      { query } as never,
      tenancy as never,
      {} as never,
    );
    await service.alertsFor(5, 9, ['111']);
    const phones = sql.find((q) => q.includes('x.phone'));
    const addresses = sql.find((q) => q.includes('x.address'));
    for (const q of [phones, addresses]) {
      expect(q).toBeDefined();
      expect(q).toContain(
        'EXISTS (SELECT 1 FROM "campaign_5".coordinators c WHERE c."personCedula" = x.cedula)',
      );
      expect(q).toContain(
        'EXISTS (SELECT 1 FROM "campaign_5".leaders l WHERE l."personCedula" = x.cedula)',
      );
      expect(q).toContain(
        'FROM "campaign_5".affiliates a JOIN "campaign_5".leaders al',
      );
    }
  });
});
