import { describe, expect, it, vi } from 'vitest';
import { CampaignVerifyService } from './campaign-verify.service.js';
import { effectiveStatusSql } from './verify-rules.js';

// Hallazgo n.º 160: al arrancar, lo decidido sin destino tomaba el destino de hoy y lo decidido con la huella de antes
// pasaba a la nueva. Con un respaldo de antes del 24 y 28 nov restaurado, eso volvía «verificado» para el destino de
// hoy lo que nadie de ahí revisó, aunque la foto, el nacimiento o el sexo hubieran cambiado.
describe('verificar antes de integrar, al arrancar', () => {
  it('no cambia lo decidido: solo quita las verificaciones de campañas que ya no están', async () => {
    const query = vi.fn(async () => []);
    const tenancy = {
      findCampaign: () => ({ id: 3 }),
      listCampaigns: () => [{ id: 3 }],
    };
    const service = new CampaignVerifyService(
      { query } as never,
      tenancy as never,
      {} as never,
    );
    await service.onApplicationBootstrap();
    const sql = (query.mock.calls as unknown as string[][]).map((c) => c[0]);
    expect(
      sql.some((q) => /UPDATE[\s\S]*campaign_verify_records/.test(q)),
    ).toBe(false);
    expect(sql).toHaveLength(1);
    expect(sql[0]).toContain('FROM public.campaign_verify_setups');
  });

  it('lo decidido sin destino, o para otro, queda por verificar', () => {
    const status = effectiveStatusSql('v', 'p', '7');
    expect(status).toContain(
      `WHEN v.status <> 'pending' AND v."destinationId" IS DISTINCT FROM 7 THEN 'pending'`,
    );
  });
});
