import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { NeighborhoodsService } from './neighborhoods.service.js';

type SuperAdminRequest = { user: { username: string } };

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class NeighborhoodsController {
  constructor(private readonly neighborhoods: NeighborhoodsService) {}

  // GET /neighborhoods — para escoger el barrio donde se escribe: Cargas ›
  // Manual (admin), el digitador, el coordinador que digita y la visita del
  // pedagogo (dirección corregida), y el líder que digita su propia gente
  @Get('neighborhoods')
  @Roles('admin', 'digitador', 'pedagogo', 'coordinator', 'ayudante', 'leader')
  names() {
    return this.neighborhoods.names();
  }

  // ---- Super Admin › Barrios ----

  @Get('platform/neighborhoods')
  @Roles('superadmin')
  list() {
    return this.neighborhoods.list();
  }

  // Para el número de la pestaña (cuántos hay por revisar)
  @Get('platform/neighborhoods/summary')
  @Roles('superadmin')
  summary() {
    return this.neighborhoods.summary();
  }

  // POST /platform/neighborhoods   body: { name }
  @Post('platform/neighborhoods')
  @Roles('superadmin')
  add(@Body('name') name: unknown, @Req() req: SuperAdminRequest) {
    return this.neighborhoods.add(name, req.user.username);
  }

  @Post('platform/neighborhoods/:id/approve')
  @Roles('superadmin')
  approve(@Param('id', ParseIntPipe) id: number) {
    return this.neighborhoods.approve(id);
  }

  // PATCH /platform/neighborhoods/:id   body: { name } — también cambia a las personas que lo tienen
  @Patch('platform/neighborhoods/:id')
  @Roles('superadmin')
  rename(
    @Param('id', ParseIntPipe) id: number,
    @Body('name') name: unknown,
    @Req() req: SuperAdminRequest,
  ) {
    return this.neighborhoods.rename(id, name, req.user.username);
  }

  // POST /platform/neighborhoods/:id/merge   body: { into } — lo une con otro de la lista
  @Post('platform/neighborhoods/:id/merge')
  @Roles('superadmin')
  merge(
    @Param('id', ParseIntPipe) id: number,
    @Body('into') into: unknown,
    @Req() req: SuperAdminRequest,
  ) {
    return this.neighborhoods.merge(id, Number(into), req.user.username);
  }

  // ---- En bloque (body: { ids } o { pairs: [{ id, into }] }) ----

  @Post('platform/neighborhoods/bulk-approve')
  @Roles('superadmin')
  bulkApprove(@Body('ids') ids: unknown) {
    return this.neighborhoods.bulkApprove(ids);
  }

  @Post('platform/neighborhoods/bulk-remove')
  @Roles('superadmin')
  bulkRemove(@Body('ids') ids: unknown, @Req() req: SuperAdminRequest) {
    return this.neighborhoods.bulkRemove(ids, req.user.username);
  }

  @Post('platform/neighborhoods/bulk-merge')
  @Roles('superadmin')
  bulkMerge(@Body('pairs') pairs: unknown, @Req() req: SuperAdminRequest) {
    return this.neighborhoods.bulkMerge(pairs, req.user.username);
  }

  // DELETE /platform/neighborhoods/:id — sale de la lista y quienes lo tienen quedan sin barrio
  // POST /platform/neighborhoods/replace/preview   body: { names } — cómo
  // quedaría la lista con el Excel de «Cargar una lista» (no cambia nada)
  @Post('platform/neighborhoods/replace/preview')
  @Roles('superadmin')
  replacePlan(@Body('names') names: unknown) {
    return this.neighborhoods.replacePlan(names);
  }

  // POST /platform/neighborhoods/replace   body: { names, keepUsed }
  @Post('platform/neighborhoods/replace')
  @Roles('superadmin')
  replace(
    @Body('names') names: unknown,
    @Body('keepUsed') keepUsed: unknown,
    @Req() req: SuperAdminRequest,
  ) {
    return this.neighborhoods.replace(names, keepUsed === true, req.user.username);
  }

  @Delete('platform/neighborhoods/:id')
  @Roles('superadmin')
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: SuperAdminRequest) {
    return this.neighborhoods.remove(id, req.user.username);
  }
}
