import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { PersonPhotoService } from './person-photo.service.js';

// La foto de la persona (ver PersonPhotoService): la ficha (Admin y Supervisor
// la ponen, la cambian o la quitan; el Visor la ve) y, solo el Admin, la carga
// en bloque y «Puestas por coordinadores» (Cargas › Fotos de personas).
@Controller('person-photos')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PersonPhotoController {
  constructor(private readonly service: PersonPhotoService) {}

  // GET /person-photos/recent?range=today|week|all&coordinator=&limit=&offset=
  @Get('recent')
  @Roles('admin')
  recent(@Query() query: Record<string, unknown>) {
    return this.service.recent(query ?? {});
  }

  // POST /person-photos/bulk/check   body: { cedulas }
  @Post('bulk/check')
  @Roles('admin')
  bulkCheck(@Body('cedulas') cedulas: unknown) {
    return this.service.bulkCheck(cedulas);
  }

  // POST /person-photos/bulk/tickets   body: { cedulas } (hasta 50)
  @Post('bulk/tickets')
  @Roles('admin')
  bulkTickets(@Body('cedulas') cedulas: unknown) {
    return this.service.bulkTickets(cedulas);
  }

  // POST /person-photos/bulk/save   body: { items: [{ cedula, photoPath }], replace }
  @Post('bulk/save')
  @Roles('admin')
  async bulkSave(@Req() req: any, @Body() body: unknown) {
    return this.service.bulkSave(body, await this.service.byOf(req.user));
  }

  // GET /person-photos/leaders-of/:cedula — los líderes de un coordinador con su foto (su ficha)
  @Get('leaders-of/:cedula')
  @Roles('admin', 'supervisor', 'viewer')
  leadersOf(@Param('cedula') cedula: string) {
    return this.service.leadersOf(cedula);
  }

  // POST /person-photos/batch/images   body: { cedulas } (hasta 30) — miniaturas para un PDF
  @Post('batch/images')
  @Roles('admin', 'supervisor', 'viewer')
  images(@Body('cedulas') cedulas: unknown) {
    return this.service.images(cedulas);
  }

  @Get(':cedula')
  @Roles('admin', 'supervisor', 'viewer')
  photo(@Param('cedula') cedula: string) {
    return this.service.photoOf(cedula);
  }

  // La foto para «Imprimir ficha» (el PDF se arma en el navegador)
  @Get(':cedula/image')
  @Roles('admin', 'supervisor', 'viewer')
  image(@Param('cedula') cedula: string) {
    return this.service.image(cedula);
  }

  @Get(':cedula/ticket')
  @Roles('admin', 'supervisor')
  ticket(@Param('cedula') cedula: string) {
    return this.service.ticket(cedula);
  }

  // POST /person-photos/:cedula   body: { photoPath } — la pone o la cambia
  @Post(':cedula')
  @Roles('admin', 'supervisor')
  async save(@Req() req: any, @Param('cedula') cedula: string, @Body('photoPath') photoPath: unknown) {
    return this.service.save(cedula, photoPath, await this.service.byOf(req.user), { replace: true });
  }

  @Delete(':cedula')
  @Roles('admin', 'supervisor')
  remove(@Param('cedula') cedula: string) {
    return this.service.remove(cedula);
  }
}
