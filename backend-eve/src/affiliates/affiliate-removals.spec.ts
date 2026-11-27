import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AffiliateRemovalsService, cleanReason, removalText, type RemovalInfo } from './affiliate-removals.service.js';
import { AffiliateRemovalsController } from './affiliate-removals.controller.js';
import { AffiliatesService } from './affiliates.service.js';
import { SystemService } from '../system/system.service.js';
import { mockRepository } from '../../test/mock-repository.js';

const info = (over: Partial<RemovalInfo> = {}): RemovalInfo => ({
  id: 1,
  personCedula: '123',
  source: 'pedagogia',
  reason: 'no_vive_aqui',
  reasonNote: null,
  roundName: 'Ronda 1',
  flaggedByName: 'ANA PÉREZ',
  removedByName: 'ADMIN PRUEBA',
  removedAt: new Date('2026-11-03T15:00:00Z'),
  ...over,
});

describe('el rastro de los eliminados: textos y motivo', () => {
  it('lo que ve el verificador dice cuándo, dónde, por qué y quién', () => {
    expect(removalText(info())).toBe('Ya se eliminó como afiliado el 3 nov 2026 · Pedagogía de Afiliados (Ronda 1): No vive aquí · lo marcó ANA PÉREZ');
    expect(removalText(info({ source: 'ficha', reason: null, roundName: null, flaggedByName: null }))).toBe(
      'Ya se eliminó como afiliado el 3 nov 2026 · eliminado desde su ficha · lo eliminó ADMIN PRUEBA',
    );
    expect(removalText(info({ source: 'lista', reason: 'otro', reasonNote: 'Se fue a otra ciudad' }))).toContain(
      'eliminado con una lista de cédulas: Otro: Se fue a otra ciudad',
    );
  });

  it('el motivo es opcional; si viene, tiene que ser de la lista', () => {
    expect(cleanReason(undefined, undefined)).toEqual({ reason: null, reasonNote: null });
    expect(cleanReason('fallecio', '  murió   en octubre ')).toEqual({ reason: 'fallecio', reasonNote: 'murió en octubre' });
    expect(() => cleanReason('inventado', '')).toThrow(BadRequestException);
  });
});

function removalsService() {
  const repo = {
    query: vi.fn().mockResolvedValue([]),
    create: vi.fn((x: object) => x),
    save: vi.fn(async (x: unknown) => x),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    count: vi.fn().mockResolvedValue(3),
    createQueryBuilder: vi.fn(() => ({ delete: vi.fn().mockReturnThis(), from: vi.fn().mockReturnThis(), execute: vi.fn() })),
  } as any;
  return { repo, service: new AffiliateRemovalsService(repo) };
}

describe('AffiliateRemovalsService', () => {
  it('guarda el rastro con el líder y el coordinador de ese día, y lo propio de cada cédula', async () => {
    const { repo, service } = removalsService();
    repo.query.mockResolvedValueOnce([
      { cedula: '1', name: 'LUIS GÓMEZ', leaderCedula: 'L', leaderName: 'ANA LIDER', coordinatorName: 'JUAN COORD' },
    ]);
    const n = await service.record(['1', '1', '2'], 'pedagogia', 'ADMIN', {}, new Map([['1', { reason: 'fallecio', roundName: 'R1' }]]));
    expect(n).toBe(1); // la 2 no era afiliado: no deja rastro
    expect(repo.save).toHaveBeenCalledWith([
      expect.objectContaining({ personCedula: '1', leaderName: 'ANA LIDER', coordinatorName: 'JUAN COORD', source: 'pedagogia', reason: 'fallecio', roundName: 'R1' }),
    ]);
  });

  it('volvió a entrar: lo del Admin queda revisado; lo digitado por otro, pendiente', async () => {
    const { repo, service } = removalsService();
    const now = new Date('2026-11-10T15:00:00Z');
    await service.markReturned(['1'], 'admin', 'ADMIN', now);
    expect(repo.update.mock.calls[0][1]).toMatchObject({ returnedVia: 'admin', reviewedAt: now });
    await service.markReturned(['2'], 'digitado', 'PEDRO DIGITADOR', now);
    expect(repo.update.mock.calls[1][1]).toMatchObject({ returnedVia: 'digitado', reviewedAt: null, returnedByName: 'PEDRO DIGITADOR' });
  });

  it('lo que el Admin integra desde una planilla (ya vio la marca) no le queda pendiente', async () => {
    const { repo, service } = removalsService();
    const now = new Date('2026-11-10T15:00:00Z');
    await service.markReturned(['3'], 'digitado', 'PEDRO DIGITADOR', now, true);
    expect(repo.update.mock.calls[0][1]).toMatchObject({ returnedVia: 'digitado', reviewedAt: now });
  });

  it('«Borrar TODO» lo vacía', async () => {
    const { repo, service } = removalsService();
    expect(await service.clearAll()).toBe(3);
    expect(repo.createQueryBuilder).toHaveBeenCalled();
  });
});

