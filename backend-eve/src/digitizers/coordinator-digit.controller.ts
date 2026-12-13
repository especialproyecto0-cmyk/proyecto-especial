import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CoordinatorDigitService } from './coordinator-digit.service.js';
import { CoordinatorHelpersService } from './coordinator-helpers.service.js';
import type { DraftData } from './digitizer-sheets.service.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { COORDINATOR_ACCESS, LEADER_DIGIT, LEADER_TRUST, LEADER_DIGIT_OFF_COORDINATORS, serverExcel } from '../sensitive-log/sensitive-specs.js';
import { LeaderDigitService } from './leader-digit.service.js';

// El coordinador que digita los afiliados de sus líderes (ver CoordinatorDigitService).
// Sus ayudantes usan lo mismo (menos las fotos de personas): digitan para él.
@Controller('coordinator-digit')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorDigitController {
  constructor(
    private readonly service: CoordinatorDigitService,
    private readonly helpers: CoordinatorHelpersService,
  ) {}

  // GET /coordinator-digit/helpers — «Tus ayudantes para digitar»: los que le dio el admin, con su usuario y su contraseña
  @Get('helpers')
  @Roles('coordinator')
  myHelpers(@Req() req: any) {
    return this.helpers.mine(req.user);
  }

  @Get('me')
  @Roles('coordinator', 'ayudante', 'leader')
  me(@Req() req: any) {
    return this.service.me(req.user);
  }

  @Get('leaders')
  @Roles('coordinator', 'ayudante', 'leader')
  leaders(@Req() req: any) {
    return this.service.myLeaders(req.user);
  }

  // GET /coordinator-digit/check?cedula=…&leader=…
  @Get('check')
  @Roles('coordinator', 'ayudante', 'leader')
  check(@Req() req: any, @Query('cedula') cedula: unknown, @Query('leader') leader: unknown) {
    return this.service.check(req.user, cedula, leader);
  }

  @Post('affiliates')
  @Roles('coordinator', 'ayudante', 'leader')
  add(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.service.add(req.user, body ?? {});
  }

  @Get('leaders/:cedula/drafts')
  @Roles('coordinator', 'ayudante', 'leader')
  drafts(@Req() req: any, @Param('cedula') cedula: string) {
    return this.service.myDrafts(req.user, cedula);
  }

  // GET /coordinator-digit/search?q=… — «Buscar en todo lo que enviaste» (cédula o nombre)
  @Get('search')
  @Roles('coordinator', 'ayudante', 'leader')
  search(@Req() req: any, @Query('q') q: string) {
    return this.service.searchMine(req.user, q);
  }

  // GET /coordinator-digit/returned — lo que le devolvieron para corregir, de todos sus líderes
  @Get('returned')
  @Roles('coordinator', 'ayudante', 'leader')
  returned(@Req() req: any) {
    return this.service.myReturned(req.user);
  }

  // «Lo que no entró» (si el Admin se lo deja ver)
  @Get('not-in')
  @Roles('coordinator', 'ayudante', 'leader')
  notIn(@Req() req: any) {
    return this.service.myNotIn(req.user);
  }

  @Patch('drafts/:id')
  @Roles('coordinator', 'ayudante', 'leader')
  correct(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Partial<DraftData>) {
    return this.service.correct(req.user, id, body ?? {});
  }

  @Delete('drafts/:id')
  @Roles('coordinator', 'ayudante', 'leader')
  remove(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.remove(req.user, id);
  }

  @Get('drafts/:id/photo-ticket')
  @Roles('coordinator', 'ayudante', 'leader')
  photoTicket(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.photoTicket(req.user, id);
  }

  @Post('drafts/:id/photo')
  @Roles('coordinator', 'ayudante', 'leader')
  savePhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('photoPath') photoPath: unknown) {
    return this.service.savePhoto(req.user, id, photoPath);
  }

  @Delete('drafts/:id/photo')
  @Roles('coordinator', 'ayudante', 'leader')
  removePhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.removePhoto(req.user, id);
  }

  // La foto de la persona: la suya o la de uno de sus líderes, solo si no tiene
  @Get('person-photo/:cedula/ticket')
  @Roles('coordinator', 'leader')
  personPhotoTicket(@Req() req: any, @Param('cedula') cedula: string) {
    return this.service.personPhotoTicket(req.user, cedula);
  }

  // POST /coordinator-digit/person-photo/:cedula   body: { photoPath }
  @Post('person-photo/:cedula')
  @Roles('coordinator', 'leader')
  savePersonPhoto(@Req() req: any, @Param('cedula') cedula: string, @Body('photoPath') photoPath: unknown) {
    return this.service.savePersonPhoto(req.user, cedula, photoPath);
  }
}

