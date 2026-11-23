import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { TransportPlanService } from './transport-plan.service.js';
import { TransportPointsService } from './transport-points.service.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { serverExcel } from '../sensitive-log/sensitive-specs.js';

// La planeación de Transporte (ver docs/adr/0002 y 0017). El admin la arma; el
// Visor la mira (sin usuarios ni contraseñas de los puntos); el coordinador ve
// sus carros y, si el admin lo habilitó, recomienda carros para la empresa.
@Controller('transport')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TransportPlanController {
  constructor(private readonly plan: TransportPlanService) {}

  @Get('plan/settings')
  @Roles('admin', 'viewer')
  settings() {
    return this.plan.settings();
  }

  @Patch('plan/settings')
  @Roles('admin')
  saveSettings(@Body() body: { electionDay?: unknown; trustedClosesAt?: unknown; recommendMode?: unknown }) {
    return this.plan.saveSettings(body ?? {});
  }

  @Get('plan/overview')
  @Roles('admin', 'viewer')
  overview() {
    return this.plan.overview();
  }

  @Get('plan/available-points')
  @Roles('admin')
  available(@Query() query: Record<string, unknown>) {
    return this.plan.available(query ?? {});
  }

  @Post('plan/points/:pointId')
  @Roles('admin')
  usePoint(@Param('pointId', ParseIntPipe) pointId: number) {
    return this.plan.usePoint(pointId);
  }

  @Delete('plan/points/:pointId')
  @Roles('admin')
  unusePoint(@Param('pointId', ParseIntPipe) pointId: number) {
    return this.plan.unusePoint(pointId);
  }

  @Patch('plan/points/:pointId')
  @Roles('admin')
  savePlan(@Param('pointId', ParseIntPipe) pointId: number, @Body() body: Record<string, unknown>) {
    return this.plan.savePlan(pointId, body ?? {});
  }

  // El usuario y la contraseña del punto: solo el admin
  @Get('plan/points/:pointId/user')
  @Roles('admin')
  pointUser(@Param('pointId', ParseIntPipe) pointId: number) {
    return this.plan.pointUser(pointId);
  }

  @Post('plan/points/:pointId/user')
  @Roles('admin')
  createPointUser(@Param('pointId', ParseIntPipe) pointId: number) {
    return this.plan.createPointUser(pointId);
  }

  @Post('plan/points/:pointId/user/new-password')
  @Roles('admin')
  newPointPassword(@Param('pointId', ParseIntPipe) pointId: number) {
    return this.plan.newPointPassword(pointId);
  }

  @Get('plan/coordinators')
  @Roles('admin', 'viewer')
  coordinators(@Query() query: Record<string, unknown>) {
    return this.plan.coordinatorsPage(query ?? {});
  }

  @Put('plan/coordinators/:cedula')
  @Roles('admin')
  setCoordinatorCars(@Param('cedula') cedula: string, @Body() body: { splits?: unknown }) {
    return this.plan.setCoordinatorCars(cedula, body ?? {});
  }

  // Quién puede recomendar carros: los coordinadores para escoger, las cédulas de una búsqueda y escoger o quitar varios
  @Get('plan/recommenders')
  @Roles('admin', 'viewer')
  recommenders(@Query() query: Record<string, unknown>) {
    return this.plan.recommendersPage(query ?? {});
  }

  @Get('plan/recommenders/cedulas')
  @Roles('admin')
  recommenderCedulas(@Query() query: Record<string, unknown>) {
    return this.plan.recommenderCedulas(query ?? {});
  }

  @Put('plan/recommenders')
  @Roles('admin')
  setRecommenders(@Body() body: { add?: unknown; remove?: unknown }) {
    return this.plan.setRecommenders(body ?? {});
  }

  @Get('plan/trusted')
  @Roles('admin', 'viewer')
  trusted(@Query() query: Record<string, unknown>) {
    return this.plan.trustedPage(query ?? {});
  }

  // El admin también recomienda: queda como «La campaña»
  @Post('plan/trusted')
  @Roles('admin')
  addTrusted(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.plan.addTrustedAsAdmin(req.user.username, body ?? {});
  }

  @Patch('plan/trusted/:id')
  @Roles('admin')
  updateTrusted(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.plan.updateTrustedAsAdmin(id, body ?? {});
  }

  @Delete('plan/trusted/:id')
  @Roles('admin')
  removeTrusted(@Param('id', ParseIntPipe) id: number) {
    return this.plan.removeTrustedAsAdmin(id);
  }

  // La lista para la empresa: el total de cada punto, por coordinador y los carros recomendados
  @Get('plan/export.xlsx')
  @Roles('admin')
  @Sensitive(serverExcel('Plan de transporte', ['Punto', 'Dirección', 'Celular del encargado', 'Cédula del conductor', 'Celular del conductor'], 'Transporte'))
  async export(@Res() res: Response) {
    const { buffer, fileName } = await this.plan.exportExcel();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }

  // ---- El coordinador ----

  @Get('mine')
  @Roles('coordinator')
  mine(@Req() req: any) {
    return this.plan.mine(req.user.personCedula);
  }

  @Post('mine/trusted')
  @Roles('coordinator')
  addMine(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.plan.addTrusted(req.user.personCedula, req.user.username, body ?? {});
  }

  @Patch('mine/trusted/:id')
  @Roles('coordinator')
  updateMine(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.plan.updateTrusted(req.user.personCedula, id, body ?? {});
  }

  @Delete('mine/trusted/:id')
  @Roles('coordinator')
  removeMine(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.plan.removeTrusted(req.user.personCedula, id);
  }
}

// Los puntos de transporte de toda la plataforma: solo el Super Admin (ver docs/adr/0005)
@Controller('platform/transport-points')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformTransportPointsController {
  constructor(private readonly points: TransportPointsService) {}

  @Get()
  @Roles('superadmin')
  list(@Query() query: Record<string, unknown>) {
    return this.points.list(query ?? {});
  }

  // GET /platform/transport-points/map?q=&city=&active= — «Ver en el mapa»: todos los de la búsqueda
  @Get('map')
  @Roles('superadmin')
  map(@Query() query: Record<string, unknown>) {
    return this.points.forMap(query ?? {});
  }

  @Post()
  @Roles('superadmin')
  create(@Body() body: unknown) {
    return this.points.create(body);
  }

  @Patch(':id')
  @Roles('superadmin')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.points.update(id, body);
  }

  @Post(':id/active')
  @Roles('superadmin')
  setActive(@Param('id', ParseIntPipe) id: number, @Body('active') active: unknown) {
    return this.points.setActive(id, active === true);
  }
}
