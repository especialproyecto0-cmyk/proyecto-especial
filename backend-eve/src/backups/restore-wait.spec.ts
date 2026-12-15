import { describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { BackupsService, RESTORE_BUSY } from './backups.service.js';
import { CAMPAIGN_IN_USE, TenancyService } from '../tenancy/tenancy.service.js';

const lockTimeout = () => Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' });

// Tanda A4, hallazgos n.º 170 y 177 de la sesión A
describe('restaurar y borrar una campaña en uso', () => {
  it('restaurar no espera sin fin: a lo más 60 s, y dice por qué; mientras tanto la campaña queda «restaurándose»', async () => {
    const queries: string[] = [];
    const qr = {
      connect: vi.fn(),
      release: vi.fn(),
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.includes('pg_advisory_xact_lock')) throw lockTimeout();
        return [];
      }),
    };
    const marks: Array<[number[], boolean]> = [];
    const tenancy = { markRestoring: (ids: number[], on: boolean) => void marks.push([ids, on]) };
    const service = new BackupsService(tenancy as never, { createQueryRunner: () => qr } as never);
    const load = (service as unknown as { load: (...args: unknown[]) => Promise<unknown> }).load.bind(service);
    await expect(load(Buffer.from(''), { campaigns: [] }, [5], false)).rejects.toThrow(RESTORE_BUSY);
    expect(queries).toContain("SET LOCAL lock_timeout = '60s'");
    expect(marks).toEqual([
      [[5], true],
      [[5], false],
    ]);
    expect(qr.release).toHaveBeenCalled();
  });

  it('borrar una campaña tampoco espera sin fin', async () => {
    const queries: string[] = [];
    const main = {
      transaction: async (fn: (m: unknown) => Promise<unknown>) =>
        fn({
          query: async (sql: string) => {
            queries.push(sql);
            if (sql.startsWith('DROP SCHEMA')) throw lockTimeout();
            return [];
          },
          delete: vi.fn(),
        }),
    };
    const tenancy = new TenancyService(main as never);
    const err = await tenancy.deleteCampaign(5).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as Error).message).toBe(CAMPAIGN_IN_USE);
    expect(queries[0]).toBe("SET LOCAL lock_timeout = '60s'");
  });

  it('la marca de «restaurándose» se cuenta por campaña', () => {
    const tenancy = new TenancyService({} as never);
    tenancy.markRestoring([5, 6], true);
    tenancy.markRestoring([5], true);
    tenancy.markRestoring([5, 6], false);
    expect(tenancy.isRestoring(5)).toBe(true);
    expect(tenancy.isRestoring(6)).toBe(false);
    tenancy.markRestoring([5], false);
    expect(tenancy.isRestoring(5)).toBe(false);
  });
});
