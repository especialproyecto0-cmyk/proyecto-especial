import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { CensusSwitchService, OFF_PART, switchKey } from './census-switch.service.js';
import { CLEAR_CROSS, CROSS_COLUMNS, STILL_CROSSED, WALK_COLUMNS, clearCrossIfCensusOff } from '../census/census-switch.js';
import { InMemoryJobs } from '../jobs/platform-jobs.service.js';
import { PlatformService } from './platform.service.js';
import { AutoCrossService } from '../census/auto-cross.service.js';

// Quitarle o devolverle el censo a una campaña (punto 67, ADR 0018). La base es de mentiras:
// los afiliados de una campaña en memoria, y lo que hacen las consultas de quitar el cruce.

type Row = { personCedula: string; crossStatus: string; votingPlace: string | null; votingTable: string | null };

function world(opts: { affiliates?: number; crossed?: number; censusEnabled?: boolean } = {}) {
  const campaign = { id: 3, name: 'Concejo Norte', type: 'concejal', censusEnabled: opts.censusEnabled ?? true, censusOffAt: null as Date | null };
  const rows: Row[] = Array.from({ length: opts.affiliates ?? 12_000 }, (_, i) => {
    const crossed = i < (opts.crossed ?? opts.affiliates ?? 12_000);
    return { personCedula: String(1000 + i), crossStatus: crossed ? 'found' : 'not_crossed', votingPlace: crossed ? 'PUESTO' : null, votingTable: crossed ? '5' : null };
  });
  const stillCrossed = () => rows.filter((r) => r.crossStatus !== 'not_crossed' || r.votingPlace || r.votingTable);
  const sqls: string[] = [];
  const main = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      sqls.push(sql);
      if (sql.includes('FROM public.platform_jobs')) return [];
      if (sql.startsWith('SELECT count(*)::int AS n FROM')) return [{ n: stillCrossed().length }];
      if (sql.includes('WITH part AS')) {
        expect(params).toEqual([3]);
        if (campaign.censusEnabled) return [{ n: 0 }];
        const part = stillCrossed().slice(0, OFF_PART);
        for (const r of part) Object.assign(r, { crossStatus: 'not_crossed', votingPlace: null, votingTable: null });
        return [{ n: part.length }];
      }
      throw new Error(`consulta inesperada: ${sql}`);
    }),
  };
  const tenancy = {
    findCampaignFresh: vi.fn(async (id: number) => (id === 3 ? campaign : undefined)),
    updateCampaign: vi.fn(async (_id: number, patch: Partial<typeof campaign>) => Object.assign(campaign, patch)),
    run: vi.fn(async <T>(_id: number, fn: () => Promise<T>) => fn()),
  };
  const census = {
    crossAffiliates: vi.fn(async () => {
      for (const r of rows) Object.assign(r, { crossStatus: 'found', votingPlace: 'PUESTO', votingTable: '5' });
      return { total: rows.length, found: rows.length - 7, notFound: 7, extraApplied: 0 };
    }),
  };
  const platform = { censusCrossStats: vi.fn(async () => [{ id: 3, name: campaign.name, censusEnabled: campaign.censusEnabled, total: rows.length }]) };
  const sensitive = { record: vi.fn(async () => 1) };
  const dataVersions = { bump: vi.fn(async () => undefined) };
  const jobs = new InMemoryJobs();
  const service = new CensusSwitchService(
    tenancy as never,
    main as never,
    census as never,
    platform as never,
    jobs as never,
    sensitive as never,
    dataVersions as never,
  );
  service.lateBatchMs = 0;
  const superadmin = { username: 'superadmin' };
  const finished = () => vi.waitFor(async () => expect((await service.status(3)).state).toBe('done'));
  return { campaign, rows, stillCrossed, sqls, main, tenancy, census, sensitive, dataVersions, jobs, service, superadmin, finished };
}