describe('qué eliminaciones dejan rastro', () => {
  it('eliminar uno desde la ficha, con el motivo opcional', async () => {
    const affiliates = mockRepository<any>();
    vi.mocked(affiliates.findOneBy).mockResolvedValue({ personCedula: '1' });
    const removals = { record: vi.fn().mockResolvedValue(1) } as any;
    const service = new AffiliatesService(
      affiliates,
      mockRepository<any>(),
      mockRepository<any>(),
      mockRepository<any>(),
      mockRepository<any>(),
      mockRepository<any>(),
      mockRepository<any>(),
      removals,
    );
    await service.remove('1', { byName: 'ADMIN', reason: 'no_ubicado', reasonNote: null, source: 'ficha' });
    expect(removals.record).toHaveBeenCalledWith(['1'], 'ficha', 'ADMIN', { reason: 'no_ubicado', reasonNote: null });
    expect(affiliates.delete).toHaveBeenCalledWith({ personCedula: '1' });
  });

  function system(removals: any) {
    const repos = Array.from({ length: 7 }, () => mockRepository<any>());
    const tenancy = { currentSecurityCode: () => '555555' } as any;
    const service = new SystemService(...(repos as [any, any, any, any, any, any, any]), tenancy, removals);
    return { service, repos };
  }

  it('por lista de cédulas: un motivo para todas', async () => {
    const removals = { record: vi.fn().mockResolvedValue(2), clearAll: vi.fn() } as any;
    const { service } = system(removals);
    await service.wipeAffiliatesByCedulas(['1', '2'], '555555', { byName: 'ADMIN', reason: 'repetido', reasonNote: null });
    expect(removals.record).toHaveBeenCalledWith(['1', '2'], 'lista', 'ADMIN', { reason: 'repetido', reasonNote: null });
  });

  it('borrar un líder con su gente no deja rastro', async () => {
    const removals = { record: vi.fn(), clearAll: vi.fn() } as any;
    const { service } = system(removals);
    await service.wipeLeader('L', '555555').catch(() => undefined);
    expect(removals.record).not.toHaveBeenCalled();
  });
});

// Si una ruta se queda sin @Roles, la abriría cualquiera que haya entrado
describe('Validación › Eliminados: solo el Admin (la ficha, también el Supervisor)', () => {
  const reflector = new Reflector();
  it('cada ruta con su permiso', () => {
    const routes = Object.getOwnPropertyNames(AffiliateRemovalsController.prototype).filter((n) => n !== 'constructor');
    expect(routes.length).toBe(7);
    for (const name of routes) {
      const roles = reflector.get('roles', (AffiliateRemovalsController.prototype as any)[name]);
      expect(roles, name).toEqual(name === 'person' ? ['admin', 'supervisor'] : ['admin']);
    }
  });
});
