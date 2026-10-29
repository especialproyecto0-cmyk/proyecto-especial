import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CitiesService } from './cities.service.js';

type SuperAdminRequest = { user: { username: string } };

// Super Admin › Barrios y ciudades › Ciudades (ver cities.service.ts). Para
// escoger la ciudad en las pantallas: GET /system/cities.
@Controller('platform/cities')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CitiesController {
  constructor(private readonly cities: CitiesService) {}

  // Por revisar (en todas las campañas) y las agregadas
  @Get()
  @Roles('superadmin')
  review() {
    return this.cities.review();
  }

  // Para el número de la pestaña
  @Get('summary')
  @Roles('superadmin')
  summary() {
    return this.cities.summary();
  }

  // POST /platform/cities/fix   body: { from: "BARANQUILLA", to: "BARRANQUILLA" | null }
  @Post('fix')
  @Roles('superadmin')
  fix(@Body() body: { from?: unknown; to?: unknown }, @Req() req: SuperAdminRequest) {
    return this.cities.fix(body?.from, body?.to ?? null, req.user.username);
  }

  // Las que son la misma ciudad escrita distinto, todas de una vez
  @Post('fix-known')
  @Roles('superadmin')
  fixKnown(@Req() req: SuperAdminRequest) {
    return this.cities.fixKnown(req.user.username);
  }

  // POST /platform/cities   body: { name } — agregarla a la lista
  @Post()
  @Roles('superadmin')
  add(@Body('name') name: unknown, @Req() req: SuperAdminRequest) {
    return this.cities.add(name, req.user.username);
  }

  @Delete(':id')
  @Roles('superadmin')
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: SuperAdminRequest) {
    return this.cities.remove(id, req.user.username);
  }
}
