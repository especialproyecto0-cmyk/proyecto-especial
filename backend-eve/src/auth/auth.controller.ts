import { Controller, Post, Body, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt auth.guard.js';
import type { UserRole } from '../users/user.entity.js';
import { clientConnection } from './client-connection.js';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) { }

    // La conexión, para el límite de intentos por conexión (ver LoginAttempts)
    @Post('login')
    login(@Body() body: { username: string; password: string }, @Req() req: any) {
        return this.authService.login(body.username, body.password, clientConnection(req));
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