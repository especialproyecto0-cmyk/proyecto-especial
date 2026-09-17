import { Controller, Get, Post, Param, UseGuards, NotFoundException } from '@nestjs/common';
import { CensoService } from './censo.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('censo')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CensoController {
  constructor(private readonly censoService: CensoService) {}

  // GET /censo/:cedula — consulta dónde vota una cédula (cualquier usuario logueado)
  @Get(':cedula')
  async findOne(@Param('cedula') cedula: string) {
    const match = await this.censoService.findOne(cedula.trim());
    if (!match) throw new NotFoundException('La cédula no está en el censo');
    return match;
  }

  // POST /censo/recross — recruza todos los afiliados (después de importar un censo nuevo)
  @Post('recross')
  @Roles('admin')
  recross() {
    return this.censoService.recrossAll();
  }
}
