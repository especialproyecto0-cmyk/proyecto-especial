import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { lastValueFrom, of, throwError } from 'rxjs';
import {
  activityLines,
  cleanDay,
  cleanMonth,
  countsText,
  DELETION_COUNTS,
  deletionCounts,
  deletionDetail,
  inOut,
  monthRange,
  uploadCounts,
} from './movement-rules.js';
import { MovementsService, movementsFileName, nextDay, previousDay } from './movements.service.js';
import { entryHow } from '../shared/entry-options.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { BackupBeforeInterceptor } from '../backups/backup-before.interceptor.js';

const SRC = join(import.meta.dirname, '..');

describe('Movimientos: los borrados', () => {
  it('cada ruta con respaldo antes de borrar dice qué números guardar', () => {
    const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => f.endsWith('.controller.ts'));
    const reasons = files.flatMap((f) => [...readFileSync(join(SRC, f), 'utf8').matchAll(/@BackupBefore\('([^']+)'\)/g)].map((m) => m[1]));
    expect(reasons.length).toBeGreaterThan(15);
    for (const reason of reasons) expect(DELETION_COUNTS, reason).toHaveProperty([reason]);
  });

  it('Borrar TODO, por lista y un líder: lo que salió, y lo que suma el calendario', () => {
    const all = deletionCounts('Borrar TODO', { deleted: { affiliates: 1200, leaders: 40, coordinators: 3, groups: 2, claimAttempts: 9, removals: 5, persons: 900 } });
    expect(all).toEqual({ affiliatesOut: 1200, leadersOut: 40, coordinatorsOut: 3, groups: 2, persons: 900 });
    expect(inOut(all)).toEqual({ added: 0, removed: 1243 });
    expect(deletionCounts('Borrar afiliados por lista de cédulas', { deleted: 300 })).toEqual({ affiliatesOut: 300 });
    expect(deletionCounts('Borrar un líder con sus afiliados', { deleted: { affiliates: 12, leaders: 1 } })).toEqual({ affiliatesOut: 12, leadersOut: 1 });
    expect(deletionCounts('Eliminar afiliados marcados (Excel de Pedagogía de Afiliados)', { deleted: [{ personCedula: '1' }, { personCedula: '2' }] })).toEqual({
      affiliatesOut: 2,
    });
    // Una ruta nueva sin su línea igual queda, con lo que dijo
    expect(deletionCounts('Algo nuevo', { deleted: 4 })).toEqual({ deleted: 4 });
    expect(countsText(all)).toBe('1.200 afiliados borrados · 40 líderes borrados · 3 coordinadores borrados · 2 grupos · 900 personas sin uso');
  });

  it('el motivo es solo el de la lista (la nota que escribieron no se guarda)', () => {
    expect(deletionDetail({ reason: 'repetido', note: 'Es de JUAN PÉREZ, cédula 123' })).toBe('Motivo: Repetido o error');
    expect(deletionDetail({ reason: 'inventado' })).toBeNull();
    expect(deletionDetail(undefined)).toBeNull();
  });
});

describe('Movimientos: las cargas de Excel', () => {
  it('nuevos, ya estaban, cruces, errores y volvieron a entrar', () => {
    const results = [
      { cedula: '1', success: true, isNew: true },
      { cedula: '2', success: true, isNew: true, returnedAfterRemoval: true },
      { cedula: '3', success: true, isNew: false },
      { cedula: '4', success: false, message: 'Cruzado no ingresado: ya es afiliado del líder con cédula 9' },
      { cedula: '5', success: false, message: 'Falta el Líder' },
    ];
    const counts = uploadCounts('affiliates', results);
    expect(counts).toEqual({ affiliatesIn: 2, existing: 1, crosses: 1, errors: 1, returned: 1 });
    expect(countsText(counts)).toBe('2 afiliados nuevos · 1 ya estaba · 1 cruce (no entró) · 1 con error · 1 volvió a entrar');
    // Sin cédulas en lo que se guarda: solo números
    expect(JSON.stringify(counts)).not.toMatch(/"[0-9]{3,}"/);
  });

  it('un líder nuevo también cuenta su propio afiliado', () => {
    const counts = uploadCounts('leaders', [
      { success: true, isNew: true, selfAffiliate: true },
      { success: true, isNew: true },
    ]);
    expect(counts).toEqual({ leadersIn: 2, affiliatesIn: 1 });
    expect(inOut(counts).added).toBe(3);
  });
});

describe('Movimientos: cómo se dice', () => {
  it('una restauración: cuántos quedaron y cuántos había', () => {
    expect(countsText({ affiliates: 12300, affiliatesBefore: 11000, leaders: 400, leadersBefore: 400 }, 'restauracion')).toBe(
      'Quedaron 12.300 afiliados (antes 11.000) · 400 líderes',
    );
    expect(countsText({ affiliatesBefore: 5 }, 'restauracion')).toBe('Quedaron 0 afiliados (antes 5)');
    expect(countsText({})).toBe('Sin cambios en los registros');
  });

  it('lo uno por uno, por persona y por cómo', () => {
    const lines = activityLines([
      { actorName: 'PEDRO PÉREZ', how: 'digitado', what: 'affiliate', added: 85, removed: 0 },
      { actorName: 'PEDRO PÉREZ', how: 'digitado', what: 'leader', added: 3, removed: 0 },
      { actorName: 'Ana Gómez', how: 'manual', what: 'affiliate', added: 1, removed: 0 },
      { actorName: 'Ana Gómez', how: 'ficha', what: 'affiliate', added: 0, removed: 2 },
      { actorName: 'PEDRO PÉREZ', how: 'excel', what: 'affiliate', added: 120, removed: 0 },
      { actorName: '', how: 'reconstruido', what: 'affiliate', added: 900, removed: 0 },
      { actorName: 'NADIE', how: 'digitado', what: 'affiliate', added: 0, removed: 0 },
    ]);
    expect(lines.map((l) => l.text)).toEqual([
      'PEDRO PÉREZ digitó 85 afiliados y 3 líderes',
      'PEDRO PÉREZ subió su Excel sin internet: 120 afiliados',
      'Ana Gómez creó a mano 1 afiliado',
      'Ana Gómez quitó desde la ficha 2 afiliados',
      '900 afiliados sin «Digitado por» (Excel o a mano)',
    ]);
    expect(lines[0]).toMatchObject({ added: 88, removed: 0 });
  });
});

describe('Movimientos: fechas', () => {
  it('mes y día, con lo de hoy en Colombia si no viene', () => {
    const now = new Date('2026-12-01T03:00:00Z'); // 30 nov, 10 p. m. en Colombia
    expect(cleanMonth(undefined, now)).toBe('2026-11');
    expect(cleanDay('', now)).toBe('2026-11-30');
    expect(() => cleanMonth('2026-13')).toThrow();
    expect(() => cleanDay('2026-02-30')).toThrow();
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-01' });
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    expect(movementsFileName('Concejo Ñuñoa 2026', '2026-11-01', null)).toBe('movimientos-concejo-nunoa-2026-2026-11-01-a-hoy.xlsx');
  });
});

describe('Movimientos: cómo se cuenta lo uno por uno', () => {
  it('a mano, digitado, su Excel; las planillas y lo del Visor van en un solo movimiento', () => {
    expect(entryHow({})).toBe('manual');
    expect(entryHow({ adminName: 'Ana' })).toBe('manual');
    expect(entryHow({ enteredBy: { username: 'p', name: 'Pedro' } })).toBe('digitado');
    expect(entryHow({ enteredBy: { username: 'p', name: 'Pedro' }, via: 'excel' })).toBe('excel');
    expect(entryHow({ enteredBy: { username: 'p', name: 'Pedro' }, seenByAdmin: true, via: 'planilla' })).toBeNull();
    expect(entryHow({ via: 'visor' })).toBeNull();
  });
});

// ---- El servicio, con una base de mentiras ----

type Call = { sql: string; params: unknown[] };
function fakeService(answer: (sql: string, params: unknown[]) => unknown = () => []) {
  const calls: Call[] = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    return answer(sql, params);
  });
  const main = { query, transaction: async (fn: (m: { query: typeof query }) => unknown) => fn({ query }) };
  const tenancy = {
    currentCampaignId: () => tenantStorage.getStore()?.campaignId,
    findCampaign: (id: number) => (id === 7 ? { id: 7, name: 'Concejo' } : undefined),
    listCampaigns: () => [{ id: 7 }],
    refreshCampaigns: async () => [],
  };
  const service = new MovementsService(main as never, tenancy as never);
  return { service, calls };
}
const inCampaign = <T>(fn: () => Promise<T>, user = { username: 'ana', role: 'admin' }) =>
  tenantStorage.run({ campaignId: 7, dataSource: {} as never, user }, fn);

