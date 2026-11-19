import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { VISOR_AUX_CREATED, VISOR_AUX_REACTIVATE, VISOR_AUX_REMOVE, VISOR_AUX_RESET, VISOR_AUX_SUSPEND } from '../sensitive-log/sensitive-specs.js';
import { VisorAuxService } from './visor-aux.service.js';

// Los Auxiliares del Visor (ver VisorAuxService): solo el Admin, en Credenciales › Auxiliares del Visor.
// Cada cambio queda en el Historial.
@Controller('visor-aux')
@UseGuards(JwtAuthGuard, RolesGuard)
export class VisorAuxController {
  constructor(private readonly aux: VisorAuxService) {}

  // GET /visor-aux — cada Visor con sus auxiliares (usuario, contraseña y lo que han hecho)
  @Get()
  @Roles('admin')
  list() {
    return this.aux.list();
  }

  // POST /visor-aux   body: { visor, name? } — uno nuevo para ese Visor (su id de usuario)
  @Post()
  @Roles('admin')
  @Sensitive(VISOR_AUX_CREATED)
  create(@Body() body: { visor?: unknown; name?: unknown }) {
    return this.aux.create(body ?? {});
  }

  // POST /visor-aux/:id/password — contraseña nueva (la de antes deja de servir)
  @Post(':id/password')
  @Roles('admin')
  @Sensitive(VISOR_AUX_RESET)
  newPassword(@Param('id', ParseIntPipe) id: number) {
    return this.aux.newPassword(id);
  }

  // POST /visor-aux/:id/suspend — suspender
  @Post(':id/suspend')
  @Roles('admin')
  @Sensitive(VISOR_AUX_SUSPEND)
  suspend(@Param('id', ParseIntPipe) id: number) {
    return this.aux.setSuspended(id, true);
  }

  // POST /visor-aux/:id/reactivate — reactivar
  @Post(':id/reactivate')
  @Roles('admin')
  @Sensitive(VISOR_AUX_REACTIVATE)
  reactivate(@Param('id', ParseIntPipe) id: number) {
    return this.aux.setSuspended(id, false);
  }

  // DELETE /visor-aux/:id — quitarlo (lo que hizo se queda en la libreta del Visor)
  @Delete(':id')
  @Roles('admin')
  @Sensitive(VISOR_AUX_REMOVE)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.aux.remove(id);
  }
}
