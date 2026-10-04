import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

@Injectable()
export class RolesGuard implements CanActivate {
    constructor(private reflector: Reflector) { }

    canActivate(context: ExecutionContext): boolean {
        // Lee qué roles se pusieron con @Roles(...) en esta ruta
        const requiredRoles = this.reflector.get<string[]>('roles', context.getHandler());

        // req.user viene de lo que devolvimos en jwt.strategy.ts -> validate()
        const { user } = context.switchToHttp().getRequest();

        // El Super Admin solo usa las rutas hechas para él (@Roles('superadmin'));
        // para ver una campaña "entra" a ella como su admin (ver PlatformService).
        if (user?.role === 'superadmin') return !!requiredRoles?.includes('superadmin');

        // Si la ruta no tiene @Roles(...), no restringimos por rol (solo exige estar logueado)
        if (!requiredRoles) {
            return true;
        }

        return requiredRoles.includes(user.role);
    }
}