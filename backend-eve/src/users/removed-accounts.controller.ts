import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { RECOVER_ACCOUNT } from '../sensitive-log/sensitive-specs.js';
import { RemovedAccountsService } from './removed-accounts.service.js';

// Credenciales › Usuarios › «Eliminados» (punto 49, ver docs/adr/0013): las cuentas de
// staff eliminadas (revisor, pedagogos, supervisor, visor, llamador). Los
// digitadores y ayudantes tienen las mismas rutas en /digitizers/removed.
@Controller('users/removed')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RemovedAccountsController {
  constructor(private readonly removed: RemovedAccountsService) {}

  // GET /users/removed?search=&limit=&offset= — de a 50, las más recientes primero
  @Get()
  @Roles('admin')
  list(@Query() query: Record<string, unknown>) {
    return this.removed.list('credentials', query);
  }

  // GET /users/removed/similar?role=&firstName=&lastName= — «Ya existió» antes de crear una igual
  @Get('similar')
  @Roles('admin')
  similar(@Query() query: Record<string, unknown>) {
    return this.removed.similar('credentials', query);
  }

  // GET /users/removed/:id — qué vuelve con ella y si algo lo impide
  @Get(':id')
  @Roles('admin')
  preview(@Param('id', ParseIntPipe) id: number) {
    return this.removed.preview('credentials', id);
  }

  // POST /users/removed/:id/recover   body: { accessUntil?, specialCode? } — mismo usuario y contraseña nueva
  // (el Visor, con el código de seguridad)
  @Post(':id/recover')
  @Roles('admin')
  @Sensitive(RECOVER_ACCOUNT)
  recover(@Param('id', ParseIntPipe) id: number, @Body() body: { accessUntil?: unknown; specialCode?: unknown }) {
    return this.removed.recover('credentials', id, body ?? {});
  }
}
