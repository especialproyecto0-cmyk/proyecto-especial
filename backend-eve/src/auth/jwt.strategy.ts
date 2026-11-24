import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UsersService } from '../users/users.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { PlatformAdmin } from '../tenancy/platform-admin.entity.js';
import { DataSource } from 'typeorm';
import { jwtSecret } from './jwt-secret.js';
import { schemaFor } from '../tenancy/entities.js';
import { LoginSessions, tracksSessions } from './login-sessions.service.js';

// Lo que ve quien queda por fuera (ver Login.jsx y el 401 de api/axios.js).
export const SUSPENDED_MESSAGE = 'Tu cuenta está suspendida.';
export const PASSWORD_CHANGED_MESSAGE = 'Tu contraseña cambió. Pídele la nueva al Admin.';
export const EXPIRED_MESSAGE = 'Tu plazo de acceso terminó.';
// El Super Admin entra con verificación en dos pasos (ver two-factor.service.ts):
// un pase de antes, o de una sesión que se cerró, ya no sirve
export const SUPERADMIN_SESSION_CLOSED = 'Tu sesión se cerró. Vuelve a entrar con tu código de verificación.';
export const SESSION_ENDED_MESSAGE = 'Tu sesión terminó. Vuelve a iniciar sesión.';

// Se le venció el plazo de acceso (Credenciales › Plazo)
export function accessExpired(account: { accessUntil?: Date | null }, now = Date.now()): boolean {
    return !!account.accessUntil && new Date(account.accessUntil).getTime() <= now;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
    constructor(
        private readonly usersService: UsersService,
        private readonly tenancy: TenancyService,
        private readonly dataSource: DataSource,
        // Dónde tiene abierta su sesión (admin, supervisor, visor y Super Admin)
        @Optional() private readonly sessions?: LoginSessions,
    ) {
        super({
            // Busca el token en el header "Authorization: Bearer <token>"
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false, // si el token expiró, lo rechaza
            secretOrKey: jwtSecret(), // la misma de auth.module.ts
        });
    }

    // Esto se ejecuta automáticamente en CADA petición con token válido.
    // Además de que el token en sí sea válido, confirmamos que la persona
    // TODAVÍA tenga credenciales, no esté suspendida y no le hayan cambiado la
    // contraseña (sv) — si el Admin hizo cualquiera de esas cosas, aunque su
    // token siga siendo válido por tiempo, aquí se rechaza de inmediato en la
    // siguiente petición que haga.
    async validate(payload: any) {
        // El pase corto de la verificación en dos pasos solo sirve para escribir el código
        if (payload.purpose) throw new UnauthorizedException('Tu sesión terminó. Vuelve a iniciar sesión.');

        // Super Admin: no es de ninguna campaña. Que siga existiendo, que el
        // pase venga de la verificación en dos pasos (mfa) y que no se haya
        // cerrado su sesión desde Seguridad (sv).
        // Los pases de las cuentas que ven todo (Super Admin, Admin, Supervisor, Visor) traen su sesión (sid), y el de
        // soporte la del Super Admin (isid), y tiene que seguir abierta. Así, aunque alguien tuviera la llave de los
        // pases, no podría fabricar uno: le haría falta una sesión abierta de verdad (hallazgo n.º 26). Los pases sin
        // sesión eran de antes de las sesiones y vencieron hace mucho (duran 8 horas).
        if (payload.role === 'superadmin') {
            await this.assertSuperadminSession(payload.username, payload.mfa ? payload.sv : undefined);
            if (!payload.sid) throw new UnauthorizedException(SUPERADMIN_SESSION_CLOSED);
            await this.sessions?.assertOpen(payload.sid, 'superadmin');
            return {
                userId: payload.sub,
                username: payload.username,
                role: 'superadmin',
                personCedula: null,
                campaignId: null,
                sessionId: payload.sid ?? null,
                sessionVersion: payload.sv ?? 0,
            };
        }

        // El Super Admin dando soporte en una campaña (imp): su sesión tiene que
        // seguir abierta (isv). Los pases de soporte de antes no lo traen.
        if (payload.imp) {
            await this.assertSuperadminSession(payload.imp, payload.isv);
            if (!payload.isid) throw new UnauthorizedException(SUPERADMIN_SESSION_CLOSED);
            await this.sessions?.assertOpen(payload.isid, 'superadmin');
        }

        // Una campaña suspendida deja afuera a todos los suyos, al instante
        // (menos al Super Admin que entró como soporte: imp).
        const campaignId = this.tenancy.currentCampaignId();
        const campaign = campaignId === undefined ? undefined : await this.tenancy.findCampaignFresh(campaignId);
        if (!campaign || (!campaign.active && !payload.imp)) {
            throw new UnauthorizedException('Esta campaña está suspendida. Contacta a tu proveedor.');
        }

        const account = await this.usersService.sessionState(payload.username);

        if (!account) {
            throw new UnauthorizedException('Tu acceso fue revocado');
        }
        // El Super Admin dando soporte (imp) entra igual, como con la campaña suspendida.
        if (!payload.imp) {
            if (account.suspendedAt) throw new UnauthorizedException(SUSPENDED_MESSAGE);
            if (accessExpired(account)) throw new UnauthorizedException(EXPIRED_MESSAGE);
            // Los pases de antes de esta función no traen sv: valen como 0.
            if ((payload.sv ?? 0) !== account.sessionVersion) throw new UnauthorizedException(PASSWORD_CHANGED_MESSAGE);
            // La cerró desde otro equipo (ver LoginSessions). Las cuentas que ven todo, siempre con su sesión.
            if (tracksSessions(payload.role) && !payload.sid) throw new UnauthorizedException(SESSION_ENDED_MESSAGE);
            if (payload.sid) await this.sessions?.assertOpen(payload.sid, payload.role);
        }

        // El coordinador: qué le dejó ver el Admin (ver coordinatorRouteAllowed en RolesGuard)
        let coordinatorAccess: { showLeaders: boolean } | undefined;
        if (payload.role === 'coordinator') {
            const [row] = await this.dataSource.query(
                `SELECT "showLeaders" FROM "${schemaFor(campaignId!)}".coordinators WHERE "personCedula" = $1`,
                [payload.personCedula],
            );
            coordinatorAccess = { showLeaders: !!row?.showLeaders };
        }

        return {
            userId: payload.sub,
            username: payload.username,
            role: payload.role,
            personCedula: payload.personCedula,
            campaignId,
            impersonatedBy: payload.imp ?? null,
            accessUntil: account.accessUntil ?? null,
            sessionId: payload.imp ? null : (payload.sid ?? null),
            sessionVersion: payload.sv ?? 0,
            ...(coordinatorAccess ? { coordinatorAccess } : {}),
            // El Ayudante: para qué coordinador digita (ver CoordinatorHelpersService); el Auxiliar
            // del Visor: en la libreta de qué Visor trabaja (ver notebook/notebook-actors.service.ts)
            ...(payload.role === 'ayudante' || payload.role === 'visor_aux' ? { helperOf: account.helperOf ?? null } : {}),
            // El Encargado de punto: de qué punto de transporte es (ver transport-day.service.ts)
            ...(payload.role === 'encargado_punto' ? { transportPointId: account.transportPointId ?? null } : {}),
        };
    }

    private async assertSuperadminSession(username: string, sessionVersion: number | undefined) {
        const admin = await this.dataSource
            .getRepository(PlatformAdmin)
            .findOne({ where: { username }, select: { id: true, sessionVersion: true } });
        if (!admin) throw new UnauthorizedException('Tu acceso fue revocado');
        if (sessionVersion === undefined || sessionVersion !== admin.sessionVersion)
            throw new UnauthorizedException(SUPERADMIN_SESSION_CLOSED);
    }
}