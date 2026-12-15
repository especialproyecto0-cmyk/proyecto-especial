import { describe, it, expect, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { schemaFor, tenantTableNames, isGlobalEntity } from './entities.js';
import { tenantStorage } from './tenant-context.js';
import { TenancyService } from './tenancy.service.js';
import { migrateLegacyIntoFirstCampaign } from './tenancy.bootstrap.js';
import { tenantMiddleware } from './tenant.middleware.js';
import { jwtSecret } from '../auth/jwt-secret.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { PlatformController } from '../platform/platform.controller.js';
import { CensusController } from '../census/census.controller.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { CensusRecord } from '../census/census-record.entity.js';
import { Campaign } from './campaign.entity.js';
import { PlatformSetting } from './platform-setting.entity.js';
import { PlatformIcon } from './platform-icon.entity.js';

const fakeStore = (campaignId: number, repo: object, isDefault = false) => ({
  campaignId,
  isDefault,
  dataSource: { getRepository: () => repo } as unknown as DataSource,
});

describe('entidades: qué es de cada campaña y qué es compartido', () => {
  it('censo, puestos y el registro de campañas son compartidos; afiliados no', () => {
    expect(isGlobalEntity(CensusRecord)).toBe(true);
    expect(isGlobalEntity(Campaign)).toBe(true);
    expect(isGlobalEntity(Affiliate)).toBe(false);
  });

  it('las tablas de campaña incluyen todo lo de la organización y nada del censo', () => {
    const tables = tenantTableNames();
    for (const t of ['persons', 'groups', 'coordinators', 'leaders', 'affiliates', 'users', 'system_settings', 'call_logs', 'pedagogy_notes', 'report_formats'])
      expect(tables).toContain(t);
    for (const t of ['census_records', 'census_extra_records', 'voting_places', 'campaigns', 'platform_admins']) expect(tables).not.toContain(t);
  });

  it('el schema de una campaña solo se arma con un id numérico válido', () => {
    expect(schemaFor(7)).toBe('campaign_7');
    expect(() => schemaFor(0)).toThrow();
    expect(() => schemaFor(1.5)).toThrow();
    expect(() => schemaFor(NaN)).toThrow();
  });
});

describe('repositorio de campaña (proxy)', () => {
  const tenancy = new TenancyService({} as DataSource);

  it('sin campaña activa: Nest puede revisarlo al arrancar, pero usarlo falla claro', () => {
    const repo = tenancy.repositoryProxy(Affiliate);
    expect((repo as unknown as Record<string, unknown>).onModuleInit).toBeUndefined();
    expect((repo as unknown as Record<string, unknown>).then).toBeUndefined();
    expect(() => repo.find).toThrow(/campaña activa/);
  });

  it('dentro de una campaña delega en SU repositorio (y con su this)', async () => {
    const real = {
      rows: ['de la campaña 2'],
      find() {
        return Promise.resolve(this.rows);
      },
    };
    const repo = tenancy.repositoryProxy(Affiliate);
    const result = await tenantStorage.run(fakeStore(2, real), () => repo.find());
    expect(result).toEqual(['de la campaña 2']);
  });

  it('dos campañas a la vez no se mezclan', async () => {
    const repo = tenancy.repositoryProxy(Affiliate);
    const repoFor = (n: number) => ({ count: () => new Promise((r) => setTimeout(() => r(n), Math.random() * 5)) });
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) => {
        const id = (i % 2) + 1;
        return tenantStorage.run(fakeStore(id, repoFor(id * 100)), () => repo.count()).then((n) => [id, n]);
      }),
    );
    for (const [id, n] of results) expect(n).toBe((id as number) * 100);
  });
});

