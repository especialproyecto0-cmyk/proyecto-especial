import { BadRequestException, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { AffiliateRemovalsService } from './affiliate-removals.service.js';
import { AffiliatesService } from './affiliates.service.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';

// «Volvieron a entrar» (Validación del Admin): los afiliados que se habían
// eliminado y otro volvió a meter (digitado). El Admin decide: «Dejarlo» o
// «Eliminar otra vez». Y en la ficha, lo que pasó con esa cédula.
@Controller('affiliate-removals')
// El RolesGuard mira el permiso de cada ruta (no el de la clase)
@UseGuards(JwtAuthGuard, RolesGuard)
export class AffiliateRemovalsController {
  constructor(
    private readonly removals: AffiliateRemovalsService,
    private readonly affiliates: AffiliatesService,
  ) {}

  // El número del menú (la opción solo sale con alguno)
  @Roles('admin')
  @Get('count')
  async count() {
    return { pending: await this.removals.pendingCount() };
  }

  @Roles('admin')
  @Get('returns')
  returns(@Query() query: Record<string, unknown>) {
    return this.removals.returns(query);
  }

  // «Dejarlo»: sigue como afiliado y ya no sale en la lista
  @Roles('admin')
  @Post('returns/:id/keep')
  keep(@Param('id', ParseIntPipe) id: number) {
    return this.removals.keep(id);
  }

  // «Eliminar otra vez», con el mismo motivo de antes (queda otro rastro)
  @Roles('admin')
  @Post('returns/:id/remove')
  async removeAgain(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    const row = await this.removals.find(id);
    if (!row || row.returnedVia !== 'digitado') throw new BadRequestException('Ese registro ya no está');
    const exists = await this.affiliates.findOne(row.personCedula);
    if (exists) {
      await this.affiliates.remove(row.personCedula, {
        byName: await this.removals.whoName(req?.user),
        reason: row.reason,
        reasonNote: row.reasonNote,
        source: 'ficha',
      });
    }
    await this.removals.closeReturn(id);
    return { ok: true, removed: Boolean(exists) };
  }

  // En la ficha: si esa cédula se eliminó antes (y si volvió)
  @Roles('admin', 'supervisor')
  @Get('person/:cedula')
  async person(@Param('cedula') cedula: string) {
    if (cedulaValidationError(String(cedula ?? '').trim())) throw new BadRequestException('La cédula no es válida');
    return { history: await this.removals.historyFor(String(cedula).trim()) };
  }
}
