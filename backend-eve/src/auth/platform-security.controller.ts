import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './jwt auth.guard.js';
import { RolesGuard } from './roles.guard.js';
import { Roles } from './roles.decorator.js';
import { TwoFactorService } from './two-factor.service.js';
import { clientConnection } from './client-connection.js';

// Super Admin › Seguridad: su verificación en dos pasos (ver two-factor.service.ts).
// Todo pide el código de la app (o uno de respaldo) y, menos «Cambiar de
// celular» al empezar, responde un pase nuevo para este equipo: los de los
// otros equipos dejan de servir.
type Req = { user: { username: string; sessionId?: string | null; sessionVersion?: number } } & Parameters<typeof clientConnection>[0];

@Controller('platform/security')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformSecurityController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @Get()
  @Roles('superadmin')
  status(@Req() req: Req) {
    return this.twoFactor.status(req.user.username);
  }

  // body: { code } — el código del celular de ahora; responde la clave nueva (QR)
  @Post('phone')
  @Roles('superadmin')
  changePhoneStart(@Req() req: Req, @Body('code') code: string) {
    return this.twoFactor.changePhoneStart(
      req.user.username,
      code,
      clientConnection(req),
    );
  }

  // body: { code } — el primer código del celular nuevo
  @Post('phone/confirm')
  @Roles('superadmin')
  changePhoneConfirm(@Req() req: Req, @Body('code') code: string) {
    return this.twoFactor.changePhoneConfirm(
      req.user.username,
      code,
      clientConnection(req),
      req.user.sessionId,
    );
  }

  // body: { code } — los 10 nuevos (se muestran esta única vez); los de antes dejan de servir
  @Post('recovery-codes')
  @Roles('superadmin')
  newCodes(@Req() req: Req, @Body('code') code: string) {
    return this.twoFactor.newCodes(
      req.user.username,
      code,
      clientConnection(req),
      req.user.sessionId,
    );
  }

  // «Dónde tienes tu sesión abierta» (ver LoginSessions)
  @Get('sessions')
  @Roles('superadmin')
  sessions(@Req() req: Req) {
    return this.twoFactor.sessionsOf(
      req.user.username,
      req.user.sessionVersion ?? 0,
      req.user.sessionId ?? null,
    );
  }

  // body: { code } — cerrar una, desde este equipo
  @Post('sessions/:id/close')
  @Roles('superadmin')
  closeSession(@Req() req: Req, @Param('id') id: string, @Body('code') code: string) {
    return this.twoFactor.closeSession(
      req.user.username,
      code,
      id,
      clientConnection(req),
      req.user.sessionId,
    );
  }

  // body: { code } — «Cerrar las otras»; este equipo recibe un pase nuevo
  @Post('close-other-sessions')
  @Roles('superadmin')
  closeOtherSessions(@Req() req: Req, @Body('code') code: string) {
    return this.twoFactor.closeOtherSessions(
      req.user.username,
      code,
      clientConnection(req),
      req.user.sessionId,
    );
  }
}