describe('Movimientos: lo que se guarda', () => {
  it('una carga de Excel: quién, el archivo y los números; el líder fijo va con su nombre, nunca con la cédula', async () => {
    const { service, calls } = fakeService((sql) => {
      if (sql.includes('FROM campaign_7.users')) return [{ name: 'ANA GÓMEZ' }];
      if (sql.includes('FROM campaign_7.persons WHERE cedula')) return [{ name: 'CARLOS RUIZ' }];
      return [];
    });
    await service.recordUpload(7, 'affiliates', [{ cedula: '1045000111', success: true, isNew: true }], {
      body: { leaderCedula: '1045999888' },
      file: { originalname: 'afiliados_sur.xlsx' },
      user: { username: 'ana', role: 'admin' },
    });
    const insert = calls.find((c) => c.sql.includes('INSERT INTO public.campaign_movements'))!;
    expect(insert.params.slice(3, 10)).toEqual(['carga', 'Subió un Excel de afiliados', 'ANA GÓMEZ', 'admin', 'afiliados_sur.xlsx', 1, 0]);
    expect(insert.params[10]).toBe('{"affiliatesIn":1}');
    expect(insert.params[11]).toBe('Todos para el líder CARLOS RUIZ');
    expect(JSON.stringify(insert.params)).not.toContain('1045');
    // Después, el total del día
    expect(calls.some((c) => c.sql.includes('INSERT INTO public.campaign_day_totals'))).toBe(true);
  });

  it('el Super Admin dando soporte queda como él', async () => {
    const { service } = fakeService((sql) => (sql.includes('users') ? [{ name: 'ANA GÓMEZ' }] : []));
    expect(await service.actorFor(7, { username: 'ana', role: 'admin', impersonatedBy: 'superadmin' })).toEqual({
      name: 'superadmin (como ANA GÓMEZ)',
      role: 'superadmin',
    });
  });

  it('lo uno por uno suma en la fila del día y de la persona', async () => {
    const { service, calls } = fakeService();
    await inCampaign(() => service.countEntry('affiliate', 'digitado', { added: 1 }, 'PEDRO PÉREZ'));
    const upsert = calls.find((c) => c.sql.includes('INSERT INTO public.campaign_day_activity'))!;
    expect(upsert.sql).toContain('added = campaign_day_activity.added + EXCLUDED.added');
    expect(upsert.params).toEqual([7, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), 'affiliate', 'digitado', 'PEDRO PÉREZ', 1, 0]);
  });

  it('si la base falla al anotar, la acción sigue (no lanza)', async () => {
    const { service } = fakeService(() => {
      throw new Error('sin base');
    });
    await expect(inCampaign(() => service.countEntry('leader', 'manual', { added: 1 }))).resolves.toBeUndefined();
    await expect(service.record(7, { kind: 'borrado', title: 'Borrar TODO', counts: {} })).resolves.toBeUndefined();
  });
});

