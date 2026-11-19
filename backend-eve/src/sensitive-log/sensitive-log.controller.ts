import { BadRequestException, Body, Controller, Get, HttpCode, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { SensitiveLogService, userOf } from './sensitive-log.service.js';
import { cleanFilters, exportEntry } from './sensitive-rules.js';

// Todas las cuentas de una campaña pueden descargar algo desde la vista previa
const CAMPAIGN_ROLES = [
  'admin',
  'coordinator',
  'leader',
  'reviewer',
  'pedagogo',
  'pedagogo_afiliados',
  'supervisor',
  'viewer',
  'llamador',
  'digitador',
  'ayudante',
  'visor_aux',
  'encargado_punto',
];

const sendExcel = (res: Response, file: Buffer, name: string) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(file);
};

// Admin › Administración › «Historial» (docs/contexto.md, punto 11; ADR 0012): lo de su campaña, sin
// nada del Super Admin.
@Controller('history')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SensitiveLogController {
  constructor(
    private readonly log: SensitiveLogService,
    private readonly tenancy: TenancyService,
  ) {}

  private campaignId(): number {
    const id = this.tenancy.currentCampaignId();
    if (id === undefined) throw new BadRequestException('Falta la campaña');
    return id;
  }

  // GET /history?kind=&who=&from=&to=&q=&before= — de a 50, los más nuevos primero. La primera
  // página trae también lo de arriba (últimos 7 días) y la lista de «Quién».
  @Get()
  @Roles('admin')
  async list(@Query() query: Record<string, unknown>) {
    const campaignId = this.campaignId();
    const f = cleanFilters(query ?? {});
    const page = await this.log.page(f, { campaignId });
    if (f.before) return page;
    const [summary, actors] = await Promise.all([this.log.summary({ campaignId }), this.log.actors(campaignId)]);
    return { ...page, summary, actors };
  }

  // GET /history/export.xlsx — el Excel con los mismos filtros
  @Get('export.xlsx')
  @Roles('admin')
  async excel(@Query() query: Record<string, unknown>, @Res() res: Response) {
    const { file, name } = await this.log.excel({ ...cleanFilters(query ?? {}), before: null }, { campaignId: this.campaignId() });
    sendExcel(res, file, name);
  }

  // GET /history/alerts — el aviso de descargas grandes del Inicio
  @Get('alerts')
  @Roles('admin')
  alerts(@Req() req: any) {
    return this.log.alerts(this.campaignId(), req.user.username);
  }

  // POST /history/alerts/seen   body: { upTo } — «Entendido». El Super Admin dando soporte no
  // lo marca por el Admin.
  @Post('alerts/seen')
  @HttpCode(200)
  @Roles('admin')
  async seen(@Req() req: any, @Body() body: { upTo?: unknown }) {
    if (!req.user.impersonatedBy) await this.log.seen(this.campaignId(), req.user.username, body?.upTo);
    return { ok: true };
  }

  // POST /history/exports   body: { fileName, format, action, rows, columns, screen } — lo manda la
  // vista previa (ExportPreview.jsx) al descargar, imprimir o compartir
  @Post('exports')
  @HttpCode(200)
  @Roles(...CAMPAIGN_ROLES)
  async exported(@Req() req: any, @Body() body: unknown) {
    const entry = exportEntry(body);
    if ('error' in entry) throw new BadRequestException(entry.error);
    await this.log.recordExport(entry, { campaignId: this.campaignId(), user: userOf(req.user) });
    return { ok: true };
  }
}

// Super Admin › Seguridad › «Historial de las campañas»: lo de todas, también lo suyo.
@Controller('platform/history')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformSensitiveLogController {
  constructor(private readonly log: SensitiveLogService) {}

  // GET /platform/history?campaignId=&kind=&from=&to=&q=&big=&before=
  @Get()
  @Roles('superadmin')
  async list(@Query() query: Record<string, unknown>) {
    const f = cleanFilters(query ?? {});
    const page = await this.log.page(f, 'platform');
    if (f.before) return page;
    const [summary, campaigns] = await Promise.all([this.log.summary('platform'), this.log.campaigns()]);
    return { ...page, summary, campaigns };
  }

  @Get('export.xlsx')
  @Roles('superadmin')
  async excel(@Query() query: Record<string, unknown>, @Res() res: Response) {
    const { file, name } = await this.log.excel({ ...cleanFilters(query ?? {}), before: null }, 'platform');
    sendExcel(res, file, name);
  }
}
