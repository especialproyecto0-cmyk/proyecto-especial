import { describe, it, expect } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from './roles.guard.js';

// La guardia que decide, en cada ruta, si el rol del usuario puede entrar.

function context(
  roles: string[] | undefined,
  user: unknown,
  request: { method?: string; path?: string } = {},
  classRoles?: string[],
): ExecutionContext {
  const handler = () => undefined;
  if (roles) Reflect.defineMetadata('roles', roles, handler);
  const controller = class {};
  if (classRoles) Reflect.defineMetadata('roles', classRoles, controller);
  // El coordinador, con «Mis Líderes» prendido salvo que la prueba diga otra cosa
  const withAccess = (user as { role?: string })?.role === 'coordinator' && !('coordinatorAccess' in (user as object))
    ? { ...(user as object), coordinatorAccess: { showLeaders: true } }
    : user;
  return {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user: withAccess, ...request }) }),
  } as unknown as ExecutionContext;
}

const guard = new RolesGuard(new Reflector());

describe('RolesGuard', () => {
  it('un @Roles sobre el controlador entero se cumple; el de la ruta manda sobre él', () => {
    // Solo en el controlador: los demás roles, afuera (antes entraban todos)
    expect(guard.canActivate(context(undefined, { role: 'admin' }, {}, ['admin']))).toBe(true);
    for (const role of ['supervisor', 'viewer', 'coordinator', 'leader', 'llamador', 'digitador']) {
      expect(guard.canActivate(context(undefined, { role }, {}, ['admin']))).toBe(false);
    }
    // La ruta dice otra cosa: manda la ruta
    expect(guard.canActivate(context(['leader'], { role: 'leader' }, {}, ['admin']))).toBe(true);
    expect(guard.canActivate(context(['leader'], { role: 'admin' }, {}, ['admin']))).toBe(false);
  });

  it('deja entrar a los roles de la ruta y a ningún otro', () => {
    expect(
      guard.canActivate(context(['admin', 'supervisor'], { role: 'admin' })),
    ).toBe(true);
    expect(
      guard.canActivate(
        context(['admin', 'supervisor'], { role: 'supervisor' }),
      ),
    ).toBe(true);
    for (const role of [
      'viewer',
      'coordinator',
      'leader',
      'reviewer',
      'pedagogo',
      'pedagogo_afiliados',
      'llamador',
    ]) {
      expect(
        guard.canActivate(context(['admin', 'supervisor'], { role })),
        role,
      ).toBe(false);
    }
  });

  it('el Super Admin solo entra a las rutas hechas para él', () => {
    expect(
      guard.canActivate(context(['superadmin'], { role: 'superadmin' })),
    ).toBe(true);
    expect(guard.canActivate(context(['admin'], { role: 'superadmin' }))).toBe(
      false,
    );
    expect(
      guard.canActivate(
        context(['admin', 'superadmin'], { role: 'superadmin' }),
      ),
    ).toBe(true);
    // Ni siquiera a las que no dicen roles
    expect(guard.canActivate(context(undefined, { role: 'superadmin' }))).toBe(
      false,
    );
  });

  it('un admin de campaña no entra a las rutas del Super Admin', () => {
    expect(guard.canActivate(context(['superadmin'], { role: 'admin' }))).toBe(
      false,
    );
  });

  it('una ruta sin @Roles deja pasar a cualquier rol con sesión (por eso toda ruta debe declararlos — ver qa/route-security.spec.ts)', () => {
    expect(guard.canActivate(context(undefined, { role: 'llamador' }))).toBe(
      true,
    );
  });

  it('un rol que no viene, o viene raro, no entra', () => {
    expect(guard.canActivate(context(['admin'], { role: undefined }))).toBe(
      false,
    );
    expect(guard.canActivate(context(['admin'], { role: 'Admin' }))).toBe(
      false,
    );
    expect(guard.canActivate(context(['admin'], { role: ['admin'] }))).toBe(
      false,
    );
  });

  it('un coordinador con «Mis Líderes» apagado: solo lo de digitar (aunque la ruta sea de su rol)', () => {
    const off = { role: 'coordinator', coordinatorAccess: { showLeaders: false } };
    expect(() => guard.canActivate(context(['coordinator'], off, { method: 'GET', path: '/leaders/by-coordinator/9' }))).toThrow(
      'Todavía no está disponible para ti',
    );
    expect(guard.canActivate(context(['coordinator'], off, { method: 'GET', path: '/coordinator-digit/me' }))).toBe(true);
    // Sin lo que dice el Admin (no debería pasar): cerrado
    expect(() => guard.canActivate(context(['coordinator'], { role: 'coordinator', coordinatorAccess: null }, { method: 'GET', path: '/leaders' }))).toThrow();
  });
});
