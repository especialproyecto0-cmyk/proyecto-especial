import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

@Injectable()
export class RolesGuard implements CanActivate {
    constructor(private reflector: Reflector) { }

    canActivate(context: ExecutionContext): boolean {
        // Lee qué roles se pusieron con @Roles(...) en esta ruta
        const requiredRoles = this.reflector.get<string[]>('roles', context.getHandler());

        // Si la ruta no tiene @Roles(...), no restringimos por rol (solo exige estar logueado)
        if (!requiredRoles) {
            return true;
        }

        // req.user viene de lo que devolvimos en jwt.strategy.ts -> validate()
        const { user } = context.switchToHttp().getRequest();
        return requiredRoles.includes(user.role);
    }
}