// El digitador con el permiso «Verificar»: lo que digitan sus coordinadores, uno a uno.
// El admin también (Cargas › Digitadores › Verificar): lo de cualquier coordinador.
@Controller('coordinator-verify')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorVerifyController {
  constructor(private readonly service: CoordinatorDigitService) {}

  @Get()
  @Roles('digitador', 'admin')
  summary(@Req() req: any) {
    return this.service.verifySummary(req.user);
  }

  // GET /coordinator-verify/count — el número del menú del admin (lo que solo él puede verificar) y el total
  @Get('count')
  @Roles('admin')
  count() {
    return this.service.verifyCount();
  }

  // GET /coordinator-verify/next?coordinator=…&after=…
  @Get('next')
  @Roles('digitador', 'admin')
  next(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.service.nextToVerify(req.user, query ?? {});
  }

  // GET /coordinator-verify/pending?coordinator=… — todo lo que falta, de líder en líder («Uno por uno» y «Tabla»)
  @Get('pending')
  @Roles('digitador', 'admin')
  pending(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.service.pendingList(req.user, query ?? {});
  }

  // GET /coordinator-verify/drafts/:id — uno por verificar (al tocarlo en la tabla)
  @Get('drafts/:id')
  @Roles('digitador', 'admin')
  record(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.pendingRecord(req.user, id);
  }

  // POST /coordinator-verify/drafts/:id   body: { decision, reason?, note?, firstName?, lastName?, … }
  @Post('drafts/:id')
  @Roles('digitador', 'admin')
  decide(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.service.decide(req.user, id, body ?? {});
  }

  // POST /coordinator-verify/return   body: { ids, fields, note? } — devolver para corregir (uno o varios)
  @Post('return')
  @Roles('digitador', 'admin')
  returnDrafts(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.service.returnDrafts(req.user, body ?? {});
  }

  // POST /coordinator-verify/decide   body: { ids, decision, reason?, note? } — «Tabla»: decidir varios a la vez
  @Post('decide')
  @Roles('digitador', 'admin')
  decideMany(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.service.decideMany(req.user, body ?? {});
  }

  // POST /coordinator-verify/drafts/:id/fix   body: { field, value } — «Tabla»: corregir un dato en la celda
  @Post('drafts/:id/fix')
  @Roles('digitador', 'admin')
  fix(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.service.fixDraft(req.user, id, body ?? {});
  }

  // POST /coordinator-verify/drafts/:id/unfix   body: { field } — «Deshacer» lo corregido en la celda
  @Post('drafts/:id/unfix')
  @Roles('digitador', 'admin')
  unfix(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.service.unfixDraft(req.user, id, body ?? {});
  }

  // GET /coordinator-verify/photos?ids=1,2,3 — «Tabla»: las fotos de las filas que se ven
  @Get('photos')
  @Roles('digitador', 'admin')
  photos(@Req() req: any, @Query('ids') ids: unknown) {
    return this.service.photosOf(req.user, ids);
  }

  // GET /coordinator-verify/group?id=…&kind=… — «Ver los N»: los que comparten el dato de una alerta
  @Get('group')
  @Roles('digitador', 'admin')
  group(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.service.group(req.user, query ?? {});
  }

  @Post('drafts/:id/undo')
  @Roles('digitador', 'admin')
  undo(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.undo(req.user, id);
  }
}

// El Admin: quién digita, hasta cuándo, qué ve y quién le verifica; lo que no entró y lo que falta verificar después
@Controller('coordinator-access')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorAccessController {
  constructor(private readonly service: CoordinatorDigitService) {}

  @Get()
  @Roles('admin')
  list() {
    return this.service.accessList();
  }

  // Quién está en línea y lo de hoy (liviano: la pestaña lo pide cada 30 s)
  @Get('presence')
  @Roles('admin')
  presence() {
    return this.service.presence();
  }

  // PATCH /coordinator-access   body: { cedulas, set: { digitEnabled?, digitUntil?, showRejected?, showLeaders?, verifier? }, extendAccount? }
  @Patch()
  @Roles('admin')
  @Sensitive(COORDINATOR_ACCESS)
  update(@Body() body: unknown) {
    return this.service.updateAccess(body);
  }

  // PATCH /coordinator-access/settings   body: { photoRequired?, alerts? }
  @Patch('settings')
  @Roles('admin')
  updateSettings(@Body() body: unknown) {
    return this.service.updateSettings(body);
  }

  // GET /coordinator-access/:cedula/activity — el calendario de actividad de un coordinador
  @Get(':cedula/activity')
  @Roles('admin')
  activity(@Param('cedula') cedula: string) {
    return this.service.activityOf(cedula);
  }

  // GET /coordinator-access/:cedula/activity/typed?day=2026-10-14&offset=0 — lo que digitó ese día
  @Get(':cedula/activity/typed')
  @Roles('admin')
  activityTyped(@Param('cedula') cedula: string, @Query('day') day: unknown, @Query('offset') offset: unknown) {
    return this.service.typedOn(cedula, day, offset);
  }

  // GET /coordinator-access/:cedula/activity/history?q=&state=&by=&from=&to=&offset= — «Historial»: todo lo que digitó
  @Get(':cedula/activity/history')
  @Roles('admin')
  activityHistory(@Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.service.historyOf(cedula, query ?? {});
  }

  // GET /coordinator-access/:cedula/activity/export.xlsx?from=&to= — «Descargar» › Excel
  @Get(':cedula/activity/export.xlsx')
  @Roles('admin')
  @Sensitive(serverExcel('Lo que digitó un coordinador', ['Nombre', 'Cédula'], 'Digitadores'))
  async activityExcel(@Param('cedula') cedula: string, @Query() query: Record<string, unknown>, @Res() res: Response) {
    const { buffer, fileName } = await this.service.historyExcel(cedula, query ?? {});
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }

  // GET /coordinator-access/not-in?coordinator=… — para el Excel de «No entraron»
  @Get('not-in')
  @Roles('admin')
  notIn(@Query('coordinator') coordinator: unknown) {
    return this.service.notInRows(coordinator);
  }

  @Get('follow-ups')
  @Roles('admin')
  followUps() {
    return this.service.followUps();
  }

  // POST /coordinator-access/follow-ups/:id   body: { action: 'confirm' | 'remove' }
  @Post('follow-ups/:id')
  @Roles('admin')
  resolveFollowUp(@Param('id', ParseIntPipe) id: number, @Body('action') action: unknown) {
    return this.service.resolveFollowUp(id, action);
  }
}