describe('Movimientos: una campaña nueva', () => {
  it('empieza sin historia aunque su número se haya usado antes', async () => {
    const { service, calls } = fakeService();
    await service.startFresh(7);
    const deletes = calls.filter((c) => c.sql.startsWith('DELETE FROM public.'));
    expect(deletes.map((c) => c.sql.split(' ')[2])).toEqual([
      'public.campaign_movements',
      'public.campaign_day_activity',
      'public.campaign_day_totals',
      'public.campaign_movement_starts',
    ]);
    expect(deletes.every((c) => c.params[0] === 7)).toBe(true);
    expect(calls.at(-1)!.sql).toContain('INSERT INTO public.campaign_movement_starts');
  });
});

describe('Movimientos: lo de antes, reconstruido', () => {
  it('agrupa por día de Colombia y por quién lo digitó, y suma el total de cada día', async () => {
    const since = new Date('2026-11-10T15:00:00Z');
    const { service, calls } = fakeService((sql) => {
      if (sql.includes('SELECT since, "reconstructedAt"')) return [{ since, reconstructedAt: null }];
      if (sql.includes('UNION ALL'))
        return [
          { what: 'affiliate', day: '2026-11-01', actor: '', n: 100 },
          { what: 'leader', day: '2026-11-01', actor: '', n: 5 },
          { what: 'affiliate', day: '2026-11-03', actor: 'PEDRO PÉREZ', n: 20 },
          { what: 'affiliate', day: '2026-11-10', actor: 'PEDRO PÉREZ', n: 7 },
        ];
      return [];
    });
    await service.reconstruct(7);
    const group = calls.find((c) => c.sql.includes('UNION ALL'))!;
    expect(group.sql).toContain(`AT TIME ZONE 'America/Bogota'`);
    expect(group.params).toEqual([since]);
    const activity = calls.find((c) => c.sql.includes("'reconstruido'"))!;
    expect(activity.params[4]).toEqual([100, 5, 20, 7]);
    const totals = calls.find((c) => c.sql.includes('campaign_day_totals') && c.sql.includes('true, NULL'))!;
    // El día que empezó el registro se mide de verdad; los de antes, sumando
    expect(totals.params).toEqual([7, ['2026-11-01', '2026-11-03'], [100, 120], [5, 5], [0, 0]]);
    expect(calls.some((c) => c.sql.includes('SET "reconstructedAt" = now()'))).toBe(true);
    // Una sola vez
    const before = calls.length;
    await service.reconstruct(7);
    expect(calls.length).toBe(before);
  });

  it('si ya se había reconstruido, no lo vuelve a hacer', async () => {
    const { service, calls } = fakeService((sql) =>
      sql.includes('SELECT since, "reconstructedAt"') ? [{ since: new Date(), reconstructedAt: new Date() }] : [],
    );
    await service.reconstruct(7);
    expect(calls.some((c) => c.sql.includes('UNION ALL'))).toBe(false);
  });
});

