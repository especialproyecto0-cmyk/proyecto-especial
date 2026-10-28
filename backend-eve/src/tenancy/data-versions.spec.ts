import { describe, it, expect, vi } from 'vitest';
import { lastValueFrom, of, throwError } from 'rxjs';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  DataVersions,
  DataVersionInterceptor,
  changesData,
} from './data-versions.js';
import { tenantStorage } from './tenant-context.js';
import type { TenancyService } from './tenancy.service.js';

function setup() {
  const query = vi.fn().mockResolvedValue([]);
  const versions = new DataVersions(
    { query } as unknown as DataSource,
    {
      listCampaigns: () => [{ id: 1 }, { id: 2 }],
    } as unknown as TenancyService,
  );
  const bumped = () =>
    query.mock.calls
      .filter(([sql]) =>
        String(sql).includes('INSERT INTO public.campaign_data_versions'),
      )
      .map(([, params]) => (params as number[][])[0]);
  const interceptor = new DataVersionInterceptor(versions);
  // Una petición dentro de esa campaña (o sin ninguna); el handler responde
  // "listo" o falla
  async function request(
    method: string,
    path: string,
    opts: { campaignId?: number; role?: string; fails?: boolean } = {},
  ) {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method,
          path,
          user: opts.role ? { role: opts.role } : undefined,
        }),
      }),
    } as unknown as ExecutionContext;
    const handler: CallHandler = {
      handle: () =>
        opts.fails ? throwError(() => new Error('falló')) : of('listo'),
    };
    const run = () => lastValueFrom(interceptor.intercept(context, handler));
    const result =
      opts.campaignId === undefined
        ? run()
        : tenantStorage.run(
            { campaignId: opts.campaignId, dataSource: {} as DataSource },
            run,
          );
    return result.catch((err: Error) => err.message);
  }
  return { versions, query, bumped, request };
}

describe('Versión de los datos de cada campaña', () => {
  it('sin cambios todavía, es 0', async () => {
    expect(await setup().versions.current(1)).toBe('0');
  });

  it('qué peticiones cambian datos', () => {
    expect(changesData('POST', '/affiliates/upload')).toBe(true);
    expect(changesData('DELETE', '/leaders/9')).toBe(true);
    // Subir el Excel de un digitador sí cambia datos; revisarlo no
    expect(changesData('POST', '/digitizer/excel/import')).toBe(true);
    expect(changesData('POST', '/digitizers/DIG-1/excel/import')).toBe(true);
    for (const [method, path] of [
      ['POST', '/digitizer/excel/check'],
      ['POST', '/digitizers/DIG-1/excel/check'],
      ['GET', '/affiliates/report-data'],
      ['PATCH', '/users/heartbeat'],
      ['POST', '/calls'],
      ['POST', '/calls/bulk-upload'],
      ['POST', '/auth/login'],
      ['POST', '/report-formats'],
    ])
      expect(changesData(method, path)).toBe(false);
  });

  it('un cambio que salió bien la sube, solo en su campaña, y ANTES de responder', async () => {
    const { bumped, request, query } = setup();
    let finishBump: () => void = () => undefined;
    query.mockImplementationOnce(
      () => new Promise((resolve) => (finishBump = () => resolve([]))),
    );
    let answered = false;
    const pending = request('POST', '/affiliates/upload', {
      campaignId: 2,
    }).then((r) => {
      answered = true;
      return r;
    });
    await vi.waitFor(() => expect(query).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(answered).toBe(false); // todavía anotando: no ha respondido
    finishBump();
    expect(await pending).toBe('listo');
    await request('DELETE', '/leaders/9', { campaignId: 1 });
    expect(bumped()).toEqual([[2], [1]]);
  });

  it('no la suben: consultar, un cambio que falló, el latido ni registrar llamadas', async () => {
    const { bumped, request } = setup();
    await request('GET', '/affiliates/report-data', { campaignId: 1 });
    expect(
      await request('POST', '/affiliates/upload', {
        campaignId: 1,
        fails: true,
      }),
    ).toBe('falló');
    await request('PATCH', '/users/heartbeat', { campaignId: 1 });
    await request('POST', '/calls', { campaignId: 1 });
    expect(bumped()).toEqual([]);
  });

  it('el Super Admin (sin campaña) puede tocar cualquiera: sube todas', async () => {
    const { bumped, request } = setup();
    await request('POST', '/platform/campaigns/2/integrate', {
      role: 'superadmin',
    });
    expect(bumped()).toEqual([[1, 2]]);
  });

  it('si no se pudo anotar, la petición igual sale bien (lo guardado vence en 30 s)', async () => {
    const { query, request } = setup();
    query.mockRejectedValue(new Error('base ocupada'));
    expect(await request('PATCH', '/affiliates/1', { campaignId: 1 })).toBe(
      'listo',
    );
  });
});
