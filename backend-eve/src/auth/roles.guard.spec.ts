import { describe, it, expect } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from './roles.guard.js';

// La guardia que decide, en cada ruta, si el rol del usuario puede entrar.

function context(roles: string[] | undefined, user: unknown): ExecutionContext {
  const handler = () => undefined;
  if (roles) Reflect.defineMetadata('roles', roles, handler);
  return {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

const guard = new RolesGuard(new Reflector());

describe('RolesGuard', () => {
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
});
