import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { CampaignVerifyService } from './campaign-verify.service.js';
import { VerifyTeamService } from './verify-team.service.js';
import { VerifyOriginService } from './verify-origin.service.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { serverExcel } from '../sensitive-log/sensitive-specs.js';

// Verificar una campaña antes de integrarla (ver verify-rules.ts)

// El verificador (digitador con «Verificar» de la campaña destino)
@Controller('campaign-verify')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CampaignVerifyController {
  constructor(
    private readonly service: CampaignVerifyService,
    private readonly team: VerifyTeamService,
  ) {}

  // Las campañas que verifica (en el equipo o con coordinadores fijos), con su paquete
  @Get('sources')
  @Roles('digitador')
  sources(@Req() req: any) {
    return this.team.mySources(req.user);
  }

  // GET /campaign-verify/:sourceId/pending — su paquete (si no tiene, se le aparta el siguiente)
  @Get(':sourceId/pending')
  @Roles('digitador')
  pending(@Req() req: any, @Param('sourceId') sourceId: string) {
    return this.team.pendingList(req.user, sourceId);
  }

  // GET /campaign-verify/:sourceId/group?cedula=…&kind=phone|address — «Ver los N»
  @Get(':sourceId/group')
  @Roles('digitador')
  group(@Req() req: any, @Param('sourceId') sourceId: string, @Query() query: Record<string, unknown>) {
    return this.service.group(req.user, sourceId, query ?? {});
  }

  // POST /campaign-verify/:sourceId/decide   body: { cedulas, decision, reason?, note? } — varios a la vez
  @Post(':sourceId/decide')
  @Roles('digitador')
  decideMany(@Req() req: any, @Param('sourceId') sourceId: string, @Body() body: Record<string, unknown>) {
    return this.service.decideMany(req.user, sourceId, body ?? {});
  }

  // POST /campaign-verify/:sourceId/records/:cedula/fix   body: { field, value } — corregir en la celda
  @Post(':sourceId/records/:cedula/fix')
  @Roles('digitador')
  fix(@Req() req: any, @Param('sourceId') sourceId: string, @Param('cedula') cedula: string, @Body() body: Record<string, unknown>) {
    return this.service.fix(req.user, sourceId, cedula, body ?? {});
  }

  // POST /campaign-verify/:sourceId/records/:cedula/unfix   body: { field } — «Deshacer» lo corregido en la celda
  @Post(':sourceId/records/:cedula/unfix')
  @Roles('digitador')
  unfix(@Req() req: any, @Param('sourceId') sourceId: string, @Param('cedula') cedula: string, @Body() body: Record<string, unknown>) {
    return this.service.unfix(req.user, sourceId, cedula, body ?? {});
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

// La campaña de origen: «Verificación» (lo que pasó con su gente: resumen,
// por corregir, lo que no entró y lo que entró)
@Controller('verify-returns')
@UseGuards(JwtAuthGuard, RolesGuard)
export class VerifyReturnsController {
  constructor(
    private readonly service: CampaignVerifyService,
    private readonly origin: VerifyOriginService,
  ) {}

  // Resumen: cuántos entraron, esperan, por corregir, no entraron y por verificar; por coordinador y por motivo
  @Get('summary')
  @Roles('admin')
  summary() {
    return this.origin.summary();
  }

  // GET /verify-returns/rejected?reason=&coordinator=&q=&limit=&offset= — «No entraron»
  @Get('rejected')
  @Roles('admin')
  rejected(@Query() query: Record<string, unknown>) {
    return this.origin.rejectedList(query ?? {});
  }

  // GET /verify-returns/integrated?mode=in|waiting&coordinator=&q=&limit=&offset= — «Entraron»
  @Get('integrated')
  @Roles('admin')
  integrated(@Query() query: Record<string, unknown>) {
    return this.origin.integratedList(query ?? {});
  }

  // GET /verify-returns/export.xlsx?what=coordinators|rejected|integrated|waiting&…
  @Get('export.xlsx')
  @Roles('admin')
  @Sensitive(serverExcel('Verificación', ['Nombre', 'Cédula'], 'Verificación'))
  async export(@Query() query: Record<string, unknown>, @Res() res: Response) {
    const { buffer, fileName } = await this.origin.exportExcel(query ?? {});
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }

  // POST /verify-returns/:cedula/review   body: { note, cedula?, firstName?, … } — «Corregir y pedir revisión»
  @Post(':cedula/review')
  @Roles('admin')
  review(@Req() req: any, @Param('cedula') cedula: string, @Body() body: Record<string, unknown>) {
    return this.service.requestReview(req.user, cedula, body ?? {});
  }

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

// El admin de la campaña destino: Validación › «Verificar «X»»
// (quiénes verifican, cómo se reparte y cómo va)
@Controller('campaign-verify-team')
@UseGuards(JwtAuthGuard, RolesGuard)
export class VerifyTeamController {
  constructor(private readonly team: VerifyTeamService) {}

  // Las campañas que se verifican para entrar a la suya
  @Get()
  @Roles('admin')
  sources() {
    return this.team.adminSources();
  }

  @Get(':sourceId')
  @Roles('admin')
  overview(@Param('sourceId') sourceId: string) {
    return this.team.adminOverview(sourceId);
  }

  // PATCH /campaign-verify-team/:sourceId/team   body: { usernames, member }
  @Patch(':sourceId/team')
  @Roles('admin')
  setTeam(@Param('sourceId') sourceId: string, @Body() body: Record<string, unknown>) {
    return this.team.setTeam({ ...body, sourceId }, true);
  }

  // PATCH /campaign-verify-team/:sourceId/settings   body: { mode?, idleDays? }
  @Patch(':sourceId/settings')
  @Roles('admin')
  setSettings(@Param('sourceId') sourceId: string, @Body() body: Record<string, unknown>) {
    return this.team.setSettings({ ...body, sourceId }, true);
  }

  // PATCH /campaign-verify-team/:sourceId/assignments   body: { coordinators, verifierUsername | null }
  @Patch(':sourceId/assignments')
  @Roles('admin')
  setAssignment(@Param('sourceId') sourceId: string, @Body() body: Record<string, unknown>) {
    return this.team.setAssignment({ ...body, sourceId }, true);
  }

  // POST /campaign-verify-team/:sourceId/release   body: { username } — «Liberar paquete»
  @Post(':sourceId/release')
  @Roles('admin')
  release(@Param('sourceId') sourceId: string, @Body() body: Record<string, unknown>) {
    return this.team.release({ ...body, sourceId }, true);
  }
}

// El Super Admin (Integrar › «Verificar antes de integrar»)
@Controller('platform/verify')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformVerifyController {
  constructor(
    private readonly service: CampaignVerifyService,
    private readonly team: VerifyTeamService,
  ) {}

  // GET /platform/verify/list — todas las verificaciones y cómo va cada una (Super Admin › Verificación)
  @Get('list')
  @Roles('superadmin')
  list() {
    return this.team.list();
  }

  // GET /platform/verify?source=2&destination=1 — cómo va
  @Get()
  @Roles('superadmin')
  overview(@Query('source') source: string, @Query('destination') destination: string) {
    return this.team.overview(source, destination);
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
    return this.team.setAssignment(body ?? {});
  }

  // PATCH /platform/verify/team   body: { sourceId, usernames, member }
  @Patch('team')
  @Roles('superadmin')
  setTeam(@Body() body: Record<string, unknown>) {
    return this.team.setTeam(body ?? {}, false);
  }

  // PATCH /platform/verify/settings   body: { sourceId, mode?, idleDays? }
  @Patch('settings')
  @Roles('superadmin')
  setSettings(@Body() body: Record<string, unknown>) {
    return this.team.setSettings(body ?? {}, false);
  }

  // POST /platform/verify/release   body: { sourceId, username }
  @Post('release')
  @Roles('superadmin')
  release(@Body() body: Record<string, unknown>) {
    return this.team.release(body ?? {}, false);
  }
}