describe('migración de los datos de siempre a la Campaña 1', () => {
  function fakeMain(campaignCount: number, existingTables: string[]) {
    const calls: string[] = [];
    const manager = {
      query: vi.fn(async (sql: string) => {
        calls.push(sql);
        if (sql.includes('count(*)')) return [{ count: campaignCount }];
        if (sql.startsWith('INSERT INTO public.campaigns')) return [{ id: 1 }];
        if (sql.includes('FROM pg_tables')) return existingTables.map((tablename) => ({ tablename }));
        return [];
      }),
    };
    const main = { transaction: (fn: (m: typeof manager) => Promise<void>) => fn(manager) } as unknown as DataSource;
    return { main, calls };
  }

  it('si ya hay campañas no toca nada', async () => {
    const { main, calls } = fakeMain(1, ['affiliates']);
    await migrateLegacyIntoFirstCampaign(main, ['affiliates']);
    expect(calls.some((c) => c.startsWith('ALTER TABLE'))).toBe(false);
    expect(calls.some((c) => c.startsWith('INSERT'))).toBe(false);
  });

  it('la primera vez mueve (no copia) cada tabla existente al schema de la Campaña 1', async () => {
    const { main, calls } = fakeMain(0, ['affiliates', 'leaders']);
    await migrateLegacyIntoFirstCampaign(main, ['affiliates', 'leaders', 'call_logs']);
    expect(calls).toContain('CREATE SCHEMA IF NOT EXISTS "campaign_1"');
    expect(calls).toContain('ALTER TABLE public."affiliates" SET SCHEMA "campaign_1"');
    expect(calls).toContain('ALTER TABLE public."leaders" SET SCHEMA "campaign_1"');
    expect(calls.filter((c) => c.startsWith('ALTER TABLE'))).toHaveLength(2); // call_logs no existía
    expect(calls[0]).toContain('pg_advisory_xact_lock'); // dos arranques a la vez no la corren dos veces
  });
});

describe('middleware: cada petición corre en la campaña de su token', () => {
  const jwt = new JwtService({ secret: jwtSecret() });
  const tenancy = {
    defaultCampaignId: () => 1,
    findCampaign: (id: number) => (id === 1 || id === 2 || id === 4 ? { id, type: 'concejal' } : undefined),
    // La 4 la está restaurando el Super Admin (tanda A4, n.º 177)
    isRestoring: (id: number) => id === 4,
    // La 3 se creó en otro servidor: este la conoce solo después de repasar la lista
    findCampaignFresh: (id: number) => Promise.resolve(id === 3 ? { id, type: 'concejal' } : undefined),
    run: vi.fn((id: number, fn: () => void) => {
      fn();
      return Promise.resolve();
    }),
  } as unknown as TenancyService;
  const middleware = tenantMiddleware(tenancy);
  const res = () => {
    const r = { statusCode: 0, body: null as unknown, status: (c: number) => ((r.statusCode = c), r), json: (b: unknown) => ((r.body = b), r) };
    return r;
  };
  const request = (token?: string) => ({ headers: token ? { authorization: `Bearer ${token}` } : {} }) as never;

  it('sin token (login) sigue sin campaña', () => {
    const next = vi.fn();
    middleware(request(), res() as never, next);
    expect(next).toHaveBeenCalled();
    expect(tenancy.run).not.toHaveBeenCalled();
  });

  it('token de campaña → corre en esa campaña; token de antes (sin cid) → la de siempre', () => {
    middleware(request(jwt.sign({ role: 'admin', cid: 2 })), res() as never, vi.fn());
    expect(vi.mocked(tenancy.run).mock.calls.at(-1)?.[0]).toBe(2);
    middleware(request(jwt.sign({ role: 'admin' })), res() as never, vi.fn());
    expect(vi.mocked(tenancy.run).mock.calls.at(-1)?.[0]).toBe(1);
  });

  it('Super Admin: sin campaña; campaña inexistente: 401', async () => {
    vi.mocked(tenancy.run).mockClear();
    const next = vi.fn();
    middleware(request(jwt.sign({ role: 'superadmin' })), res() as never, next);
    expect(next).toHaveBeenCalled();
    expect(tenancy.run).not.toHaveBeenCalled();
    const r = res();
    middleware(request(jwt.sign({ role: 'admin', cid: 99 })), r as never, vi.fn());
    await vi.waitFor(() => expect(r.statusCode).toBe(401));
  });

  it('una campaña que este servidor aún no conoce (creada en otro): repasa la lista y entra', async () => {
    vi.mocked(tenancy.run).mockClear();
    const r = res();
    middleware(request(jwt.sign({ role: 'admin', cid: 3 })), r as never, vi.fn());
    await vi.waitFor(() => expect(vi.mocked(tenancy.run).mock.calls.at(-1)?.[0]).toBe(3));
    expect(r.statusCode).toBe(0);
  });

  it('mientras el Super Admin la restaura, sus pedidos reciben 503 enseguida (n.º 177)', () => {
    vi.mocked(tenancy.run).mockClear();
    const r = res();
    middleware(request(jwt.sign({ role: 'coordinator', cid: 4 })), r as never, vi.fn());
    expect(r.statusCode).toBe(503);
    expect(r.body).toEqual({ message: 'La campaña se está restaurando. Vuelve a intentar en unos minutos.' });
    expect(tenancy.run).not.toHaveBeenCalled();
  });

  it('un token firmado con otra clave no elige campaña', () => {
    vi.mocked(tenancy.run).mockClear();
    const forged = new JwtService({ secret: 'otra-clave' }).sign({ role: 'admin', cid: 2 });
    const next = vi.fn();
    middleware(request(forged), res() as never, next);
    expect(tenancy.run).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled(); // el guard de siempre responde 401
  });
});

