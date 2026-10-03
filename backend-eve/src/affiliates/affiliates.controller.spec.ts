import { describe, it, expect, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { AffiliatesController } from './affiliates.controller.js';
import { AffiliatesService } from './affiliates.service.js';
import { RolesGuard } from '../auth/roles.guard.js';

// RolesGuard REAL contra los @Roles(...) del controlador.
function canAccess(handler: (...args: never[]) => unknown, role: string): boolean {
  const guard = new RolesGuard(new Reflector());
  const context = {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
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
});