describe('Quitarle o devolverle el censo a una campaña (punto 67)', () => {
  it('lo que se borra es todo lo que llena el cruce, y deja «Sin cruzar»', () => {
    for (const c of CROSS_COLUMNS) {
      expect(CLEAR_CROSS).toContain(`"${c}" = NULL`);
      expect(STILL_CROSSED).toContain(`"${c}" IS NOT NULL`);
    }
    expect(CLEAR_CROSS).toContain(`"crossStatus" = 'not_crossed'`);
    expect(CLEAR_CROSS).toContain(`"crossedAt" = NULL`);
    // También la distancia a pie: su llave lleva dónde queda el puesto (por validar n.º 8 de la fase 4)
    expect([...WALK_COLUMNS]).toEqual(['walkMeters', 'walkSeconds', 'walkKey', 'walkAt']);
    for (const c of WALK_COLUMNS) {
      expect(CLEAR_CROSS).toContain(`"${c}" = NULL`);
      expect(STILL_CROSSED).toContain(`"${c}" IS NOT NULL`);
    }
  });

  it('«Quitarle el censo»: primero la marca, después por partes a todos, y queda en tu Historial', async () => {
    const w = world({ affiliates: 12_000 });
    const res = await w.service.turnOff(3, w.superadmin);
    expect(res).toEqual({ started: true, total: 12_000 });
    // La marca va antes que cualquier borrado: desde ahí nadie la cruza
    expect(w.tenancy.updateCampaign).toHaveBeenCalledWith(3, expect.objectContaining({ censusEnabled: false }));
    expect(w.campaign.censusOffAt).toBeInstanceOf(Date);
    await w.finished();
    expect(w.stillCrossed()).toHaveLength(0);
    // 12.000 de a 5.000: tres partes y la que dice que no queda nadie, más el repaso final
    expect(w.sqls.filter((s) => s.includes('WITH part AS')).length).toBe(5);
    expect(await w.service.status(3)).toEqual({ state: 'done', done: 12_000, total: 12_000 });
    expect(w.dataVersions.bump).toHaveBeenCalledWith([3]);
    expect(w.sensitive.record).toHaveBeenCalledTimes(1);
    const [entry, ctx] = w.sensitive.record.mock.calls[0] as unknown as [Record<string, unknown>, Record<string, unknown>];
    expect(entry).toMatchObject({ kind: 'config', title: 'Le quitó el cruce con el censo', tags: ['Solo lo ves tú'] });
    expect(entry.facts).toEqual([['Afiliados que quedan sin puesto', '12.000']]);
    expect(ctx).toEqual({ campaignId: 3, superadmin: w.superadmin });
  });

  it('ya sin censo (ej. se cayó a mitad): termina de quitar lo que quedó, sin volver a anotarlo', async () => {
    const w = world({ affiliates: 30, crossed: 12, censusEnabled: false });
    await w.service.turnOff(3, w.superadmin);
    await w.finished();
    expect(w.tenancy.updateCampaign).not.toHaveBeenCalled();
    expect(w.sensitive.record).not.toHaveBeenCalled();
    expect(w.stillCrossed()).toHaveLength(0);
    expect((await w.service.status(3)).done).toBe(12);
  });

  it('no se pisan: mientras se quita, ni otro «Quitar» ni «Devolver»', async () => {
    const w = world();
    await w.jobs.tryStart(switchKey(3));
    await expect(w.service.turnOff(3, w.superadmin)).rejects.toThrow(ConflictException);
    w.campaign.censusEnabled = false;
    await expect(w.service.turnOn(3, w.superadmin)).rejects.toThrow(ConflictException);
    expect(w.tenancy.updateCampaign).not.toHaveBeenCalled();
  });

  it('una campaña que no existe', async () => {
    const w = world();
    await expect(w.service.turnOff(99, w.superadmin)).rejects.toThrow('Esa campaña no existe');
    await expect(w.service.turnOn(99, w.superadmin)).rejects.toThrow('Esa campaña no existe');
  });

  it('«Devolverle el censo»: la habilita, la cruza de una vez y queda en tu Historial con lo que cruzó', async () => {
    const w = world({ affiliates: 40, crossed: 0, censusEnabled: false });
    const res = await w.service.turnOn(3, w.superadmin);
    expect(res).toEqual({ id: 3, name: 'Concejo Norte', crossed: true, found: 33, notFound: 7, total: 40 });
    expect(w.campaign).toMatchObject({ censusEnabled: true, censusOffAt: null });
    // La marca antes del cruce (si no, el cruce lo rechazaría)
    expect(w.tenancy.updateCampaign.mock.invocationCallOrder[0]).toBeLessThan(w.census.crossAffiliates.mock.invocationCallOrder[0]);
    expect(w.sensitive.record.mock.calls[0]).toMatchObject([
      { kind: 'config', title: 'Le devolvió el cruce con el censo', tags: ['Solo lo ves tú'], facts: [['En censo', '33'], ['No encontrados', '7']] },
      { campaignId: 3 },
    ]);
    // Se suelta: se puede volver a quitar
    expect(await w.jobs.tryStart(switchKey(3))).toBe(true);
  });

  it('si al devolverlo no se puede cruzar, igual queda con el censo y dice por qué', async () => {
    const w = world({ censusEnabled: false });
    w.census.crossAffiliates.mockRejectedValueOnce(new Error('Falta el archivo divipol.DBF. Súbelo primero.'));
    const res = await w.service.turnOn(3, w.superadmin);
    expect(res).toEqual({ id: 3, name: 'Concejo Norte', crossed: false, error: 'Falta el archivo divipol.DBF. Súbelo primero.' });
    expect(w.campaign.censusEnabled).toBe(true);
    expect(await w.jobs.tryStart(switchKey(3))).toBe(true);
  });

  it('devolverle el censo a una que ya lo tiene no hace nada', async () => {
    const w = world();
    await expect(w.service.turnOn(3, w.superadmin)).rejects.toThrow(BadRequestException);
    expect(w.census.crossAffiliates).not.toHaveBeenCalled();
  });

  it('la lista de Censo dice a cuál se le está quitando, y cuánto va', async () => {
    const w = world();
    w.main.query.mockImplementationOnce(async () => [
      { key: 'census-switch:3', progress: { kind: 1, state: 1, done: 5000, total: 12000 } },
      { key: 'census-switch:8', progress: { kind: 2, state: 1 } },
    ]);
    const rows = await w.service.crossStats();
    expect(rows[0]).toMatchObject({ id: 3, removing: { done: 5000, total: 12000 } });
  });

  it('lo que entra a una campaña sin censo (integrar, restaurar) pierde el cruce en la misma transacción', async () => {
    const q = { query: vi.fn(async () => undefined) };
    await clearCrossIfCensusOff(q, '"campaign_3"', 3);
    const [sql, params] = q.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('UPDATE "campaign_3".affiliates SET');
    expect(sql).toContain('WHERE NOT COALESCE((SELECT c."censusEnabled" FROM public.campaigns c WHERE c.id = $1), true)');
    expect(params).toEqual([3]);
  });
});

