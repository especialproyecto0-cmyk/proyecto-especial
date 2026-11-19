import { describe, it, expect } from 'vitest';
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
