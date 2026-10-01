import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { LookupService } from './lookup.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('lookup')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LookupController {
  constructor(private readonly lookupService: LookupService) {}

  // GET /lookup/search?q=...  — busca por cédula, nombre, teléfono, email,
  // dirección o barrio en Afiliados/Líderes/Coordinadores, y devuelve de una
  // vez la cadena completa (Líder/Coordinador/Grupo a los que pertenece).
  @Get('search')
  @Roles('admin', 'supervisor', 'viewer')
  search(@Query('q') q: string) {
    return this.lookupService.search(q);
  }
}
