import { describe, it, expect, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { LookupController } from './lookup.controller.js';
import { LookupService } from './lookup.service.js';
import { PersonDetailService } from './person-detail.service.js';
import { SummaryService } from './summary.service.js';
import { PersonPhotosService } from './person-photos.service.js';
import { RolesGuard } from '../auth/roles.guard.js';

// Pasa el RolesGuard REAL contra los @Roles(...) del controlador — así se
// prueba la regla de verdad (quién puede abrir una ficha), no una copia.
function canAccess(handler: (...args: never[]) => unknown, role: string): boolean {
  const guard = new RolesGuard(new Reflector());
  const context = {
    getHandler: () => handler,
    getClass: () => LookupController,
    // El coordinador, con «Mis Líderes» prendido (apagado, ver coordinator-digit.rules.spec.ts)
    switchToHttp: () => ({ getRequest: () => ({ user: { role, coordinatorAccess: { showLeaders: true } } }) }),
  } as unknown as ExecutionContext;
  return guard.canActivate(context);
}

describe('LookupController', () => {
  const personDetailService = { getDetail: vi.fn().mockResolvedValue({ person: { cedula: '1' } }) };
  const summaryService = { getSummary: vi.fn().mockResolvedValue({ structure: { affiliates: 3 } }) };
  const personPhotosService = { getPhotos: vi.fn().mockResolvedValue([]) };
  const controller = new LookupController(
    {} as LookupService,
    personDetailService as unknown as PersonDetailService,
    summaryService as unknown as SummaryService,
    personPhotosService as unknown as PersonPhotosService,
  );

  it('GET /lookup/person/:cedula/photos pasa la cédula y el rol de quien pregunta', async () => {
    await controller.getPersonPhotos('123', { user: { role: 'viewer' } });
    expect(personPhotosService.getPhotos).toHaveBeenCalledWith('123', 'viewer');
  });

  it('GET /lookup/person/:cedula delega en PersonDetailService con la cédula de la ruta', async () => {
    await controller.getPersonDetail('123');
    expect(personDetailService.getDetail).toHaveBeenCalledWith('123');
  });

  it('la ficha de consulta la pueden abrir Admin, Supervisor y Visor', () => {
    for (const role of ['admin', 'supervisor', 'viewer']) {
      expect(canAccess(LookupController.prototype.getPersonDetail, role)).toBe(true);
    }
  });

  it('nadie más puede abrirla (trae teléfonos y direcciones de toda la organización)', () => {
    for (const role of ['coordinator', 'leader', 'reviewer', 'pedagogo', 'pedagogo_afiliados', 'llamador']) {
      expect(canAccess(LookupController.prototype.getPersonDetail, role)).toBe(false);
    }
  });

  it('el buscador general tiene exactamente los mismos permisos que la ficha', () => {
    for (const role of ['admin', 'supervisor', 'viewer', 'leader', 'llamador']) {
      expect(canAccess(LookupController.prototype.search, role)).toBe(canAccess(LookupController.prototype.getPersonDetail, role));
    }
  });

  it('GET /lookup/summary delega en SummaryService', async () => {
    await expect(controller.getSummary()).resolves.toEqual({ structure: { affiliates: 3 } });
  });

  it('las cifras de Inicio tienen los mismos permisos que el buscador (solo conteos, pero de toda la campaña)', () => {
    for (const role of ['admin', 'supervisor', 'viewer', 'coordinator', 'leader', 'reviewer', 'pedagogo', 'llamador']) {
      expect(canAccess(LookupController.prototype.getSummary, role)).toBe(canAccess(LookupController.prototype.search, role));
    }
  });
});
