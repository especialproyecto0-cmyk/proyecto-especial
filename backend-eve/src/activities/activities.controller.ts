import { Body, Controller, Delete, Get, Logger, Optional, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { DELETE_ACTIVITY, DELETE_ACTIVITY_DELIVERY, PEDAGOGO_FIELD_VIEW, PEDAGOGO_FIELD_VIEWS } from '../sensitive-log/sensitive-specs.js';
import { SensitiveLogService, userOf } from '../sensitive-log/sensitive-log.service.js';
import { exportEntry } from '../sensitive-log/sensitive-rules.js';
import { sendXlsx } from '../shared/xlsx-stream.js';
import { ActivitiesService, fieldUserOf, officeUserOf } from './activities.service.js';
import { parseCoordinatorsQuery, parseDeliverersQuery, parseHandoutQuery, parseLeadersQuery } from './activities.rules.js';

// «Actividades» con los líderes (docs/contexto.md, punto 64; ADR 0016).
// - El Admin las crea, las abre y las cierra, borra una entrega equivocada (con el motivo) y decide
//   qué ve cada pedagogo de líderes en su celular. El Supervisor y el Visor solo miran; el
//   Supervisor también baja el Excel.
// - /activities/mine: el coordinador y el pedagogo de líderes entregan desde el celular, solo a
//   sus líderes. El coordinador la usa aunque tenga «Mis Líderes» apagado (ver
//   coordinator-digit.rules.ts); el ayudante no (no es su rol).
// - Para coordinadores (punto 87): el Admin reparte a cada coordinador la pedagoga que se la registra
//   y también la registra desde la oficina; el coordinador (si se lo dejan) y la pedagoga la registran
//   desde el celular con las mismas rutas de /activities/mine.
// - No es de las campañas Edil: no está en su lista de rutas (tenancy/campaign-features.ts).
@Controller('activities')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ActivitiesController {
  private readonly logger = new Logger('Actividades');

  constructor(
    private readonly activities: ActivitiesService,
    // El historial de lo delicado: el Excel lleva los nombres y las cédulas de los líderes
    @Optional() private readonly sensitive?: SensitiveLogService,
  ) {}

  // ---- En el celular ----

  // GET /activities/mine — las abiertas que le tocan (y, al pedagogo, qué ve en el celular)
  @Get('mine')
  @Roles('coordinator', 'pedagogo')
  mine(@Req() req: any) {
    return this.activities.mineList(fieldUserOf(req.user));
  }

  // GET /activities/mine/:id/leaders?offset= — sus líderes de esa actividad, de a 2.000
  @Get('mine/:id/leaders')
  @Roles('coordinator', 'pedagogo')
  mineLeaders(@Param('id') id: string, @Query('offset') offset: string, @Req() req: any) {
    return this.activities.mineLeaders(fieldUserOf(req.user), Number(id), offset);
  }

  // GET /activities/mine/:id/leaders/:cedula — un líder suyo, con la foto si ya la tiene
  @Get('mine/:id/leaders/:cedula')
  @Roles('coordinator', 'pedagogo')
  mineLeader(@Param('id') id: string, @Param('cedula') cedula: string, @Req() req: any) {
    return this.activities.mineLeader(fieldUserOf(req.user), Number(id), cedula);
  }

  // GET /activities/mine/:id/photo-ticket?leader=&mark= — permiso para subir la foto a Amazon
  @Get('mine/:id/photo-ticket')
  @Roles('coordinator', 'pedagogo')
  photoTicket(@Param('id') id: string, @Query('leader') leader: string, @Query('mark') mark: string, @Req() req: any) {
    return this.activities.photoTicket(fieldUserOf(req.user), Number(id), leader, mark);
  }

  // POST /activities/mine/:id/deliveries   body: { clientId, leaderCedula, photoPath, note?, at? }
  @Post('mine/:id/deliveries')
  @Roles('coordinator', 'pedagogo')
  deliver(@Param('id') id: string, @Body() body: unknown, @Req() req: any) {
    return this.activities.deliver(fieldUserOf(req.user), Number(id), body);
  }

  // PATCH /activities/mine/deliveries/:id   body: { photoPath?, note? } — «Cambiar la foto o la nota»
  @Patch('mine/deliveries/:id')
  @Roles('coordinator', 'pedagogo')
  correct(@Param('id') id: string, @Body() body: unknown, @Req() req: any) {
    return this.activities.correct(fieldUserOf(req.user), Number(id), body);
  }

  // ---- El Admin (y el Supervisor y el Visor para mirar) ----

  @Get()
  @Roles('admin', 'supervisor', 'viewer')
  list() {
    return this.activities.list();
  }

  // POST /activities   body: { name, description?, deadline?, who, scope: 'all'|'some', coordinators? } — se crea abierta
  @Post()
  @Roles('admin')
  create(@Body() body: unknown, @Req() req: any) {
    return this.activities.create(body, req.user?.impersonatedBy ? 'Soporte de EVE' : (req.user?.username ?? null));
  }

  // Pedagogía › Asignaciones: qué ve cada pedagogo de líderes en su celular
  @Get('pedagogos')
  @Roles('admin')
  pedagogos() {
    return this.activities.pedagogos();
  }

  // PATCH /activities/pedagogos/views   body: { userIds: number[], view } — varios de una vez
  @Patch('pedagogos/views')
  @Roles('admin')
  @Sensitive(PEDAGOGO_FIELD_VIEWS)
  setPedagogoViews(@Body() body: unknown) {
    return this.activities.setPedagogoViews(body);
  }

  // PATCH /activities/pedagogos/:userId/view   body: { view: 'both'|'visits'|'activities' }
  @Patch('pedagogos/:userId/view')
  @Roles('admin')
  @Sensitive(PEDAGOGO_FIELD_VIEW)
  setPedagogoView(@Param('userId') userId: string, @Body() body: { view?: unknown } = {}) {
    return this.activities.setPedagogoView(Number(userId), body?.view);
  }

  // La ficha del líder: sus actividades
  @Get('leader/:cedula')
  @Roles('admin', 'supervisor', 'viewer')
  forLeader(@Param('cedula') cedula: string) {
    return this.activities.forLeader(cedula);
  }

  // DELETE /activities/deliveries/:id   body: { reason } — una entrega equivocada
  @Delete('deliveries/:id')
  @Roles('admin')
  @Sensitive(DELETE_ACTIVITY_DELIVERY)
  removeDelivery(@Param('id') id: string, @Body() body: { reason?: unknown } = {}) {
    return this.activities.removeDelivery(Number(id), body?.reason);
  }

  @Get(':id')
  @Roles('admin', 'supervisor', 'viewer')
  get(@Param('id') id: string) {
    return this.activities.get(Number(id));
  }

  @Patch(':id')
  @Roles('admin')
  update(@Param('id') id: string, @Body() body: unknown) {
    return this.activities.update(Number(id), body);
  }

  @Post(':id/close')
  @Roles('admin')
  close(@Param('id') id: string) {
    return this.activities.setOpen(Number(id), false);
  }

  @Post(':id/open')
  @Roles('admin')
  open(@Param('id') id: string) {
    return this.activities.setOpen(Number(id), true);
  }

  @Delete(':id')
  @Roles('admin')
  @Sensitive(DELETE_ACTIVITY)
  remove(@Param('id') id: string) {
    return this.activities.remove(Number(id));
  }

  // GET /activities/:id/coordinators?search=&order=missing|name|progress&limit=&offset=
  @Get(':id/coordinators')
  @Roles('admin', 'supervisor', 'viewer')
  coordinators(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.activities.coordinators(Number(id), parseCoordinatorsQuery(query ?? {}));
  }

  // GET /activities/:id/deliverers?search=&limit=&offset=
  @Get(':id/deliverers')
  @Roles('admin', 'supervisor', 'viewer')
  deliverers(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.activities.deliverers(Number(id), parseDeliverersQuery(query ?? {}));
  }

  // GET /activities/:id/leaders?state=delivered|missing|former&coordinator=&byRole=&by=&from=&to=&search=&limit=&offset=
  @Get(':id/leaders')
  @Roles('admin', 'supervisor', 'viewer')
  leaders(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.activities.leaders(Number(id), parseLeadersQuery(query ?? {}));
  }

  // ---- Actividades para coordinadores (punto 87) ----

  // GET /activities/:id/handout?state=all|unassigned|missing|delivered&group=&pedagogo=&search=&limit=&offset=
  @Get(':id/handout')
  @Roles('admin', 'supervisor', 'viewer')
  handout(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.activities.handout(Number(id), parseHandoutQuery(query ?? {}));
  }

  // PATCH /activities/:id/handout   body: { coordinators: string[], pedagogo: string | null }
  @Patch(':id/handout')
  @Roles('admin')
  setHandout(@Param('id') id: string, @Body() body: unknown) {
    return this.activities.setHandout(Number(id), body);
  }

  // POST /activities/:id/handout/from-pedagogy — «Traer lo de Pedagogía › Asignaciones» (solo a los que no tienen)
  @Post(':id/handout/from-pedagogy')
  @Roles('admin')
  handoutFromPedagogy(@Param('id') id: string) {
    return this.activities.handoutFromPedagogy(Number(id));
  }

  // GET /activities/:id/office-ticket?coordinator=&mark= — «Registrar» desde la oficina: subir la foto
  @Get(':id/office-ticket')
  @Roles('admin')
  officeTicket(@Param('id') id: string, @Query('coordinator') coordinator: string, @Query('mark') mark: string) {
    return this.activities.officeTicket(Number(id), coordinator, mark);
  }

  // POST /activities/:id/office-deliveries   body: { clientId, leaderCedula (el coordinador), photoPath, note? }
  @Post(':id/office-deliveries')
  @Roles('admin')
  officeDeliver(@Param('id') id: string, @Body() body: unknown, @Req() req: any) {
    return this.activities.officeDeliver(officeUserOf(req.user), Number(id), body);
  }

  // GET /activities/:id/export.xlsx?… — todos los líderes (o un estado) con los mismos filtros
  @Get(':id/export.xlsx')
  @Roles('admin', 'supervisor')
  async export(@Param('id') id: string, @Query() query: Record<string, unknown>, @Req() req: any, @Res() res: Response) {
    const q = { ...parseLeadersQuery(query ?? {}), all: query?.state === 'all' || !query?.state };
    const { total, sheet, name } = await this.activities.exportSheet(Number(id), q);
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
    const slug =
      name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 40) || 'actividad';
    const fileName = `actividad_${slug}_${day}.xlsx`;
    const entry = exportEntry({
      fileName,
      format: 'excel',
      action: 'descargar',
      rows: total,
      columns: sheet.columns.map((c) => c.title),
      screen: 'Actividades',
    });
    if (!('error' in entry)) await this.sensitive?.recordExport(entry, { user: userOf(req.user) });
    await sendXlsx(res, fileName, [sheet], this.logger);
  }
}
