import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { LookupService } from './lookup.service.js';
import { PersonDetailService } from './person-detail.service.js';
import { SummaryService } from './summary.service.js';
import { PersonPhotosService } from './person-photos.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('lookup')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LookupController {
  constructor(
    private readonly lookupService: LookupService,
    private readonly personDetailService: PersonDetailService,
    private readonly summaryService: SummaryService,
    private readonly personPhotosService: PersonPhotosService,
  ) {}

  // GET /lookup/summary — cifras de toda la campaña para la pantalla de
  // Inicio (conteos y quién cumple años hoy, de solo lectura — por eso también
  // el Visor, que ya ve las listas de coordinadores y líderes).
  @Get('summary')
  @Roles('admin', 'supervisor', 'viewer')
  getSummary() {
    return this.summaryService.getSummary();
  }

  // GET /lookup/search?q=...  — busca por cédula, nombre, teléfono, email,
  // dirección o barrio en Afiliados/Líderes/Coordinadores, y devuelve de una
  // vez la cadena completa (Líder/Coordinador/Grupo a los que pertenece).
  @Get('search')
  @Roles('admin', 'supervisor', 'viewer')
  search(@Query('q') q: string) {
    return this.lookupService.search(q);
  }

  // GET /lookup/person/:cedula — ficha de consulta (solo lectura) de una
  // cédula: sus datos, y según sea Coordinador/Líder/Afiliado, su cadena
  // hacia arriba y lo que tiene debajo, para navegar en cascada.
  @Get('person/:cedula')
  @Roles('admin', 'supervisor', 'viewer')
  getPersonDetail(@Param('cedula') cedula: string) {
    return this.personDetailService.getDetail(cedula);
  }

  // GET /lookup/person/:cedula/photos — todas las fotos de esa cédula para la
  // ficha (la del afiliado solo para el Admin, como en el resto de la app).
  @Get('person/:cedula/photos')
  @Roles('admin', 'supervisor', 'viewer')
  getPersonPhotos(@Param('cedula') cedula: string, @Req() req: { user: { role: string } }) {
    return this.personPhotosService.getPhotos(cedula, req.user.role);
  }
}
