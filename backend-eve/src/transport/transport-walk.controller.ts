import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { TransportWalkService } from './transport-walk.service.js';

// Transporte › Distancia al puesto, a pie (ver transport-walk.service.ts). El
// Admin calcula, pone casas y puestos en el mapa; el Visor solo mira.
// coordinators: cédulas separadas por coma (sin nada: toda la campaña).
@Controller('transport/walk')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TransportWalkController {
  constructor(private readonly walk: TransportWalkService) {}

  // GET /transport/walk/summary?coordinators=…&threshold=1000
  @Get('summary')
  @Roles('admin', 'viewer')
  summary(@Query('coordinators') coordinators: string, @Query('threshold') threshold: string) {
    return this.walk.summary(coordinators, threshold);
  }

  // GET /transport/walk/report?coordinators=…&threshold=…&state=…&reason=…&leader=…&q=…&page=…
  @Get('report')
  @Roles('admin', 'viewer')
  report(@Query() query: Record<string, unknown>) {
    return this.walk.report(query ?? {});
  }

  @Get('coordinators')
  @Roles('admin', 'viewer')
  coordinators() {
    return this.walk.coordinators();
  }

  @Get('leaders')
  @Roles('admin', 'viewer')
  leaders(@Query('coordinators') coordinators: string) {
    return this.walk.leaders(coordinators);
  }

  @Get('status')
  @Roles('admin', 'viewer')
  status() {
    return this.walk.status();
  }

  // POST /transport/walk/calculate   body: { coordinators?: string[] }
  @Post('calculate')
  @Roles('admin')
  async calculate(@Req() req: any, @Body() body: { coordinators?: unknown }) {
    return this.walk.start(body?.coordinators, await this.walk.whoOf(req.user));
  }

  @Post('pause')
  @Roles('admin')
  pause() {
    return this.walk.pause();
  }

  // PATCH /transport/walk/home/:cedula   body: { lat, lng } — «Poner en el mapa»
  @Patch('home/:cedula')
  @Roles('admin')
  setHome(@Param('cedula') cedula: string, @Body() body: { lat?: unknown; lng?: unknown }) {
    return this.walk.setHome(cedula, body ?? {});
  }

  @Get('places')
  @Roles('admin', 'viewer')
  places(@Query('coordinators') coordinators: string) {
    return this.walk.places(coordinators);
  }

  // POST /transport/walk/places/locate — buscar con Google los puestos que no están exactos
  @Post('places/locate')
  @Roles('admin')
  async locatePlaces(@Req() req: any) {
    return this.walk.locatePlaces(await this.walk.whoOf(req.user));
  }

  // POST /transport/walk/places/:key/locate — «Preguntarle a Google» por un puesto, sin guardar (punto 80)
  @Post('places/:key/locate')
  @Roles('admin')
  async askPlace(@Req() req: any, @Param('key') key: string) {
    return this.walk.askPlace(key, await this.walk.whoOf(req.user));
  }

  // PATCH /transport/walk/places/:key   body: { lat, lng } — mover el puesto en el mapa
  @Patch('places/:key')
  @Roles('admin')
  async setPlace(@Req() req: any, @Param('key') key: string, @Body() body: { lat?: unknown; lng?: unknown }) {
    return this.walk.setPlace(key, body ?? {}, await this.walk.whoOf(req.user));
  }
}
