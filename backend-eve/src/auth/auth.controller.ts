import { Controller, Post, Body, Req, UseGuards, Get, Param, ForbiddenException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt auth.guard.js';
import { RolesGuard } from './roles.guard.js';
import { Roles } from './roles.decorator.js';
import type { UserRole } from '../users/user.entity.js';
import { clientConnection } from './client-connection.js';
import { TwoFactorService } from './two-factor.service.js';
import { LoginSessions, NOT_IN_SUPPORT, deviceFrom } from './login-sessions.service.js';

// Quien pide su lista de sesiones (ver jwt.strategy.ts)
interface SessionUser {
    username: string;
    campaignId: number | null;
    sessionId: string | null;
    sessionVersion: number;
    impersonatedBy?: string | null;
}

// El Super Admin dando soporte entra como el admin: no ve ni cierra sus sesiones
function ownerOf(user: SessionUser) {
    if (user.impersonatedBy) throw new ForbiddenException(NOT_IN_SUPPORT);
    return { username: user.username, campaignId: user.campaignId };
}

@Controller('auth')
export class AuthController {
    constructor(
        private readonly authService: AuthService,
        private readonly twoFactor: TwoFactorService,
        private readonly sessions: LoginSessions,
    ) { }

    // La conexión, para el límite de intentos por conexión (ver LoginAttempts).
    // app: entra desde la app instalada (para la lista de sesiones abiertas).
    @Post('login')
    login(@Body() body: { username: string; password: string; app?: boolean }, @Req() req: any) {
        return this.authService.login(body.username, body.password, clientConnection(req), deviceFrom(req, body));
    }

    // Verificación en dos pasos del Super Admin (ver two-factor.service.ts).
    // ticket: el pase corto que respondió /auth/login con la contraseña buena.
    // POST /auth/login/code   body: { ticket, code } — el código de la app o uno de respaldo
    @Post('login/code')
    loginCode(@Body() body: { ticket: string; code: string; app?: boolean }, @Req() req: any) {
        return this.twoFactor.loginWithCode(body?.ticket, body?.code, clientConnection(req), deviceFrom(req, body));
    }

    // POST /auth/login/setup   body: { ticket } — activarla: la clave para el QR
    @Post('login/setup')
    setupStart(@Body('ticket') ticket: string) {
        return this.twoFactor.setupStart(ticket);
    }

    // POST /auth/login/setup/confirm   body: { ticket, code } — el primer código de la app
    @Post('login/setup/confirm')
    setupConfirm(@Body() body: { ticket: string; code: string; app?: boolean }, @Req() req: any) {
        return this.twoFactor.setupConfirm(body?.ticket, body?.code, clientConnection(req), deviceFrom(req, body));
    }

    // POST /auth/switch-role   body: { role: 'coordinator' | 'leader' }
    // Para quien es Coordinador Y Líder con la misma cédula (una sola cuenta):
    // pide un token nuevo para el otro rol, sin pedir otra contraseña.
    @Post('switch-role')
    @UseGuards(JwtAuthGuard)
    switchRole(@Req() req: any, @Body('role') role: UserRole) {
        return this.authService.switchRole(req.user, role);
    }

    // «Cerrar sesión» en este equipo: sale de la lista de sesiones abiertas.
    // Cualquiera con sesión (los que no están en la lista no tienen sid).
    @Post('logout')
    @UseGuards(JwtAuthGuard)
    logout(@Req() req: { user: SessionUser }) {
        return this.sessions.logout(req.user.sessionId);
    }

    // «Dónde tienes tu sesión abierta» (ver LoginSessions). El Super Admin la
    // ve en Seguridad (platform-security.controller.ts).
    @Get('sessions')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin', 'supervisor', 'viewer')
    mySessions(@Req() req: { user: SessionUser }) {
        return this.sessions.list(ownerOf(req.user), req.user.sessionVersion, req.user.sessionId);
    }

    // Cerrar una desde este equipo (la de este equipo, no: «Cerrar sesión»)
    @Post('sessions/:id/close')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin', 'supervisor', 'viewer')
    closeSession(@Req() req: { user: SessionUser }, @Param('id') id: string) {
        return this.sessions.close(ownerOf(req.user), id, req.user.sessionId);
    }

    // «Cerrar las otras»: todas menos la de este equipo
    @Post('sessions/close-others')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin', 'supervisor', 'viewer')
    closeOtherSessions(@Req() req: { user: SessionUser }) {
        return this.sessions.closeOthers(ownerOf(req.user), req.user.sessionId);
    }
}
