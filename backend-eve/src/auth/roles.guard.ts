import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { coordinatorRouteAllowed } from '../digitizers/coordinator-digit.rules.js';

@Injectable()
export class RolesGuard implements CanActivate {
    constructor(private reflector: Reflector) { }

    canActivate(context: ExecutionContext): boolean {
        // Lee qué roles se pusieron con @Roles(...) en esta ruta
        const requiredRoles = this.reflector.get<string[]>('roles', context.getHandler());

        // req.user viene de lo que devolvimos en jwt.strategy.ts -> validate()
        const request = context.switchToHttp().getRequest();
        const { user } = request;

        // El Super Admin solo usa las rutas hechas para él (@Roles('superadmin'));
        // para ver una campaña "entra" a ella como su admin (ver PlatformService).
        if (user?.role === 'superadmin') return !!requiredRoles?.includes('superadmin');

        // Un coordinador con «Mis Líderes» apagado (el Admin lo decide por
        // coordinador) solo usa lo de digitar: lo demás no se le entrega
        if (user?.role === 'coordinator' && !coordinatorRouteAllowed(request.method ?? '', request.path ?? request.url ?? '', user.coordinatorAccess)) {
            throw new ForbiddenException('Todavía no está disponible para ti. El admin te avisará.');
        }

        // El Ayudante de un coordinador solo digita: nunca más que lo de un
        // coordinador con «Mis Líderes» apagado (y además, cada ruta lo dice)
        if (user?.role === 'ayudante' && !coordinatorRouteAllowed(request.method ?? '', request.path ?? request.url ?? '', { showLeaders: false })) {
            throw new ForbiddenException('Como ayudante solo puedes digitar.');
        }

        // Si la ruta no tiene @Roles(...), no restringimos por rol (solo exige estar logueado)
        if (!requiredRoles) {
            return true;
        }

        return requiredRoles.includes(user.role);
    }
}