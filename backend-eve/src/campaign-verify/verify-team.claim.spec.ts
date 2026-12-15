import { describe, expect, it, vi } from 'vitest';
import { VerifyTeamService, CLAIM_BUSY } from './verify-team.service.js';

// Tanda A4, hallazgo n.º 173: «Pedir paquete» esperaba el candado sin tiempo máximo, con una de las conexiones que
// comparten todas las campañas tomada; muchos pedidos a la vez las acababan
describe('pedir paquete cuando otro está apartando el suyo', () => {
  it('espera el candado como mucho 5 s y le dice que vuelva a intentar', async () => {
    const queries: string[] = [];
    const m = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.includes('pg_advisory_xact_lock')) throw Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' });
        return [];
      }),
    };
    const main = { transaction: (fn: (q: typeof m) => unknown) => fn(m) };
    const service = new VerifyTeamService(main as never, {} as never, {} as never);
    const access = { sourceId: 7, S: 'campaign_7', user: { username: 'v' }, setup: { idleDays: 3 }, pins: [], inTeam: false };
    await expect((service as unknown as { claimPacket: (a: unknown) => Promise<boolean> }).claimPacket(access)).rejects.toThrow(CLAIM_BUSY);
    expect(queries[0]).toBe("SET LOCAL lock_timeout = '5s'");
  });
});
