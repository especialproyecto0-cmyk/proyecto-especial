import { describe, it, expect, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { AffiliatesController } from './affiliates.controller.js';
import { AffiliatesService } from './affiliates.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { S3Client } from '@aws-sdk/client-s3';
import { setPhotoStorageForTests } from '../storage/photo-storage.js';
import type { DataVersions } from '../tenancy/data-versions.js';
import type { DataSource } from 'typeorm';
import type { Request, Response } from 'express';
import { gunzipSync } from 'node:zlib';
import { EventEmitter } from 'node:events';
import { TurnLeft } from '../shared/turns.js';

// RolesGuard REAL contra los @Roles(...) del controlador.
function canAccess(handler: (...args: never[]) => unknown, role: string): boolean {
  const guard = new RolesGuard(new Reflector());
  const context = {
    getHandler: () => handler,
    getClass: () => AffiliatesController,
    // El coordinador, con «Mis Líderes» prendido (apagado, ver coordinator-digit.rules.spec.ts)
    switchToHttp: () => ({ getRequest: () => ({ user: { role, coordinatorAccess: { showLeaders: true } } }) }),
  } as unknown as ExecutionContext;
  return guard.canActivate(context);
}

describe('AffiliatesController', () => {
  it('should be defined', () => {
    const controller = new AffiliatesController({} as unknown as AffiliatesService);
    expect(controller).toBeDefined();
  });

  it('GET /affiliates/page valida la consulta antes de pasarla al servicio', async () => {
    const service = { findPage: vi.fn().mockResolvedValue({ rows: [], total: 0, grandTotal: 0 }) };
    const controller = new AffiliatesController(service as unknown as AffiliatesService);
    await controller.findPage({ search: ' ana ', limit: '999999' });
    expect(service.findPage).toHaveBeenCalledWith(expect.objectContaining({ search: 'ana', limit: 500 }));
  });

  it('la lista por páginas y los conteos solo los ven Admin, Supervisor y Visor (los de Organización)', () => {
    for (const handler of [AffiliatesController.prototype.findPage, AffiliatesController.prototype.countsByLeader]) {
      for (const role of ['admin', 'supervisor', 'viewer']) expect(canAccess(handler, role)).toBe(true);
      for (const role of ['coordinator', 'leader', 'reviewer', 'pedagogo', 'pedagogo_afiliados', 'llamador']) expect(canAccess(handler, role)).toBe(false);
    }
  });

  it('el avance por coordinador: un coordinador solo ve el suyo', async () => {
    const service = { progressForCoordinator: vi.fn().mockResolvedValue([]) };
    const controller = new AffiliatesController(service as unknown as AffiliatesService);
    await controller.progressForCoordinator('1001', { user: { role: 'coordinator', personCedula: '1001' } });
    expect(service.progressForCoordinator).toHaveBeenCalledWith('1001');
    expect(() => controller.progressForCoordinator('9999', { user: { role: 'coordinator', personCedula: '1001' } })).toThrow('otro coordinador');
    for (const role of ['admin', 'coordinator', 'supervisor', 'viewer']) expect(canAccess(AffiliatesController.prototype.progressForCoordinator, role)).toBe(true);
    for (const role of ['leader', 'reviewer', 'pedagogo', 'llamador']) expect(canAccess(AffiliatesController.prototype.progressForCoordinator, role)).toBe(false);
  });

  it('Revisión de Fotos (resumen y fotos por líder): solo Admin y Revisor', () => {
    for (const handler of [AffiliatesController.prototype.reviewSummary, AffiliatesController.prototype.findForReviewByLeader]) {
      for (const role of ['admin', 'reviewer']) expect(canAccess(handler, role)).toBe(true);
      for (const role of ['supervisor', 'viewer', 'coordinator', 'leader', 'pedagogo', 'llamador']) expect(canAccess(handler, role)).toBe(false);
    }
  });

  describe('GET /affiliates/by-leader/:cedula (afiliados con teléfono y dirección)', () => {
    const service = {
      findByLeader: vi.fn().mockResolvedValue([]),
      leaderBelongsToCoordinator: vi.fn(async (leader: string, coordinator: string) => leader === '2001' && coordinator === '1001'),
    };
    const controller = new AffiliatesController(service as unknown as AffiliatesService);
    const as = (role: string, personCedula: string) => ({ user: { role, personCedula } });

    it('solo Admin, Supervisor, Visor, Coordinador y Líder — nunca Revisor, Pedagogos ni Llamador', () => {
      for (const role of ['admin', 'supervisor', 'viewer', 'coordinator', 'leader']) expect(canAccess(AffiliatesController.prototype.findByLeader, role)).toBe(true);
      for (const role of ['reviewer', 'pedagogo', 'pedagogo_afiliados', 'llamador']) expect(canAccess(AffiliatesController.prototype.findByLeader, role)).toBe(false);
    });

    it('el Líder solo los suyos', async () => {
      await expect(controller.findByLeader('2001', as('leader', '2001'))).resolves.toEqual([]);
      await expect(controller.findByLeader('2002', as('leader', '2001'))).rejects.toThrow('otro líder');
    });

    it('el Coordinador solo los de sus líderes', async () => {
      await expect(controller.findByLeader('2001', as('coordinator', '1001'))).resolves.toEqual([]);
      await expect(controller.findByLeader('2001', as('coordinator', '1999'))).rejects.toThrow('no es tuyo');
    });

    it('Admin, Supervisor y Visor ven cualquiera', async () => {
      for (const role of ['admin', 'supervisor', 'viewer']) await expect(controller.findByLeader('2050', as(role, 'x'))).resolves.toEqual([]);
    });

    it('«Ocultar a los Líderes…» solo cuenta en los paneles del Líder y del Coordinador, no en los informes', async () => {
      service.findByLeader.mockClear();
      await controller.findByLeader('2001', as('leader', '2001'));
      await controller.findByLeader('2001', as('coordinator', '1001'));
      for (const role of ['admin', 'supervisor', 'viewer']) await controller.findByLeader('2001', as(role, 'x'));
      expect(service.findByLeader.mock.calls.map((c: unknown[]) => c[1])).toEqual([true, true, false, false, false]);
    });

    it('«Los líderes solo ven nombre y cédula» solo cuenta en el panel del Líder (también el coordinador que entra como líder)', async () => {
      service.findByLeader.mockClear();
      await controller.findByLeader('2001', as('leader', '2001'));
      await controller.findByLeader('2001', as('coordinator', '1001'));
      for (const role of ['admin', 'supervisor', 'viewer']) await controller.findByLeader('2001', as(role, 'x'));
      expect(service.findByLeader.mock.calls.map((c: unknown[]) => c[2])).toEqual([true, false, false, false, false]);
    });
  });

  describe('foto del afiliado (sube el Líder directo a Amazon)', () => {
    const inCampaign1 = <T>(fn: () => T) => tenantStorage.run({ campaignId: 1, dataSource: {} as never }, fn);
    const leader = { user: { role: 'leader', personCedula: '2001' } };
    const affiliates: Record<string, { leaderCedula: string; photoStatus: string }> = {
      '3001': { leaderCedula: '2001', photoStatus: 'rejected' },
      '3002': { leaderCedula: '2001', photoStatus: 'approved' },
      '3003': { leaderCedula: '2999', photoStatus: 'pending' },
    };
    const service = {
      findOne: vi.fn(async (cedula: string) => affiliates[cedula] ?? null),
      uploadPhoto: vi.fn(async (cedula: string, path: string) => ({ cedula, path })),
      removePhoto: vi.fn(async () => ({ removed: true })),
    };
    const controller = new AffiliatesController(service as unknown as AffiliatesService);

    const up = (cedula: string) => `c1/afiliados/subidas/${cedula}/lx1-abc123.jpg`;

    it('le avisa al servicio que la subió el Líder (para recortar la respuesta con el botón prendido)', async () => {
      service.uploadPhoto.mockClear();
      await inCampaign1(() => controller.uploadPhoto('3001', up('3001'), leader));
      expect(service.uploadPhoto).toHaveBeenCalledWith('3001', up('3001'), true);
      await inCampaign1(() => controller.uploadPhoto('3003', up('3003'), { user: { role: 'admin', personCedula: '1' } }));
      expect(service.uploadPhoto).toHaveBeenLastCalledWith('3003', up('3003'), false);
    });

    // Hallazgo n.º 104: el permiso es para un camino de subida de esa cédula, nunca para la foto vigente
    // (c1/afiliados/<cédula>.jpg), que solo la escribe el servidor al registrarla
    it('registra solo una subida de esa cédula en esa campaña; la foto vigente no', async () => {
      await expect(inCampaign1(() => controller.uploadPhoto('3001', up('3001'), leader))).resolves.toEqual({ cedula: '3001', path: up('3001') });
      for (const bad of [
        'c1/afiliados/3001.jpg',
        'c1/afiliados/aprobadas/3001.jpg',
        up('3003'),
        'c2/afiliados/subidas/3001/lx1-abc123.jpg',
        'c1/afiliados/subidas/3001/../3003.jpg',
        'eve-afiliados/3001',
        '',
      ])
        await expect(inCampaign1(() => controller.uploadPhoto('3001', bad, leader))).rejects.toThrow('Foto inválida');
    });

    it('el permiso es para un camino de subida nuevo cada vez, nunca para la foto vigente', async () => {
      // Firmar es un cálculo local: un cliente con llaves de mentira alcanza
      const client = new S3Client({ region: 'us-east-2', credentials: { accessKeyId: 'AKIAPRUEBA', secretAccessKey: 'secreta' } });
      setPhotoStorageForTests({ client, bucket: 'eve-imagenes' });
      try {
        const a = await inCampaign1(() => controller.getUploadSignature('3001', leader));
        const b = await inCampaign1(() => controller.getUploadSignature('3001', leader));
        expect(a.key).toMatch(/^c1\/afiliados\/subidas\/3001\/[A-Za-z0-9_-]+\.jpg$/);
        expect(a.photo.fields.key).toBe(a.key);
        expect(a.key).not.toBe(b.key);
      } finally {
        setPhotoStorageForTests(null);
      }
    });

    it('el Líder no cambia una foto ya aprobada, ni la de un afiliado de otro líder', async () => {
      await expect(inCampaign1(() => controller.getUploadSignature('3002', leader))).rejects.toThrow('ya fue aprobada');
      await expect(inCampaign1(() => controller.uploadPhoto('3002', up('3002'), leader))).rejects.toThrow('ya fue aprobada');
      await expect(inCampaign1(() => controller.getUploadSignature('3003', leader))).rejects.toThrow('no pertenece a tu lista');
      await expect(inCampaign1(() => controller.uploadPhoto('3003', up('3003'), leader))).rejects.toThrow('no pertenece a tu lista');
    });

    it('el Líder quita la foto de un afiliado suyo, pero no una aprobada ni la de otro líder', async () => {
      await expect(controller.removePhoto('3001', leader)).resolves.toEqual({ removed: true });
      expect(service.removePhoto).toHaveBeenCalledWith('3001');
      service.removePhoto.mockClear();
      await expect(controller.removePhoto('3002', leader)).rejects.toThrow('ya fue aprobada');
      await expect(controller.removePhoto('3003', leader)).rejects.toThrow('no pertenece a tu lista');
      await expect(controller.removePhoto('9999', leader)).rejects.toThrow('no pertenece a tu lista');
      expect(service.removePhoto).not.toHaveBeenCalled();
    });

    it('quitar la foto: solo el Líder', () => {
      expect(canAccess(AffiliatesController.prototype.removePhoto, 'leader')).toBe(true);
      for (const role of ['admin', 'coordinator', 'reviewer', 'pedagogo', 'pedagogo_afiliados', 'llamador', 'viewer'])
        expect(canAccess(AffiliatesController.prototype.removePhoto, role)).toBe(false);
    });
  });

  it('datos de Informes/Gráficas: mismos roles que esas pantallas (Admin, Supervisor, Visor)', () => {
    for (const role of ['admin', 'supervisor', 'viewer']) expect(canAccess(AffiliatesController.prototype.reportData, role)).toBe(true);
    for (const role of ['coordinator', 'leader', 'reviewer', 'pedagogo', 'llamador']) expect(canAccess(AffiliatesController.prototype.reportData, role)).toBe(false);
  });

  it('GET /affiliates/report-data: varios a la vez reciben lo mismo, armado una sola vez y comprimido', async () => {
    const service = { reportData: vi.fn().mockResolvedValue({ columns: ['personCedula'], rows: [['1001']] }) };
    const versions = { current: vi.fn().mockResolvedValue('3') };
    const controller = new AffiliatesController(service as unknown as AffiliatesService, versions as unknown as DataVersions);
    const sent: Buffer[] = [];
    const res = { setHeader: vi.fn(), end: (b: Buffer) => sent.push(b) } as unknown as Response;
    const req = { headers: { 'accept-encoding': 'gzip' } } as unknown as Request;
    await tenantStorage.run({ campaignId: 1, dataSource: {} as DataSource }, () =>
      Promise.all([controller.reportData(req, res), controller.reportData(req, res), controller.reportData(req, res)]),
    );
    expect(service.reportData).toHaveBeenCalledTimes(1);
    expect(versions.current).toHaveBeenCalledWith(1);
    expect(sent.map((b) => JSON.parse(gunzipSync(b).toString()))).toEqual(Array(3).fill({ columns: ['personCedula'], rows: [['1001']] }));
  });
  it('GET /affiliates/report-data: la tabla liviana a quien pide ?v=2; la de antes a una pantalla vieja', async () => {
    const service = { reportData: vi.fn((compact: boolean) => Promise.resolve(compact ? { v: 2, rows: [] } : { columns: [], rows: [] })) };
    const versions = { current: vi.fn().mockResolvedValue('3') };
    const controller = new AffiliatesController(service as unknown as AffiliatesService, versions as unknown as DataVersions);
    const ask = async (query: Record<string, string>) => {
      let body: Buffer | null = null;
      const res = { setHeader: vi.fn(), end: (b: Buffer) => (body = b) } as unknown as Response;
      const req = { headers: { 'accept-encoding': 'gzip' }, query } as unknown as Request;
      await tenantStorage.run({ campaignId: 1, dataSource: {} as DataSource }, () => controller.reportData(req, res));
      return JSON.parse(gunzipSync(body as unknown as Buffer).toString()) as Record<string, unknown>;
    };
    expect((await ask({ v: '2' })).v).toBe(2);
    expect((await ask({})).v).toBeUndefined();
    expect(service.reportData.mock.calls).toEqual([[true], [false]]);
  });

  it('GET /affiliates/report-data?set=resumen: solo esas columnas, con su propio armado (punto 58); un set que no existe, la tabla de siempre', async () => {
    const service = {
      reportData: vi.fn().mockResolvedValue({ v: 2, columns: ['todas'], rows: [] }),
      reportSetData: vi.fn().mockResolvedValue({ v: 2, columns: ['leaderCedula'], rows: [] }),
    };
    const versions = { current: vi.fn().mockResolvedValue('3') };
    const controller = new AffiliatesController(service as unknown as AffiliatesService, versions as unknown as DataVersions);
    const ask = async (query: Record<string, string>) => {
      let body: Buffer | null = null;
      const res = { setHeader: vi.fn(), end: (b: Buffer) => (body = b) } as unknown as Response;
      const req = { headers: { 'accept-encoding': 'gzip' }, query } as unknown as Request;
      await tenantStorage.run({ campaignId: 1, dataSource: {} as DataSource }, () => controller.reportData(req, res));
      return JSON.parse(gunzipSync(body as unknown as Buffer).toString()) as { columns: string[] };
    };
    expect((await ask({ v: '2', set: 'resumen' })).columns).toEqual(['leaderCedula']);
    expect((await ask({ v: '2', set: 'resumen' })).columns).toEqual(['leaderCedula']);
    expect((await ask({ v: '2', set: 'otro' })).columns).toEqual(['todas']);
    expect(service.reportSetData).toHaveBeenCalledTimes(1);
    expect(service.reportSetData).toHaveBeenCalledWith('resumen');
  });

  it('GET /affiliates/report-data?coordinators=: unos, armado aparte; todos los de la campaña, lo compartido (hallazgo n.º 24)', async () => {
    const service = {
      reportSetData: vi.fn().mockResolvedValue({ v: 2, columns: ['compartido'], rows: [] }),
      reportScopedData: vi.fn().mockResolvedValue({ v: 2, columns: ['aparte'], rows: [] }),
      coversAllCoordinators: vi.fn((cedulas: string[]) => Promise.resolve(cedulas.length === 3)),
    };
    const versions = { current: vi.fn().mockResolvedValue('3') };
    const controller = new AffiliatesController(service as unknown as AffiliatesService, versions as unknown as DataVersions);
    const ask = async (query: Record<string, string>) => {
      let body: unknown = null;
      const res = {
        setHeader: vi.fn(),
        once: vi.fn(),
        end: (b: Buffer) => (body = JSON.parse(gunzipSync(b).toString())),
        json: (b: unknown) => (body = b),
      } as unknown as Response;
      const req = { headers: { 'accept-encoding': 'gzip' }, query } as unknown as Request;
      await tenantStorage.run({ campaignId: 1, dataSource: {} as DataSource }, () => controller.reportData(req, res));
      return (body as { columns: string[] }).columns;
    };
    expect(await ask({ v: '2', set: 'conteos', coordinators: '11,22' })).toEqual(['aparte']);
    expect(await ask({ v: '2', set: 'conteos', coordinators: '11,22,33' })).toEqual(['compartido']);
    // Solo los no encontrados nunca es «todo»
    expect(await ask({ v: '2', set: 'conteos', coordinators: '11,22,33', status: 'not_found' })).toEqual(['aparte']);
    expect(service.reportSetData).toHaveBeenCalledWith('conteos');
    expect(service.reportScopedData).toHaveBeenCalledTimes(2);
  });

  it('GET /affiliates/report-data?coordinators=: si se va antes de que se arme, no se arma ni se responde (hallazgo n.º 65)', async () => {
    let left: AbortSignal | undefined;
    const service = {
      coversAllCoordinators: vi.fn().mockResolvedValue(false),
      reportScopedData: vi.fn((_scope: unknown, _set: unknown, signal: AbortSignal) => {
        left = signal;
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new TurnLeft())));
      }),
    };
    const versions = { current: vi.fn().mockResolvedValue('3') };
    const controller = new AffiliatesController(service as unknown as AffiliatesService, versions as unknown as DataVersions);
    const res = Object.assign(new EventEmitter(), { writableFinished: false, headersSent: false, json: vi.fn(), destroy: vi.fn() });
    const req = { headers: {}, query: { v: '2', coordinators: '11' } } as unknown as Request;
    const asked = tenantStorage.run({ campaignId: 1, dataSource: {} as DataSource }, () => controller.reportData(req, res as unknown as Response));
    await new Promise((resolve) => setImmediate(resolve));
    expect(left?.aborted).toBe(false);
    res.emit('close');
    await asked;
    expect(left?.aborted).toBe(true);
    expect(res.json).not.toHaveBeenCalled();
    expect(res.destroy).toHaveBeenCalled();
  });

  it('GET /affiliates/report-data?coordinators=: si ya se había ido antes de llegar, tampoco se arma (hallazgo n.º 65)', async () => {
    const service = {
      coversAllCoordinators: vi.fn().mockResolvedValue(false),
      reportScopedData: vi.fn((_scope: unknown, _set: unknown, signal: AbortSignal) =>
        signal.aborted ? Promise.reject(new TurnLeft()) : Promise.resolve({ v: 2, columns: [], rows: [] }),
      ),
    };
    const versions = { current: vi.fn().mockResolvedValue('3') };
    const controller = new AffiliatesController(service as unknown as AffiliatesService, versions as unknown as DataVersions);
    const res = Object.assign(new EventEmitter(), { writableFinished: false, headersSent: false, json: vi.fn(), destroy: vi.fn() });
    const req = { headers: {}, query: { v: '2', coordinators: '11' }, socket: { destroyed: true } } as unknown as Request;
    await tenantStorage.run({ campaignId: 1, dataSource: {} as DataSource }, () => controller.reportData(req, res as unknown as Response));
    expect(res.json).not.toHaveBeenCalled();
    expect(res.destroy).toHaveBeenCalled();
  });

  it('GET /affiliates/report-data: Informes recibe lo armado hace un rato aunque haya cambios; Exportar (?fresh=1), al día', async () => {
    const service = { reportData: vi.fn().mockResolvedValueOnce({ rows: ['viejo'] }).mockResolvedValueOnce({ rows: ['nuevo'] }) };
    const versions = { current: vi.fn().mockResolvedValueOnce('3').mockResolvedValue('4') };
    const controller = new AffiliatesController(service as unknown as AffiliatesService, versions as unknown as DataVersions);
    const ask = async (query: Record<string, string>) => {
      let body: Buffer | null = null;
      const res = { setHeader: vi.fn(), end: (b: Buffer) => (body = b) } as unknown as Response;
      const req = { headers: { 'accept-encoding': 'gzip' }, query } as unknown as Request;
      await tenantStorage.run({ campaignId: 1, dataSource: {} as DataSource }, () => controller.reportData(req, res));
      return JSON.parse(gunzipSync(body as unknown as Buffer).toString()) as unknown;
    };
    expect(await ask({})).toEqual({ rows: ['viejo'] });
    expect(await ask({})).toEqual({ rows: ['viejo'] });
    expect(await ask({ fresh: '1' })).toEqual({ rows: ['nuevo'] });
    expect(await ask({})).toEqual({ rows: ['nuevo'] });
    expect(service.reportData).toHaveBeenCalledTimes(2);
  });
});

