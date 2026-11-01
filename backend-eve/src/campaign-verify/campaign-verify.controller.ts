import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { CampaignVerifyService } from './campaign-verify.service.js';

// Verificar una campaña antes de integrarla (ver verify-rules.ts)

// El verificador (digitador con «Verificar» de la campaña destino)
@Controller('campaign-verify')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CampaignVerifyController {
  constructor(private readonly service: CampaignVerifyService) {}

  // Las campañas que le asignaron, con cuánto le falta
  @Get('sources')
  @Roles('digitador')
  sources(@Req() req: any) {
    return this.service.mySources(req.user);
  }

  // GET /campaign-verify/:sourceId/pending?coordinator=… — lo que falta, de arriba hacia abajo
  @Get(':sourceId/pending')
  @Roles('digitador')
  pending(@Req() req: any, @Param('sourceId') sourceId: string, @Query() query: Record<string, unknown>) {
    return this.service.pendingList(req.user, sourceId, query ?? {});
  }

  @Get(':sourceId/records/:cedula')
  @Roles('digitador')
  record(@Req() req: any, @Param('sourceId') sourceId: string, @Param('cedula') cedula: string) {
    return this.service.record(req.user, sourceId, cedula);
  }

  // POST /campaign-verify/:sourceId/records/:cedula   body: { decision, reason?, note?, firstName?, … }
  @Post(':sourceId/records/:cedula')
  @Roles('digitador')
  decide(@Req() req: any, @Param('sourceId') sourceId: string, @Param('cedula') cedula: string, @Body() body: Record<string, unknown>) {
    return this.service.decide(req.user, sourceId, cedula, body ?? {});
  }

  // POST /campaign-verify/:sourceId/return   body: { cedulas, fields, note? } — devolver para corregir (una o varias)
  @Post(':sourceId/return')
  @Roles('digitador')
  returnRecords(@Req() req: any, @Param('sourceId') sourceId: string, @Body() body: Record<string, unknown>) {
    return this.service.returnRecords(req.user, sourceId, body ?? {});
  }

  @Post(':sourceId/records/:cedula/undo')
  @Roles('digitador')
  undo(@Req() req: any, @Param('sourceId') sourceId: string, @Param('cedula') cedula: string) {
    return this.service.undo(req.user, sourceId, cedula);
  }
}

// La campaña de origen: «Por corregir» (lo que le devolvió la verificación)
@Controller('verify-returns')
@UseGuards(JwtAuthGuard, RolesGuard)
export class VerifyReturnsController {
  constructor(private readonly service: CampaignVerifyService) {}

  // Si se está verificando y cuánto hay por corregir (el menú lo pide)
  @Get()
  @Roles('admin')
  status() {
    return this.service.returnsStatus();
  }

  // GET /verify-returns/list?field=cedula&limit=50&offset=0
  @Get('list')
  @Roles('admin')
  list(@Query() query: Record<string, unknown>) {
    return this.service.returnsList(query ?? {});
  }

  // POST /verify-returns/:cedula/correct   body: { cedula?, firstName, lastName, phone, … }
  @Post(':cedula/correct')
  @Roles('admin')
  correct(@Req() req: any, @Param('cedula') cedula: string, @Body() body: Record<string, unknown>) {
    return this.service.correct(req.user, cedula, body ?? {});
  }

  // «No es de mi campaña: quitarla» (un afiliado)
  @Post(':cedula/remove')
  @Roles('admin')
  @BackupBefore('Quitar un afiliado devuelto por la verificación')
  remove(@Param('cedula') cedula: string) {
    return this.service.removeReturned(cedula);
  }
}

// El Super Admin (Integrar › «Verificar antes de integrar»)
@Controller('platform/verify')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformVerifyController {
  constructor(private readonly service: CampaignVerifyService) {}

  // GET /platform/verify?source=2&destination=1 — cómo va
  @Get()
  @Roles('superadmin')
  overview(@Query('source') source: string, @Query('destination') destination: string) {
    return this.service.overview(source, destination);
  }

  // PATCH /platform/verify   body: { sourceId, destinationId, enabled }
  @Patch()
  @Roles('superadmin')
  setEnabled(@Body() body: Record<string, unknown>) {
    return this.service.setEnabled(body ?? {});
  }

  // PATCH /platform/verify/assignments   body: { sourceId, coordinators: [cédulas], verifierUsername | null }
  @Patch('assignments')
  @Roles('superadmin')
  setAssignment(@Body() body: Record<string, unknown>) {
    return this.service.setAssignment(body ?? {});
  }
}
