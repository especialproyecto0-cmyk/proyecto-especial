import { afterEach, describe, expect, it } from 'vitest';
import { clientMode, ownerOnlyInClientMode } from './client-mode.js';
import { SystemService } from '../system/system.service.js';
import { tenantStorage } from './tenant-context.js';

// Hallazgo n.º 90: en las instalaciones que se venden (CLIENT_MODE), las herramientas del dueño se escondían en la
// pantalla, pero el servidor se las seguía dando al Admin del cliente si las pedía directo.
describe('el modo cliente en el servidor', () => {
  const saved = process.env.CLIENT_MODE;
  afterEach(() => {
    if (saved === undefined) delete process.env.CLIENT_MODE;
    else process.env.CLIENT_MODE = saved;
  });

  it('cierra al Admin lo de Credenciales, Revisión de fotos, Censo y Distancia al puesto', () => {
    for (const [method, path] of [
      ['POST', '/users/suspend'],
      ['POST', '/users/bulk-reset-password'],
      ['POST', '/users/delete-all-access/'],
      ['DELETE', '/users/by-cedula/123'],
      ['PATCH', '/users/by-cedula/123/reset-password'],
      ['POST', '/users/removed/7/recover'],
      ['GET', '/affiliates/review-summary'],
      ['GET', '/affiliates/for-review/by-leader/55'],
      ['PATCH', '/affiliates/66/review'],
      ['POST', '/census/cross'],
      ['GET', '/CENSUS/status'],
      ['POST', '/transport/walk/calculate'],
      ['GET', '/transport/walk/places?x=1'],
    ])
      expect(
        ownerOnlyInClientMode(method, path, 'admin'),
        `${method} ${path}`,
      ).toBe(true);
  });

  it('deja lo que el cliente sí ve: la lista de cuentas (Informes), crear cuentas, el plazo, el latido y lo demás', () => {
    for (const [method, path] of [
      ['GET', '/users'],
      ['POST', '/users/bulk-generate'],
      ['POST', '/users/access-until'],
      ['POST', '/users/pedagogos'],
      ['PATCH', '/users/heartbeat'],
      ['GET', '/users/removed/similar'],
      ['GET', '/affiliates/page'],
      ['GET', '/transport/plan/overview'],
    ])
      expect(
        ownerOnlyInClientMode(method, path, 'admin'),
        `${method} ${path}`,
      ).toBe(false);
    // Solo al Admin: el revisor sigue con su revisión de fotos
    expect(
      ownerOnlyInClientMode('GET', '/affiliates/review-summary', 'reviewer'),
    ).toBe(false);
  });

  it('solo con CLIENT_MODE=true', () => {
    delete process.env.CLIENT_MODE;
    expect(clientMode()).toBe(false);
    process.env.CLIENT_MODE = 'true';
    expect(clientMode()).toBe(true);
  });

  it('los interruptores de lo que ven los líderes: el Admin del cliente no los cambia; el soporte sí', async () => {
    process.env.CLIENT_MODE = 'true';
    const service = new SystemService(
      ...(Array.from({ length: 20 }, () => ({})) as []),
    );
    const run = (impersonatedBy?: string) =>
      tenantStorage.run(
        {
          campaignId: 1,
          user: { username: 'admin', role: 'admin', impersonatedBy },
        } as never,
        () => service.updateSettings({ hideNotFoundFromLeaders: true }),
      );
    await expect(run()).rejects.toThrow('Esto lo maneja quien te instaló EVE.');
    // Con soporte pasa el freno (y sigue al guardado, que aquí no tiene base)
    await expect(run('superadmin')).rejects.not.toThrow(
      'Esto lo maneja quien te instaló EVE.',
    );
  });
});
