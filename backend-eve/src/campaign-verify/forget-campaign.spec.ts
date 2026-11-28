import { describe, expect, it, vi } from 'vitest';
import { CampaignVerifyService } from './campaign-verify.service.js';

// Por validar n.º 6 de la fase 4: al eliminar una campaña, su verificación se va (la que la revisaba y la que revisaba
// ella), para que si se restaura no quede abierta otra vez para quienes la verificaban
describe('Verificar otra campaña: al eliminar una campaña', () => {
  it('quita la verificación donde era de origen y donde era destino, con su equipo, paquetes y coordinadores fijos', async () => {
    const sql: Array<[string, unknown[]]> = [];
    const m = {
      query: vi.fn(async (q: string, params: unknown[] = []) => {
        sql.push([q.replace(/\s+/g, ' '), params]);
        // La campaña 7 era destino de la 4
        return q.includes('SELECT "sourceId"') ? [{ sourceId: 4 }] : [];
      }),
    };
    const service = new CampaignVerifyService(
      m as never,
      {} as never,
      {} as never,
    );
    await service.forgetCampaign(7, m as never);
    expect(sql[0][0]).toContain(
      'WHERE "sourceId" = $1 OR "destinationId" = $1',
    );
    const deletes = sql.slice(1);
    expect(deletes.map(([q]) => q.match(/public\.(\w+)/)?.[1])).toEqual([
      'campaign_verify_assignments',
      'campaign_verify_team',
      'campaign_verify_holds',
      'campaign_verify_setups',
    ]);
    for (const [, params] of deletes) expect(params).toEqual([[7, 4]]);
  });
});
