import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UsersService } from '../users/users.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { PlatformAdmin } from '../tenancy/platform-admin.entity.js';
import { DataSource } from 'typeorm';
import { jwtSecret } from './jwt-secret.js';
import { schemaFor } from '../tenancy/entities.js';

// Lo que ve quien queda por fuera (ver Login.jsx y el 401 de api/axios.js).
export const SUSPENDED_MESSAGE = 'Tu cuenta está suspendida.';
export const PASSWORD_CHANGED_MESSAGE = 'Tu contraseña cambió. Pídele la nueva al Admin.';
export const EXPIRED_MESSAGE = 'Tu plazo de acceso terminó.';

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
        // Super Admin: no es de ninguna campaña — basta con que siga existiendo.
        if (payload.role === 'superadmin') {
            const exists = await this.dataSource.getRepository(PlatformAdmin).existsBy({ username: payload.username });
            if (!exists) throw new UnauthorizedException('Tu acceso fue revocado');
            return { userId: payload.sub, username: payload.username, role: 'superadmin', personCedula: null, campaignId: null };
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
            ...(coordinatorAccess ? { coordinatorAccess } : {}),
        };
    }
}