describe('roles: el Super Admin solo entra a sus rutas', () => {
  function canAccess(handler: (...args: never[]) => unknown, role: string): boolean {
    const guard = new RolesGuard(new Reflector());
    const context = {
      getHandler: () => handler,
      getClass: () => PlatformController,
      // El coordinador, con «Mis Líderes» prendido (apagado, ver coordinator-digit.rules.spec.ts)
    switchToHttp: () => ({ getRequest: () => ({ user: { role, coordinatorAccess: { showLeaders: true } } }) }),
    } as unknown as ExecutionContext;
    return guard.canActivate(context);
  }

  it('rutas de plataforma: TODAS solo superadmin', () => {
    const handlers = Object.getOwnPropertyNames(PlatformController.prototype)
      .filter((name) => name !== 'constructor')
      .map((name) => (PlatformController.prototype as unknown as Record<string, () => unknown>)[name]);
    expect(handlers.length).toBeGreaterThanOrEqual(15);
    for (const handler of handlers) {
      expect(canAccess(handler, 'superadmin')).toBe(true);
      for (const role of ['admin', 'supervisor', 'viewer', 'coordinator', 'leader']) expect(canAccess(handler, role)).toBe(false);
    }
  });

  it('censo nacional: subirlo, reimportarlo y los registros a mano solo el Super Admin', () => {
    for (const handler of [CensusController.prototype.uploadFiles, CensusController.prototype.reimportCenso, CensusController.prototype.uploadExtraRecords]) {
      expect(canAccess(handler, 'superadmin')).toBe(true);
      expect(canAccess(handler, 'admin')).toBe(false);
    }
  });

  it('censo: el Admin de una campaña cruza SUS afiliados y ve el estado', () => {
    expect(canAccess(CensusController.prototype.crossAffiliates, 'admin')).toBe(true);
    expect(canAccess(CensusController.prototype.getStatus, 'admin')).toBe(true);
    expect(canAccess(CensusController.prototype.getStatus, 'superadmin')).toBe(true);
    expect(canAccess(CensusController.prototype.crossAffiliates, 'superadmin')).toBe(false); // sin campaña: usa "Cruzar todas"
  });

  it('rutas de campaña (aunque no pidan rol): el superadmin no entra', () => {
    const sinRoles = () => null;
    expect(canAccess(sinRoles, 'superadmin')).toBe(false);
    expect(canAccess(sinRoles, 'leader')).toBe(true);
  });
});

