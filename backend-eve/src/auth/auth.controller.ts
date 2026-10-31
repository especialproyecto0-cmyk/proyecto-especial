import { Controller, Post, Body, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt auth.guard.js';
import type { UserRole } from '../users/user.entity.js';
import { clientConnection } from './client-connection.js';
import { TwoFactorService } from './two-factor.service.js';

@Controller('auth')
export class AuthController {
    constructor(
        private readonly authService: AuthService,
        private readonly twoFactor: TwoFactorService,
    ) { }

    // La conexión, para el límite de intentos por conexión (ver LoginAttempts)
    @Post('login')
    login(@Body() body: { username: string; password: string }, @Req() req: any) {
        return this.authService.login(body.username, body.password, clientConnection(req));
    }

    // Verificación en dos pasos del Super Admin (ver two-factor.service.ts).
    // ticket: el pase corto que respondió /auth/login con la contraseña buena.
    // POST /auth/login/code   body: { ticket, code } — el código de la app o uno de respaldo
    @Post('login/code')
    loginCode(@Body() body: { ticket: string; code: string }, @Req() req: any) {
        return this.twoFactor.loginWithCode(body?.ticket, body?.code, clientConnection(req));
    }

    // POST /auth/login/setup   body: { ticket } — activarla: la clave para el QR
    @Post('login/setup')
    setupStart(@Body('ticket') ticket: string) {
        return this.twoFactor.setupStart(ticket);
    }

    // POST /auth/login/setup/confirm   body: { ticket, code } — el primer código de la app
    @Post('login/setup/confirm')
    setupConfirm(@Body() body: { ticket: string; code: string }, @Req() req: any) {
        return this.twoFactor.setupConfirm(body?.ticket, body?.code, clientConnection(req));
    }

    // POST /auth/switch-role   body: { role: 'coordinator' | 'leader' }
    // Para quien es Coordinador Y Líder con la misma cédula (una sola cuenta):
    // pide un token nuevo para el otro rol, sin pedir otra contraseña.
    @Post('switch-role')
    @UseGuards(JwtAuthGuard)
    switchRole(@Req() req: any, @Body('role') role: UserRole) {
        return this.authService.switchRole(req.user, role);
    }
}