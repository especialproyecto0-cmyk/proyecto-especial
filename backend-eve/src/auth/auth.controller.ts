import { Controller, Post, Body, Req, UseGuards, Get, Param, ForbiddenException, Headers } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt auth.guard.js';
import { RolesGuard } from './roles.guard.js';
import { Roles } from './roles.decorator.js';
import type { UserRole } from '../users/user.entity.js';
import { clientConnection } from './client-connection.js';
import { TwoFactorService } from './two-factor.service.js';
import { LoginSessions, NOT_IN_SUPPORT, deviceFrom } from './login-sessions.service.js';
import { AdminTwoFactorService } from './admin-two-factor.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';

// Quien pide su lista de sesiones (ver jwt.strategy.ts)
interface SessionUser {
    userId?: number;
    role?: string;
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
        private readonly adminTwoFactor: AdminTwoFactorService,
        private readonly tenancy: TenancyService,
    ) { }

    // El Admin, con la verificación en dos pasos activa: lo delicado le pide el código (punto 48)
    private adminOf(user: SessionUser) {
        const { username, campaignId } = ownerOf(user);
        if (!campaignId || !user.userId) throw new ForbiddenException(NOT_IN_SUPPORT);
        return { cid: campaignId, userId: user.userId, username };
    }

    private async codeIfActive(user: SessionUser, code: unknown, req: any) {
        if (user.role !== 'admin' || !user.campaignId || !user.userId) return;
        const campaign = this.tenancy.findCampaign(user.campaignId);
        if (campaign && (await this.adminTwoFactor.isActive(campaign, user.userId, 'admin')))
            await this.adminTwoFactor.verifyInPanel(this.adminOf(user), code, clientConnection(req));
    }

    // La conexión, para el límite de intentos por conexión (ver LoginAttempts).
    // app: entra desde la app instalada (para la lista de sesiones abiertas).
    @Post('login')
    // trusted: la ficha de «No pedirlo en este equipo por 30 días» (el Admin de campaña, punto 48)
    login(@Body() body: { username: string; password: string; app?: boolean; trusted?: string }, @Req() req: any) {
        return this.authService.login(body.username, body.password, clientConnection(req), deviceFrom(req, body), body?.trusted);
    }

    // Verificación en dos pasos del Super Admin (ver two-factor.service.ts) y del Admin de campaña
    // (admin-two-factor.service.ts): el pase corto dice cuál. remember: «No pedirlo en este equipo
    // por 30 días» (solo el Admin de campaña).
    // ticket: el pase corto que respondió /auth/login con la contraseña buena.
    // POST /auth/login/code   body: { ticket, code } — el código de la app o uno de respaldo
    @Post('login/code')
    loginCode(@Body() body: { ticket: string; code: string; app?: boolean; remember?: boolean }, @Req() req: any) {
        return this.authService.loginCode(body?.ticket, body?.code, clientConnection(req), deviceFrom(req, body), body?.remember);
    }

    // POST /auth/login/setup   body: { ticket } — activarla: la clave para el QR
    @Post('login/setup')
    setupStart(@Body('ticket') ticket: string) {
        return this.authService.setupStart(ticket);
    }

    // POST /auth/login/setup/confirm   body: { ticket, code } — el primer código de la app
    @Post('login/setup/confirm')
    setupConfirm(@Body() body: { ticket: string; code: string; app?: boolean; remember?: boolean }, @Req() req: any) {
        return this.authService.setupConfirm(body?.ticket, body?.code, clientConnection(req), deviceFrom(req, body), body?.remember);
    }

    // ---- «Seguridad de tu cuenta»: el Admin de campaña y su verificación en dos pasos ----

    // GET /auth/two-factor — cómo está. Solo lee: la ficha de «No pedirlo en este equipo» (para marcar
    // «Este equipo») va en el encabezado X-Eve-Trusted, no en la dirección (no queda en los registros).
    @Get('two-factor')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin')
    twoFactorStatus(@Req() req: { user: SessionUser }, @Headers('x-eve-trusted') trusted?: string) {
        const t = this.adminOf(req.user);
        const campaign = this.tenancy.findCampaign(t.cid);
        return this.adminTwoFactor.status(t.cid, t.userId, campaign?.adminTwoFactor === true, trusted);
    }

    // Cambiar de celular: el código del de ahora, después el QR nuevo y su primer código
    @Post('two-factor/phone')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin')
    twoFactorPhone(@Req() req: any, @Body() body: { code?: string }) {
        return this.adminTwoFactor.changePhoneStart(this.adminOf(req.user), body?.code, clientConnection(req));
    }

    @Post('two-factor/phone/confirm')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin')
    twoFactorPhoneConfirm(@Req() req: any, @Body() body: { code?: string }) {
        return this.adminTwoFactor.changePhoneConfirm(this.adminOf(req.user), body?.code, clientConnection(req));
    }

    // Códigos de respaldo nuevos (los de antes dejan de servir)
    @Post('two-factor/recovery-codes')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin')
    twoFactorCodes(@Req() req: any, @Body() body: { code?: string }) {
        return this.adminTwoFactor.newCodes(this.adminOf(req.user), body?.code, clientConnection(req));
    }

    // «Olvidar» un equipo: vuelve a pedir el código la próxima vez
    @Post('two-factor/devices/:id/forget')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin')
    twoFactorForget(@Req() req: { user: SessionUser }, @Param('id') id: string) {
        const t = this.adminOf(req.user);
        return this.adminTwoFactor.forgetDevice(t.cid, t.userId, id);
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
    // body.code: el Admin con la verificación en dos pasos activa escribe su código
    async closeSession(@Req() req: any, @Param('id') id: string, @Body() body: { code?: string }) {
        const owner = ownerOf(req.user);
        await this.codeIfActive(req.user, body?.code, req);
        return this.sessions.close(owner, id, req.user.sessionId);
    }

    // «Cerrar las otras»: todas menos la de este equipo
    @Post('sessions/close-others')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('admin', 'supervisor', 'viewer')
    async closeOtherSessions(@Req() req: any, @Body() body: { code?: string }) {
        const owner = ownerOf(req.user);
        await this.codeIfActive(req.user, body?.code, req);
        return this.sessions.closeOthers(owner, req.user.sessionId);
    }
}