describe('Movimientos: el calendario del mes', () => {
  it('cada día con lo que entró y salió por tipo, el total al cierre y el resumen', async () => {
    const now = new Date('2026-11-05T17:00:00Z');
    const { service } = fakeService((sql) => {
      if (sql.includes('SELECT since FROM')) return [{ since: new Date('2026-11-02T15:00:00Z') }];
      if (sql.includes('SELECT min(d)::text')) return [{ day: '2026-10-20' }];
      if (sql.includes('FROM public.campaign_movements WHERE "campaignId" = $1 AND day >= $2::date'))
        return [
          { day: '2026-11-03', kind: 'carga', n: 1, added: 1200, removed: 0 },
          { day: '2026-11-04', kind: 'borrado', n: 1, added: 0, removed: 300 },
        ];
      if (sql.includes('FROM public.campaign_day_activity WHERE "campaignId" = $1 AND day >= $2::date'))
        return [
          { day: '2026-11-01', rebuilt: true, added: 50, removed: 0 },
          { day: '2026-11-03', rebuilt: false, added: 40, removed: 2 },
        ];
      if (sql.includes('FROM public.campaign_day_totals'))
        return [
          { day: '2026-10-31', affiliates: 500, leaders: 10, coordinators: 1, reconstructed: true },
          { day: '2026-11-01', affiliates: 550, leaders: 10, coordinators: 1, reconstructed: true },
          { day: '2026-11-03', affiliates: 1788, leaders: 10, coordinators: 1, reconstructed: false },
          { day: '2026-11-04', affiliates: 1488, leaders: 10, coordinators: 1, reconstructed: false },
        ];
      return [];
    });
    const out = await service.month(7, '2026-11', now);
    expect(out.since).toBe('2026-11-02');
    expect(out.firstDay).toBe('2026-10-20');
    expect(out.days.map((d) => d.day)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
    expect(out.days[2].kinds).toEqual({ carga: { n: 1, added: 1200, removed: 0 }, digitacion: { added: 40, removed: 2 } });
    // Un día sin nada lleva el total del último medido
    expect(out.days[1].totals?.affiliates).toBe(550);
    expect(out.summary).toMatchObject({ added: 1290, removed: 302, uploads: 1, deletions: 1, affiliatesBefore: 500, affiliatesAfter: 1488 });
  });

  it('una campaña que no existe', async () => {
    const { service } = fakeService();
    await expect(service.month(99, '2026-11')).rejects.toThrow('Esa campaña no existe');
  });
});

describe('Movimientos: el borrado queda después de que la ruta termina bien', () => {
  const setup = () => {
    const recordDeletion = vi.fn(async () => undefined);
    const beforeAction = vi.fn(async () => undefined);
    const reflector = { get: () => 'Borrar TODO' };
    const tenancy = { currentCampaignId: () => 7, currentSecurityCode: () => 'código' };
    const interceptor = new BackupBeforeInterceptor(reflector as never, { beforeAction } as never, tenancy as never, { recordDeletion } as never);
    const req = { body: { specialCode: 'código' }, user: { username: 'ana', role: 'admin' } };
    const context = { getHandler: () => null, switchToHttp: () => ({ getRequest: () => req }) };
    return { interceptor, context, recordDeletion, beforeAction, req };
  };

  it('con lo que respondió', async () => {
    const { interceptor, context, recordDeletion, beforeAction, req } = setup();
    const res = await lastValueFrom(interceptor.intercept(context as never, { handle: () => of({ deleted: { affiliates: 3 } }) }));
    expect(res).toEqual({ deleted: { affiliates: 3 } });
    expect(beforeAction).toHaveBeenCalled();
    expect(recordDeletion).toHaveBeenCalledWith(7, 'Borrar TODO', { deleted: { affiliates: 3 } }, req);
  });

  it('si la ruta falla, no queda nada', async () => {
    const { interceptor, context, recordDeletion } = setup();
    await expect(lastValueFrom(interceptor.intercept(context as never, { handle: () => throwError(() => new Error('no')) }))).rejects.toThrow('no');
    expect(recordDeletion).not.toHaveBeenCalled();
  });
});
