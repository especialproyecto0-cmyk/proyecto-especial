import { describe, it, expect, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { MAX_GEOCODE_MISSES, NEEDS_FIX_SQL, RETRY_LATER_SQL, RETRY_READY_SQL, nextMisses } from './geocode-retry.js';
import { PedagogyService } from './pedagogy.service.js';
import { GOOGLE_OFF_MESSAGE } from '../google-maps/google-usage.service.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

// Hallazgos n.º 22 y 23 (punto 72): Pedagogía › ubicar líderes respeta el Google apagado de la campaña, y
// «Reintentar» no vuelve a pagar sin tope las direcciones que Google no encuentra.

describe('nextMisses: cuántas veces seguidas Google no encontró la misma dirección', () => {
  const before = { geocodedAddress: 'CALLE 1 #2-3', geocodeMisses: 2 };
  it('la encontró: vuelve a 0', () => expect(nextMisses(before, 'CALLE 1 #2-3', true)).toBe(0));
  it('la misma dirección otra vez: suma una', () => expect(nextMisses(before, 'CALLE 1 #2-3', false)).toBe(3));
  it('la corrigieron: empieza en 1', () => expect(nextMisses(before, 'CALLE 1 #2-4', false)).toBe(1));
  it('primera vez (o de antes de contar): 1', () => {
    expect(nextMisses(undefined, 'CALLE 1 #2-3', false)).toBe(1);
    expect(nextMisses({ geocodedAddress: 'CALLE 1 #2-3', geocodeMisses: null }, 'CALLE 1 #2-3', false)).toBe(1);
  });
  it('las reglas: 3 veces y un día', () => {
    expect(MAX_GEOCODE_MISSES).toBe(3);
    expect(NEEDS_FIX_SQL).toContain('>= 3');
    expect(RETRY_READY_SQL).toContain(`<= now() - interval '1 day'`);
    expect(RETRY_LATER_SQL).toContain(`> now() - interval '1 day'`);
  });
});

describe('Pedagogía › ubicar líderes con Google apagado para la campaña', () => {
  function build(enabled: boolean) {
    const jobs = { tryStart: vi.fn(async () => true), runApart: vi.fn(), status: vi.fn(), progress: vi.fn(), finish: vi.fn() };
    const google = { campaign: vi.fn(async () => ({ enabled, nightly: false, lastNightlyDay: null })), pool: vi.fn() };
    const none = {} as never;
    const service = new PedagogyService(none, none, none, none, none, none, jobs as never, undefined, google as never);
    return { service, jobs, google };
  }
  const inCampaign = <T>(fn: () => Promise<T>) => tenantStorage.run({ campaignId: 4, dataSource: {} as DataSource }, fn);

  it('apagado: 403 con el aviso de Transporte, sin arrancar ni tomar cupo', async () => {
    const { service, jobs, google } = build(false);
    const run = inCampaign(() => service.startGeocodingLeaders(['11']));
    await expect(run).rejects.toThrow(ForbiddenException);
    await expect(inCampaign(() => service.startGeocodingLeaders(['11']))).rejects.toThrow(GOOGLE_OFF_MESSAGE);
    expect(google.campaign).toHaveBeenCalledWith(4);
    expect(jobs.tryStart).not.toHaveBeenCalled();
    expect(google.pool).not.toHaveBeenCalled();
  });

  it('prendido: arranca como siempre', async () => {
    const { service, jobs } = build(true);
    await expect(inCampaign(() => service.startGeocodingLeaders(['11']))).resolves.toEqual({ started: true });
    expect(jobs.tryStart).toHaveBeenCalledWith('geocode-pedagogy:4');
    expect(jobs.runApart).toHaveBeenCalledTimes(1);
  });
});
