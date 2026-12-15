import { Controller, Get, Post, Patch, Delete, Body, Param, Req, UseGuards } from '@nestjs/common';
import { UsersService } from './users.service.js';
import { UserRole } from './user.entity.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { JwtService } from '@nestjs/jwt';
import { LoginSessions } from '../auth/login-sessions.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { campaignForUser } from '../auth/auth.service.js';
import { RequireSecurityCode } from '../tenancy/security-code.guard.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { ACCESS_UNTIL, BULK_GENERATE, BULK_RESET, BULK_STAFF, REACTIVATE, REMOVE_ACCOUNT, RESET_ONE, staffCreated, SUSPEND, UNLOCK } from '../sensitive-log/sensitive-specs.js';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwt: JwtService,
    private readonly sessions: LoginSessions,
    private readonly tenancy: TenancyService,
  ) {}

  @Get()
  @Roles('admin')
  findAll() {
    return this.usersService.findAll();
  }

  // (POST /users, crear una cuenta con cualquier usuario, se quitó: ninguna pantalla la usaba y no revisaba que el
  // usuario no fuera de otra campaña; hallazgo n.º 8. Las cuentas se crean desde Credenciales y cada pantalla de equipo.)

  // POST /users/bulk-generate   body: { candidates: [{ personCedula, role }, ...] }
  @Post('bulk-generate')
  @Roles('admin')
  @Sensitive(BULK_GENERATE)
  bulkGenerate(@Body('candidates') candidates: any[]) {
    return this.usersService.bulkGenerateCredentials(candidates);
  }

  // POST /users/staff/bulk-generate   body: { role, people: [{ firstName, lastName }, ...] }
  // Carga masiva de un Excel de Nombres/Apellidos para las 4 cuentas de staff
  // (Revisor, Pedagogo de Líderes, Pedagogo de Afiliados, Supervisor).
  @Post('staff/bulk-generate')
  @Roles('admin')
  @Sensitive(BULK_STAFF)
  bulkCreateStaff(@Body() body: { role: UserRole; people: Array<{ firstName: string; lastName: string }> }) {
    return this.usersService.bulkCreateStaffAccounts(body.role, body.people ?? []);
  }

  // POST /users/reviewers   body: { firstName, lastName }
  // Crea un Revisor de fotos nuevo (persona + credenciales) desde cero — no pide
  // cédula, se genera un id sintético (ver createReviewer en el service).
  @Post('reviewers')
  @Roles('admin')
  @Sensitive(staffCreated('reviewer'))
  createReviewer(@Body() body: { firstName: string; lastName: string }) {
    return this.usersService.createReviewer(body.firstName, body.lastName);
  }

  // POST /users/pedagogos   body: { firstName, lastName }
  // Crea un Pedagogo nuevo (persona + credenciales) — mismo patrón que un Revisor.
  @Post('pedagogos')
  @Roles('admin')
  @Sensitive(staffCreated('pedagogo'))
  createPedagogo(@Body() body: { firstName: string; lastName: string }) {
    return this.usersService.createPedagogo(body.firstName, body.lastName);
  }

  // POST /users/pedagogos-afiliados   body: { firstName, lastName }
  // Crea un Pedagogo de Afiliados nuevo — rol aparte del Pedagogo de Líderes.
  @Post('pedagogos-afiliados')
  @Roles('admin')
  @Sensitive(staffCreated('pedagogo_afiliados'))
  createPedagogoAfiliados(@Body() body: { firstName: string; lastName: string }) {
    return this.usersService.createPedagogoAfiliados(body.firstName, body.lastName);
  }

  // POST /users/supervisores   body: { firstName, lastName }
  // Crea un Supervisor nuevo — un "admin" recortado (ver UserRole).
  @Post('supervisores')
  @Roles('admin')
  @Sensitive(staffCreated('supervisor'))
  createSupervisor(@Body() body: { firstName: string; lastName: string }) {
    return this.usersService.createSupervisor(body.firstName, body.lastName);
  }

  // POST /users/visores   body: { firstName, lastName }
  // Crea un Visor nuevo — solo consulta, no puede actuar en nada (ver UserRole).
  @Post('visores')
  @Roles('admin')
  @Sensitive(staffCreated('viewer'))
  createViewer(@Body() body: { firstName: string; lastName: string }) {
    return this.usersService.createViewer(body.firstName, body.lastName);
  }

  // POST /users/llamadores   body: { firstName, lastName }
  // Crea un Llamador nuevo — solo registra llamadas a Afiliados (ver UserRole).
  @Post('llamadores')
  @Roles('admin')
  @Sensitive(staffCreated('llamador'))
  createLlamador(@Body() body: { firstName: string; lastName: string }) {
    return this.usersService.createLlamador(body.firstName, body.lastName);
  }

  // PATCH /users/heartbeat   body opcional: { lat, lng } — el frontend lo llama cada
  // ~30s mientras la página está abierta, para marcar "sigo aquí". Cualquier rol
  // logueado puede llamarlo (es sobre sí mismo, identificado por su propio token).
  // Hoy solo el Pedagogo manda lat/lng (ver useHeartbeat), para el mapa de Pedagogía.
  @Patch('heartbeat')
  @Roles('admin', 'coordinator', 'leader', 'reviewer', 'pedagogo', 'pedagogo_afiliados', 'supervisor', 'viewer', 'llamador', 'digitador', 'ayudante', 'visor_aux', 'encargado_punto')
  // Responde también su plazo de acceso (lo trae jwt.strategy.ts en cada
  // petición): la app avisa "Tu acceso vence hoy a las…" cuando falta poco.
  async heartbeat(@Req() req: any, @Body() body: { lat?: number; lng?: number }) {
    // Dando soporte, quien está adentro es el Super Admin: no marca al Admin «en línea» ni le
    // suma actividad (docs/contexto.md, punto 50)
    if (!req.user.impersonatedBy) await this.usersService.touchLastSeen(req.user.personCedula, body?.lat, body?.lng, req.user);
    // Y cómo debe verse la app (modo discreto de toda la app, ver docs/adr/0015): si el
    // Super Admin lo prende o lo apaga, quien está adentro lo ve sin volver a entrar.
    const campaign = campaignForUser(this.tenancy.findCampaign(req.user.campaignId), this.tenancy.look(), req.user.role);
    return { ok: true, accessUntil: req.user.accessUntil ?? null, campaign };
  }

  // DELETE /users/by-cedula/:personCedula
  @Delete('by-cedula/:personCedula')
  @Roles('admin')
  @Sensitive(REMOVE_ACCOUNT)
  deleteByCedula(@Param('personCedula') personCedula: string) {
    return this.usersService.deleteFromCredentials(personCedula);
  }

  // POST /users/delete-all-access   body: { specialCode } — «BORRAR CREDENCIALES»:
  // quita todas las cuentas menos las de Admin, de una vez en el servidor (antes
  // la pantalla mandaba una petición por cuenta y, si se cortaba, quedaban unas sí
  // y otras no). Como los demás borrados grandes: con el código de seguridad y un
  // respaldo antes. Las personas y sus datos se quedan; solo se van las cuentas.
  @Post('delete-all-access')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar credenciales')
  deleteAllAccess() {
    return this.usersService.deleteAllAccess();
  }

  // POST /users/bulk-reset-password   body: { cedulas: [] } — contraseña nueva a varios (nunca a un Admin ni a un Visor: van de a una, con el código)
  // Suspender / reactivar (uno o varios): body { cedulas }
  @Post('suspend')
  @Roles('admin')
  @Sensitive(SUSPEND)
  suspend(@Body('cedulas') cedulas?: string[]) {
    return this.usersService.setSuspended(cedulas, true);
  }

  @Post('reactivate')
  @Roles('admin')
  @Sensitive(REACTIVATE)
  reactivate(@Body('cedulas') cedulas?: string[]) {
    return this.usersService.setSuspended(cedulas, false);
  }

  // Plazo de acceso (uno o varios): body { cedulas, until } — until en ISO, o null para quitarlo
  @Post('access-until')
  @Roles('admin')
  @Sensitive(ACCESS_UNTIL)
  setAccessUntil(@Body() body: { cedulas?: string[]; until?: string | null }) {
    return this.usersService.setAccessUntil(body?.cedulas, body?.until ?? null);
  }

  // Desbloquear (uno o varios): quita la pausa por intentos fallidos al entrar.
  // body { cedulas }
  @Post('unlock-login')
  @Roles('admin')
  @Sensitive(UNLOCK)
  unlockLogin(@Body('cedulas') cedulas?: string[]) {
    return this.usersService.unlockLogin(cedulas);
  }

  @Post('bulk-reset-password')
  @Roles('admin')
  @Sensitive(BULK_RESET)
  bulkResetPasswords(@Body('cedulas') cedulas?: string[]) {
    return this.usersService.bulkResetPasswords(cedulas);
  }

  // PATCH /users/by-cedula/:personCedula/reset-password   body opcional: { specialCode }
  @Patch('by-cedula/:personCedula/reset-password')
  @Roles('admin')
  @Sensitive(RESET_ONE)
  async resetPassword(@Param('personCedula') personCedula: string, @Body('specialCode') specialCode: string | undefined, @Req() req: any) {
    const result = await this.usersService.resetPassword(personCedula, specialCode);
    // El admin que se da una contraseña nueva a sí mismo (por ejemplo, porque en
    // «Dónde tienes tu sesión abierta» vio un equipo que no conoce): sus otras
    // sesiones se cierran, y este equipo recibe un pase nuevo y sigue adentro.
    const me = req.user;
    if (result.username !== me?.username || me.impersonatedBy) return result;
    const sv = (await this.usersService.sessionState(me.username))?.sessionVersion ?? 0;
    await this.sessions.renew(me.sessionId, sv);
    const access_token = this.jwt.sign({
      sub: me.userId,
      username: me.username,
      role: me.role,
      personCedula: me.personCedula,
      cid: me.campaignId,
      sv,
      ...(me.sessionId ? { sid: me.sessionId } : {}),
    });
    return { ...result, access_token };
  }
}