import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Query, Req, Sse, UseGuards } from '@nestjs/common';
import { Observable } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { TransportDayService, PointUser } from './transport-day.service.js';
import { TransportEventsService } from './transport-events.service.js';
import { TransportPushService } from './transport-push.service.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';

const pointUser = (req: any): PointUser => ({ userId: req.user.userId, username: req.user.username, transportPointId: req.user.transportPointId });

// El día de elecciones: lo del punto (solo el Encargado de punto, desde
// cualquiera de los celulares donde esté abierto) y el panel en vivo del admin
// (el Visor lo mira). Ver transport-day.service.ts.
@Controller('transport')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TransportDayController {
  constructor(
    private readonly day: TransportDayService,
    private readonly events: TransportEventsService,
    private readonly push: TransportPushService,
  ) {}

  // ---- El punto ----

  @Get('point/state')
  @Roles('encargado_punto')
  state(@Req() req: any) {
    return this.day.state(pointUser(req));
  }

  @Get('point/offline-data')
  @Roles('encargado_punto')
  offlineData(@Req() req: any) {
    return this.day.offlineData(pointUser(req));
  }

  @Get('point/other-leaders')
  @Roles('encargado_punto')
  otherLeaders(@Req() req: any, @Query('q') q: string) {
    return this.day.searchOtherLeaders(pointUser(req), q);
  }

  @Get('point/plate')
  @Roles('encargado_punto')
  plate(@Req() req: any, @Query('plate') plate: string) {
    return this.day.checkPlate(pointUser(req), plate);
  }

  @Post('point/deliveries')
  @Roles('encargado_punto')
  record(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.day.record(pointUser(req), body ?? {});
  }

  @Delete('point/deliveries/:clientId')
  @Roles('encargado_punto')
  undo(@Req() req: any, @Param('clientId') clientId: string) {
    return this.day.undo(pointUser(req), clientId);
  }

  @Get('point/deliveries/:clientId/photo-ticket')
  @Roles('encargado_punto')
  photoTicket(@Req() req: any, @Param('clientId') clientId: string) {
    return this.day.photoTicket(pointUser(req), clientId);
  }

  @Post('point/deliveries/:clientId/photo')
  @Roles('encargado_punto')
  savePhoto(@Req() req: any, @Param('clientId') clientId: string, @Body('photoPath') photoPath: unknown) {
    return this.day.savePhoto(pointUser(req), clientId, photoPath);
  }

  @Post('point/requests')
  @Roles('encargado_punto')
  requestCars(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.day.requestCars(pointUser(req), body ?? {});
  }

  @Post('point/requests/:id/resolve')
  @Roles('encargado_punto')
  resolve(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('by') by: unknown) {
    return this.day.resolve(pointUser(req), id, by);
  }

  // Lo que pasa en su punto, al instante
  @Sse('point/stream')
  @Roles('encargado_punto')
  pointStream(@Req() req: any): Observable<unknown> {
    return this.events.stream(req.user.campaignId, Number(req.user.transportPointId) || -1, req.user.username);
  }

  // ---- El admin: el día en vivo ----

  @Get('plan/live')
  @Roles('admin', 'viewer')
  live() {
    return this.day.live();
  }

  @Get('plan/live/points/:pointId')
  @Roles('admin', 'viewer')
  livePoint(@Param('pointId', ParseIntPipe) pointId: number) {
    return this.day.livePoint(pointId);
  }

  @Get('plan/live/points/:pointId/deliveries')
  @Roles('admin', 'viewer')
  deliveries(@Param('pointId', ParseIntPipe) pointId: number, @Query('offset') offset: string) {
    return this.day.deliveriesPage(pointId, offset);
  }

  // Deshacer una entrega pasados los 30 minutos del punto (punto 82): solo el admin, con el motivo, y queda en el Historial
  @Post('plan/live/deliveries/:id/undo')
  @Roles('admin')
  @Sensitive({
    after: ({ res }) => ({
      kind: 'borrado',
      title: `Deshizo la entrega de la placa ${res.plateLabel}${res.leaderName ? ` a ${res.leaderName}` : ''}`,
      tags: ['Transporte', 'El carro vuelve a «Esperando líder»'],
      facts: [
        ['Punto', res.pointName],
        ['Motivo', res.reason],
      ],
    }),
  })
  adminUndo(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('reason') reason: unknown) {
    return this.day.adminUndo(id, reason, req.user.username);
  }

  @Post('plan/live/requests/:id/reply')
  @Roles('admin')
  reply(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('text') text: unknown) {
    return this.day.reply(id, text, req.user.username);
  }

  @Sse('plan/live/stream')
  @Roles('admin', 'viewer')
  liveStream(@Req() req: any): Observable<unknown> {
    return this.events.stream(req.user.campaignId, null, req.user.username);
  }

  // ---- Avisos al celular (Web Push): el admin y el punto ----

  @Get('push/key')
  @Roles('admin', 'encargado_punto')
  pushKey() {
    return this.push.publicKey();
  }

  @Post('push/subscribe')
  @Roles('admin', 'encargado_punto')
  subscribe(@Req() req: any, @Body() body: unknown) {
    return this.push.subscribe(req.user, body);
  }

  @Post('push/unsubscribe')
  @Roles('admin', 'encargado_punto')
  unsubscribe(@Req() req: any, @Body('endpoint') endpoint: unknown) {
    return this.push.unsubscribe(req.user.userId, endpoint);
  }
}