describe('Super Admin › Censo con campañas sin censo (punto 67)', () => {
  function platformWith(campaigns: Array<{ id: number; name: string; censusEnabled: boolean }>) {
    const census = { crossAffiliates: vi.fn(async () => ({ total: 10, found: 9, notFound: 1, extraApplied: 0 })) };
    const tenancy = { refreshCampaigns: vi.fn(async () => campaigns), run: vi.fn(async <T>(_id: number, fn: () => Promise<T>) => fn()) };
    const service = new PlatformService(tenancy as never, {} as never, {} as never, {} as never, {} as never, census as never, {} as never);
    return { service, census };
  }

  it('«Cruzar todas» se salta las que están sin censo y lo dice', async () => {
    const { service, census } = platformWith([
      { id: 1, name: 'Con censo', censusEnabled: true },
      { id: 2, name: 'Sin censo', censusEnabled: false },
    ]);
    const res = await service.crossAllCampaigns();
    expect(res).toEqual([
      { id: 1, name: 'Con censo', ok: true, found: 9, notFound: 1, total: 10 },
      { id: 2, name: 'Sin censo', ok: true, skipped: true },
    ]);
    expect(census.crossAffiliates).toHaveBeenCalledTimes(1);
  });

  it('«Cruzar solo esta» no cruza una sin censo', async () => {
    const { service, census } = platformWith([{ id: 2, name: 'Sin censo', censusEnabled: false }]);
    await expect(service.crossCampaign(2)).rejects.toThrow('«Sin censo» está sin censo: devuélveselo para cruzarla.');
    expect(census.crossAffiliates).not.toHaveBeenCalled();
  });

  it('una Edil sin censo no se cruza sola después de cargar', () => {
    const tenancy = { findCampaign: (id: number) => ({ id, type: 'edil', censusEnabled: id !== 5 }) };
    const auto = new AutoCrossService(tenancy as never, {} as never);
    const spy = vi.spyOn(globalThis, 'setImmediate');
    auto.schedule(5);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
