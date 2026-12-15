import { describe, expect, it, vi } from 'vitest';
import { CampaignOpsService } from './campaign-ops.service.js';

// Hallazgo n.º 86: con «Verificar antes de integrar», si el origen cambiaba los datos o la foto de una persona aprobada
// mientras la integración copiaba, a la campaña destino le llegaba lo cambiado y no lo que se aprobó.
describe('integrar lo aprobado', () => {
  it('lo aprobado se traba en el origen (de a partes) antes de volver a mirarlo y copiarlo', async () => {
    const approved = new Set(
      Array.from({ length: 12_000 }, (_, i) => String(1_000_000 + i)),
    );
    const verify = { approved: vi.fn(async () => approved) };
    const service = new CampaignOpsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      verify as never,
    );
    const query = vi.fn(async () => []);
    await (
      service as unknown as {
        lockApproved: (m: unknown, id: number, src: string) => Promise<void>;
      }
    ).lockApproved({ query }, 5, '"campaign_5"');
    expect(verify.approved).toHaveBeenCalledWith(5, { query });
    const calls = query.mock.calls as unknown as Array<[string, string[][]]>;
    expect(calls).toHaveLength(2);
    for (const [sql] of calls)
      expect(sql).toBe(
        'SELECT 1 FROM "campaign_5".persons WHERE cedula = ANY($1) FOR SHARE',
      );
    expect(calls[0][1][0]).toHaveLength(10_000);
    expect(calls[1][1][0]).toHaveLength(2_000);
  });

  it('las fotos se escogen dentro de la integración, con lo aprobado trabado', async () => {
    const { readFileSync } = await import('node:fs');
    const code = readFileSync(
      new URL('./campaign-ops.service.ts', import.meta.url),
      'utf8',
    );
    const integrate = code.slice(
      code.indexOf('  async integrate('),
      code.indexOf('// ---- Integrar como trabajo del servidor'),
    );
    const lock = integrate.indexOf('this.lockApproved(m, source.id, src)');
    const plan = integrate.indexOf(
      'this.sourceToIntegrate(m, source, verified)',
    );
    const photos = integrate.indexOf(
      'photosToCopy(m, source.id, destination.id',
    );
    const commit = integrate.indexOf(
      '// 6. Las fotos de la persona, en segundo plano',
    );
    expect(lock).toBeGreaterThan(0);
    expect(lock).toBeLessThan(plan);
    expect(photos).toBeGreaterThan(plan);
    expect(photos).toBeLessThan(commit);
  });
});