describe('la lista de campañas con varios servidores', () => {
  function service(lists: Array<Array<{ id: number }>>) {
    const find = vi.fn(() => Promise.resolve(lists.length > 1 ? lists.shift()! : lists[0]));
    const main = { getRepository: () => ({ find }) } as unknown as DataSource;
    return { tenancy: new TenancyService(main), find };
  }

  it('si no conoce una campaña, repasa la lista una vez y la encuentra', async () => {
    const { tenancy, find } = service([[{ id: 1 }], [{ id: 1 }, { id: 2 }]]);
    await tenancy.refreshCampaigns();
    vi.useFakeTimers({ now: Date.now() + 5_000 });
    try {
      expect(tenancy.findCampaign(2)).toBeUndefined();
      expect((await tenancy.findCampaignFresh(2))?.id).toBe(2);
      expect(find).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('varios pedidos a la vez por una que no existe: un solo repaso, y no otro antes de 2 s', async () => {
    const { tenancy, find } = service([[{ id: 1 }]]);
    await tenancy.refreshCampaigns();
    vi.useFakeTimers({ now: Date.now() + 5_000 });
    try {
      await Promise.all([tenancy.findCampaignFresh(9), tenancy.findCampaignFresh(9), tenancy.findCampaignFresh(9)]);
      expect(find).toHaveBeenCalledTimes(2);
      await tenancy.findCampaignFresh(9);
      expect(find).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('el modo discreto de toda la app (ADR 0015)', () => {
  type Row = { id: number; neutralHost: string | null; discreet: boolean | null; discreetName: string | null } | null;
  function service(campaigns: Array<Partial<Campaign>>, start: Row) {
    let row: Row = start;
    const settings = {
      findOneBy: vi.fn(() => Promise.resolve(row)),
      save: vi.fn((patch: Partial<NonNullable<Row>>) => Promise.resolve((row = { ...(row ?? { id: 1, neutralHost: null, discreet: null, discreetName: null }), ...patch }))),
    };
    const main = {
      getRepository: (entity: unknown) => (entity === PlatformSetting ? settings : { find: () => Promise.resolve(campaigns) }),
    } as unknown as DataSource;
    return { tenancy: new TenancyService(main), settings, row: () => row };
  }

  it('la primera vez pasa lo de las campañas discretas de antes; después no lo vuelve a mirar', async () => {
    const { tenancy, settings, row } = service([{ id: 1 }, { id: 2, discreet: true, discreetName: 'Agenda Sur' }], null);
    await tenancy.refreshCampaigns();
    expect(tenancy.look()).toMatchObject({ discreet: true, discreetName: 'Agenda Sur', neutralHost: null, bare: false, icon: null });
    expect(row()).toMatchObject({ discreet: true, discreetName: 'Agenda Sur' });
    // Ya decidido: aunque lo apaguen, el repaso de cada 10 s no lo vuelve a prender
    await tenancy.setDiscreet({ discreet: false });
    await tenancy.refreshCampaigns();
    expect(tenancy.look().discreet).toBe(false);
    expect(settings.save).toHaveBeenCalledTimes(2);
  });

  it('sin campañas discretas queda apagado, y guarda la dirección neutra que ya había', async () => {
    const { tenancy, row } = service([{ id: 1 }], { id: 1, neutralHost: 'registro.com', discreet: null, discreetName: null });
    await tenancy.refreshCampaigns();
    expect(tenancy.look()).toMatchObject({ discreet: false, discreetName: null, neutralHost: 'registro.com', bare: false, icon: null });
    expect(row()).toMatchObject({ discreet: false, neutralHost: 'registro.com' });
    await tenancy.setDiscreet({ discreet: true, discreetName: null });
    expect(tenancy.look()).toMatchObject({ discreet: true, discreetName: null, neutralHost: 'registro.com' });
    expect(tenancy.neutralHost()).toBe('registro.com');
  });

  it('si no se puede leer, se queda con lo que tenía (apagado al arrancar)', async () => {
    const main = { getRepository: () => ({ find: () => Promise.resolve([{ id: 1 }]) }) } as unknown as DataSource;
    const tenancy = new TenancyService(main);
    await tenancy.refreshCampaigns();
    expect(tenancy.look()).toMatchObject({ discreet: false, discreetName: null, neutralHost: null, bare: false, icon: null });
  });

  it('el ícono: se guarda con su versión, se sirve de memoria hasta que cambie, y se puede quitar', async () => {
    let row: Record<string, unknown> | null = { id: 1, neutralHost: null, discreet: true, discreetName: null };
    const stored = new Map<string, Buffer>();
    const iconsRepo = {
      clear: vi.fn(() => Promise.resolve(stored.clear())),
      save: vi.fn((list: Array<{ size: string; png: Buffer }>) => Promise.resolve(list.forEach((r) => stored.set(r.size, r.png)))),
      find: vi.fn(() => Promise.resolve([...stored].map(([size, png]) => ({ size, png })))),
    };
    const settings = {
      findOneBy: () => Promise.resolve(row),
      save: (patch: Record<string, unknown>) => Promise.resolve((row = { ...row, ...patch })),
    };
    const repo = (entity: unknown) => (entity === PlatformSetting ? settings : entity === PlatformIcon ? iconsRepo : { find: () => Promise.resolve([{ id: 1 }]) });
    const main = { getRepository: repo, transaction: (fn: (em: unknown) => unknown) => fn({ getRepository: repo }) } as unknown as DataSource;
    const tenancy = new TenancyService(main);
    await tenancy.refreshCampaigns();
    expect(await tenancy.iconPng('192')).toBeNull();

    const images = new Map([['192', Buffer.from('uno')]]);
    await tenancy.setIcon({ id: 'hoja', color: '#2f6f4e', images }, 'https://api.registro.com');
    expect(tenancy.look()).toMatchObject({ icon: { id: 'hoja', color: '#2f6f4e', v: 1 }, iconBase: 'https://api.registro.com' });
    expect(row).toMatchObject({ discreetIconId: 'hoja', discreetIconVersion: 1 });
    expect((await tenancy.iconPng('192'))?.toString()).toBe('uno');
    await tenancy.iconPng('192');
    expect(iconsRepo.find).toHaveBeenCalledTimes(1);

    // Otro ícono: sube la versión y se vuelve a leer
    await tenancy.setIcon({ id: 'propio', color: null, images: new Map([['192', Buffer.from('dos')]]) }, null);
    expect(tenancy.look().icon?.v).toBe(2);
    expect((await tenancy.iconPng('192'))?.toString()).toBe('dos');
    // Otro servidor lo ve al repasar
    const other = new TenancyService(main);
    await other.refreshCampaigns();
    expect(other.look().icon).toEqual({ id: 'propio', color: null, v: 2 });

    await tenancy.resetIcon();
    expect(tenancy.look().icon).toBeNull();
    expect(await tenancy.iconPng('192')).toBeNull();
    expect(row).toMatchObject({ discreetIconId: null, discreetIconVersion: null });
  });
});

// Hallazgo n.º 74: las campañas sin código propio aceptaban el de antes, que está escrito en el programa
describe('el código de seguridad de una campaña sin código propio', () => {
  it('no vale el de antes ni ninguno que se pueda escribir; al Super Admin se le muestra que no tiene', async () => {
    const { LEGACY_SECURITY_CODE } = await import('./campaign.entity.js');
    const tenancy = new TenancyService({} as DataSource);
    (tenancy as unknown as { campaigns: Campaign[] }).campaigns = [
      { id: 1, name: 'Vieja', securityCode: null } as Campaign,
      { id: 2, name: 'Nueva', securityCode: 'AB12CD' } as Campaign,
    ];
    expect(tenancy.securityCodeOf(1)).not.toBe(LEGACY_SECURITY_CODE);
    expect(tenancy.securityCodeOf(1)).not.toMatch(/^[A-Za-z0-9]{4,12}$/);
    expect(tenancy.securityCodeOf(99)).not.toBe(LEGACY_SECURITY_CODE);
    expect(tenancy.securityCodeOf(2)).toBe('AB12CD');
    expect(tenancy.storedSecurityCode(1)).toBeNull();
    expect(tenancy.storedSecurityCode(2)).toBe('AB12CD');
  });

  it('al arrancar, cada campaña sin código recibe uno al azar de 6 cifras, en una sola consulta', async () => {
    const { ensureSecurityCodes, RANDOM_CODE_SQL } = await import('./tenancy.bootstrap.js');
    const query = vi.fn(async () => [[], 2]);
    expect(await ensureSecurityCodes({ query } as never)).toBe(2);
    const [sql] = (query.mock.calls as unknown as string[][])[0];
    expect(sql).toContain(`SET "securityCode" = ${RANDOM_CODE_SQL}`);
    expect(sql).toContain(`WHERE "securityCode" IS NULL OR btrim("securityCode") = ''`);
  });
});

// Hallazgo n.º 157: un guardado del Admin en Planillas (que cambia la campaña) deshacía lo que el Super Admin acababa
// de cambiar en la misma fila (suspenderla, el código, el censo, los dos pasos)
describe('cambiar una campaña', () => {
  it('solo cambia lo que viene: nunca vuelve a escribir la fila entera', async () => {
    const update = vi.fn(async () => ({ affected: 1 }));
    const save = vi.fn();
    const repo = { update, save, findOneBy: vi.fn(async () => ({ id: 4, active: false })), find: vi.fn(async () => []) };
    const tenancy = new TenancyService({ getRepository: () => repo } as unknown as DataSource);
    vi.spyOn(tenancy, 'refreshCampaigns').mockResolvedValue([]);
    const campaign = await tenancy.updateCampaign(4, { digitizerMode: 'sheets' } as never);
    expect(update).toHaveBeenCalledWith({ id: 4 }, { digitizerMode: 'sheets' });
    expect(save).not.toHaveBeenCalled();
    // Lo que el Super Admin cambió mientras tanto se queda (aquí: suspendida)
    expect(campaign).toMatchObject({ active: false });
    update.mockResolvedValueOnce({ affected: 0 });
    await expect(tenancy.updateCampaign(99, { name: 'X' })).rejects.toThrow('No existe la campaña 99');
  });
});
