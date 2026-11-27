import { BadRequestException, Body, Controller, Get, Logger, Optional, Param, ParseIntPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { AffiliateRemovalsService, cleanReason } from './affiliate-removals.service.js';
import { AffiliatesService } from './affiliates.service.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { RequireSecurityCode } from '../tenancy/security-code.guard.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { sendXlsx } from '../shared/xlsx-stream.js';
import { SensitiveLogService, userOf } from '../sensitive-log/sensitive-log.service.js';
import { exportEntry } from '../sensitive-log/sensitive-rules.js';

// Cuántas cédulas se pueden eliminar otra vez de una vez (la pantalla manda las marcadas)
export const REMOVE_AGAIN_MAX = 5000;

// Validación › Afiliados eliminados (punto 77; antes «Volvieron a entrar», ADR 0008): los afiliados que se
// eliminaron uno por uno, en tres pestañas (por revisar, volvieron a entrar, siguen eliminados), con
// su Excel. Lo que volvió sin que nadie lo viera (digitado) el Admin lo decide: «Dejarlo» o
// «Eliminar otra vez» (uno o varios). Y en la ficha, lo que pasó con esa cédula.
@Controller('affiliate-removals')
// El RolesGuard mira el permiso de cada ruta (no el de la clase)
@UseGuards(JwtAuthGuard, RolesGuard)
export class AffiliateRemovalsController {
  private readonly logger = new Logger('Eliminados');

  constructor(
    private readonly removals: AffiliateRemovalsService,
    private readonly affiliates: AffiliatesService,
    @Optional() private readonly sensitive?: SensitiveLogService,
  ) {}

  // El número del menú: los que esperan que el Admin decida
  @Roles('admin')
  @Get('count')
  async count() {
    return { pending: await this.removals.pendingCount() };
  }

  // GET /affiliate-removals/list?tab=revisar|volvieron|siguen&search=&reason=&source=&how=&coordinator=&from=&to=&offset=&limit=
  @Roles('admin')
  @Get('list')
  list(@Query() query: Record<string, unknown>) {
    return this.removals.list(query ?? {});
  }

  // GET /affiliate-removals/export.xlsx?… — el Excel de la pestaña con sus filtros, de a partes (queda en el Historial)
  @Roles('admin')
  @Get('export.xlsx')
  async export(@Query() query: Record<string, unknown>, @Req() req: any, @Res() res: Response) {
    const { q, total, sheet } = await this.removals.exportSheet(query ?? {});
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
    const fileName = `afiliados-eliminados_${{ revisar: 'por-revisar', volvieron: 'volvieron', siguen: 'siguen' }[q.tab]}_${day}.xlsx`;
    const entry = exportEntry({ fileName, format: 'excel', action: 'descargar', rows: total, columns: sheet.columns.map((c) => c.title), screen: 'Afiliados eliminados' });
    if (!('error' in entry)) await this.sensitive?.recordExport(entry, { user: userOf(req.user) });
    await sendXlsx(res, fileName, [sheet], this.logger);
  }

  // «Dejarlo»: sigue como afiliado y ya no sale en «Por revisar»
  @Roles('admin')
  @Post('returns/:id/keep')
  keep(@Param('id', ParseIntPipe) id: number) {
    return this.removals.keep(id);
  }

  // «Eliminar otra vez» uno de «Por revisar», con el mismo motivo de antes (queda otro rastro)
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
        source: 'otra_vez',
      });
    }
    await this.removals.closeReturn(id);
    return { ok: true, removed: Boolean(exists) };
  }

  // «Eliminar otra vez» a varios (los marcados): con el código de seguridad y un respaldo antes, como
  // «Borrar afiliados por lista de cédulas». body: { cedulas, same, reason?, note?, specialCode }
  // same: cada uno con el motivo de la vez pasada; si no, el motivo que se escoja para todos.
  @Roles('admin')
  @Post('remove-again')
  @RequireSecurityCode()
  @BackupBefore('Eliminar otra vez a afiliados que habían vuelto')
  async removeAgainMany(@Body() body: { cedulas?: unknown; same?: unknown; reason?: unknown; note?: unknown }, @Req() req: any) {
    const cedulas = cleanCedulas(body?.cedulas);
    const same = body?.same !== false;
    const motive = same ? { reason: null, reasonNote: null } : cleanReason(body?.reason, body?.note);
    return this.affiliates.removeAgainMany(cedulas, await this.removals.whoName(req?.user), { same, ...motive });
  }

  // En la ficha: si esa cédula se eliminó antes (y si volvió)
  @Roles('admin', 'supervisor')
  @Get('person/:cedula')
  async person(@Param('cedula') cedula: string) {
    if (cedulaValidationError(String(cedula ?? '').trim())) throw new BadRequestException('La cédula no es válida');
    return { history: await this.removals.historyFor(String(cedula).trim()) };
  }
}

// La lista de cédulas marcadas: texto, sin repetidas, válidas y con tope
export function cleanCedulas(input: unknown): string[] {
  if (!Array.isArray(input) || input.length === 0) throw new BadRequestException('No marcaste a nadie');
  if (input.length > REMOVE_AGAIN_MAX) throw new BadRequestException(`Son demasiados de una vez: hasta ${REMOVE_AGAIN_MAX.toLocaleString('es-CO')}`);
  const out = [...new Set(input.map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c).trim() : '')))];
  if (out.some((c) => !c || cedulaValidationError(c))) throw new BadRequestException('Hay una cédula que no es válida');
  return out;
}