// Los ayudantes de los coordinadores (ver CoordinatorHelpersService): solo el Admin,
// en Cargas › Digitadores › Coordinadores
@Controller('coordinator-helpers')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorHelpersController {
  constructor(private readonly helpers: CoordinatorHelpersService) {}

  // GET /coordinator-helpers/of/:cedula — los de un coordinador, con usuario, contraseña y lo que llevan
  @Get('of/:cedula')
  @Roles('admin')
  list(@Param('cedula') cedula: string) {
    return this.helpers.listFor(cedula);
  }

  // POST /coordinator-helpers   body: { coordinator, name? } — uno nuevo
  @Post()
  @Roles('admin')
  create(@Body() body: { coordinator?: unknown; name?: unknown }) {
    return this.helpers.create(body ?? {});
  }

  // POST /coordinator-helpers/:id/password — contraseña nueva (la de antes deja de servir)
  @Post(':id/password')
  @Roles('admin')
  newPassword(@Param('id', ParseIntPipe) id: number) {
    return this.helpers.newPassword(id);
  }

  // POST /coordinator-helpers/:id/suspend   body: { suspended } — suspender o reactivar
  @Post(':id/suspend')
  @Roles('admin')
  suspend(@Param('id', ParseIntPipe) id: number, @Body('suspended') suspended: unknown) {
    return this.helpers.setSuspended(id, suspended !== false);
  }

  // DELETE /coordinator-helpers/:id — quitarlo (lo que digitó se queda)
  @Delete(':id')
  @Roles('admin')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.helpers.remove(id);
  }
}

// Digitadores › «Líderes que digitan» (punto 91): a qué líderes les deja el Admin digitar su propia
// gente y los coordinadores de confianza. Las cédulas de las personas van en la petición; en el
// Historial solo los nombres.
@Controller('leader-digit')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LeaderDigitController {
  constructor(private readonly service: LeaderDigitService) {}

  // GET /leader-digit?coordinator=&q=&state=all|open|closed|off|noAccount&offset=
  @Get()
  @Roles('admin')
  list(@Query() query: Record<string, unknown>) {
    return this.service.list(query);
  }

  // GET /leader-digit/cedulas — «Marcar los N de este filtro»
  @Get('cedulas')
  @Roles('admin')
  cedulas(@Query() query: Record<string, unknown>) {
    return this.service.cedulas(query);
  }

  // PATCH /leader-digit   body: { cedulas, action: 'on' | 'off' | 'until', until?: 'coordinator' | null | fecha, extendAccount?, part? }
  @Patch()
  @Roles('admin')
  @Sensitive(LEADER_DIGIT)
  update(@Body() body: unknown) {
    return this.service.update(body);
  }

  // GET /leader-digit/trusted — los coordinadores de confianza
  @Get('trusted')
  @Roles('admin')
  trusted() {
    return this.service.trusted();
  }

  // GET /leader-digit/coordinators?q= — todos, para escoger los de confianza
  @Get('coordinators')
  @Roles('admin')
  coordinators(@Query() query: Record<string, unknown>) {
    return this.service.coordinators(query);
  }

  // PATCH /leader-digit/trusted   body: { cedulas, trusted, until?: 'coordinator' | null | fecha }
  @Patch('trusted')
  @Roles('admin')
  @Sensitive(LEADER_TRUST)
  updateTrust(@Body() body: unknown) {
    return this.service.updateTrust(body);
  }

  // POST /leader-digit/of-coordinators   body: { cedulas } — al suspender o eliminar la cuenta de
  // coordinadores (Credenciales, punto 92): cuántos de sus líderes pueden digitar hoy. Solo lee.
  @Post('of-coordinators')
  @Roles('admin')
  ofCoordinators(@Body() body: unknown) {
    return this.service.ofCoordinators(body);
  }

  // POST /leader-digit/off-for-coordinators   body: { cedulas } — «Apagarles digitar también»
  @Post('off-for-coordinators')
  @Roles('admin')
  @Sensitive(LEADER_DIGIT_OFF_COORDINATORS)
  offForCoordinators(@Body() body: unknown) {
    return this.service.offForCoordinators(body);
  }
}
