import { describe, it, expect, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { NotebookController } from './notebook.controller.js';

// El RolesGuard lee el permiso de cada ruta: si una se queda sin @Roles, la
// abriría cualquiera que haya entrado (y la libreta es privada del Visor). El
// Auxiliar del Visor (punto 60) usa la libreta de su Visor; «Tus auxiliares»
// (las contraseñas de su equipo) es solo del Visor.
describe('Mi libreta: las rutas solo para el Visor y su auxiliar', () => {
  const reflector = new Reflector();
  const routes = Object.getOwnPropertyNames(NotebookController.prototype).filter((name) => name !== 'constructor');

  it('cada ruta lleva @Roles del Visor (y su auxiliar, menos «Tus auxiliares»)', () => {
    expect(routes.length).toBeGreaterThan(15);
    for (const name of routes) {
      const handler = (NotebookController.prototype as any)[name];
      expect(reflector.get('roles', handler), name).toEqual(name === 'team' ? ['viewer'] : ['viewer', 'visor_aux']);
    }
  });
});

// Por validar n.º 2 de la fase 4: con el Visor suspendido o eliminado, su auxiliar no usa NADA de la libreta. Antes
// «buscar a quién traer», las caras y «ya está en EVE» no lo revisaban.
describe('Mi libreta: cada ruta revisa primero a quién le pertenece (actors.of)', () => {
  const SUSPENDED = new Error('VISOR_SUSPENDED');
  // Servicios de mentira: cualquier llamada devuelve {} (no deberían llegar a usarse)
  const anything = () => new Proxy({}, { get: () => vi.fn().mockResolvedValue({}) });

  it('todas las rutas se detienen si el Visor de ese auxiliar ya no puede', async () => {
    const actors = { of: vi.fn().mockRejectedValue(SUSPENDED) };
    const controller = new NotebookController(anything() as never, anything() as never, anything() as never, actors as never, anything() as never);
    const req = { user: { userId: 7, role: 'visor_aux', helperOf: 'VIS-1' } };
    const names = Object.getOwnPropertyNames(NotebookController.prototype).filter((name) => name !== 'constructor');
    for (const name of names) {
      actors.of.mockClear();
      const run = (controller as any)[name](req, 1, 1, {}, {});
      await expect(Promise.resolve(run), name).rejects.toBe(SUSPENDED);
      expect(actors.of, name).toHaveBeenCalledWith(req);
    }
  });

  it('quitar una invitada que no es de esa reunión no le borra el contacto a nadie', async () => {
    const actors = { of: vi.fn().mockResolvedValue({ owner: 3, userId: 7, aux: true }) };
    const meetings = { removeGuest: vi.fn().mockResolvedValue({ removed: true, gone: false }) };
    const contacts = { guestRemoved: vi.fn() };
    const controller = new NotebookController({} as never, meetings as never, contacts as never, actors as never, {} as never);
    await expect(controller.removeGuest({}, 5, 99)).resolves.toEqual({ removed: true });
    expect(contacts.guestRemoved).not.toHaveBeenCalled();
    // Si sí estaba en esa reunión, su contacto (sin pasar a afiliado) se va con ella, como siempre
    meetings.removeGuest.mockResolvedValue({ removed: true, gone: true });
    await expect(controller.removeGuest({}, 5, 99)).resolves.toEqual({ removed: true });
    expect(contacts.guestRemoved).toHaveBeenCalledWith(3, 99);
  });
});
