import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { coordinatorRouteAllowed } from '../digitizers/coordinator-digit.rules.js';
import { trimTrailingSlashes } from '../shared/trailing-slash.js';

// Lo único que usa el Encargado de punto (ver transport/transport-day.service.ts)
const POINT_ROUTES: Array<[string, RegExp]> = [
    ['*', /^\/transport\/point(\/.*)?$/],
    ['*', /^\/transport\/push(\/.*)?$/],
    ['PATCH', /^\/users\/heartbeat$/],
    ['*', /^\/auth(\/.*)?$/],
];
export function pointRouteAllowed(method: string, path: string): boolean {
    const m = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
    const p = trimTrailingSlashes(path.split('?')[0]) || '/';
    return POINT_ROUTES.some(([allowed, re]) => (allowed === '*' || allowed === m) && re.test(p));
}

// Lo único que usa el Auxiliar del Visor (docs/contexto.md, punto 60): la libreta de su Visor, su
// latido y entrar o salir. Nada más de la campaña, ni siquiera las rutas sin @Roles.
const AUX_ROUTES: Array<[string, RegExp]> = [
    ['*', /^\/notebook(\/.*)?$/],
    ['PATCH', /^\/users\/heartbeat$/],
    ['*', /^\/auth(\/.*)?$/],
];
export function auxRouteAllowed(method: string, path: string): boolean {
    const m = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
    const p = trimTrailingSlashes(path.split('?')[0]) || '/';
    return AUX_ROUTES.some(([allowed, re]) => (allowed === '*' || allowed === m) && re.test(p));
}

@Injectable()
export class RolesGuard implements CanActivate {
    constructor(private reflector: Reflector) { }

    canActivate(context: ExecutionContext): boolean {
        // Lee qué roles se pusieron con @Roles(...) en esta ruta; si la ruta no dice, los del
        // controlador entero (el de la ruta manda). Antes solo se leía el de la ruta: un @Roles
        // puesto sobre el controlador no se cumplía, aunque la prueba de rutas (route-security)
        // lo daba por bueno (auditoría de seguridad, área 2, docs/contexto.md punto 53).
        const requiredRoles = this.reflector.getAllAndOverride<string[] | undefined>('roles', [context.getHandler(), context.getClass()]);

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

        // El Encargado de un punto de transporte solo usa lo de su punto (y lo
        // que usa cualquier cuenta): nunca rutas sin @Roles de otras pantallas
        if (user?.role === 'encargado_punto' && !pointRouteAllowed(request.method ?? '', request.path ?? request.url ?? '')) {
            throw new ForbiddenException('Desde el usuario del punto solo se trabaja el punto.');
        }

        // El Auxiliar del Visor solo usa la libreta de su Visor (y lo que usa cualquier cuenta)
        if (user?.role === 'visor_aux' && !auxRouteAllowed(request.method ?? '', request.path ?? request.url ?? '')) {
            throw new ForbiddenException('Como auxiliar solo trabajas en la libreta del Visor.');
        }

        // Si la ruta no tiene @Roles(...), no restringimos por rol (solo exige estar logueado)
        if (!requiredRoles) {
            return true;
        }

        return requiredRoles.includes(user.role);
    }
}