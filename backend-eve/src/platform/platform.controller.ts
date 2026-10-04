import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { PlatformService } from './platform.service.js';
import { CampaignOpsService } from './campaign-ops.service.js';
import type { CreateCampaignInput } from './platform.service.js';

// Rutas solo del Super Admin.
@Controller('platform')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformController {
  constructor(
    private readonly platformService: PlatformService,
    private readonly campaignOps: CampaignOpsService,
  ) {}

  @Get('campaigns')
  @Roles('superadmin')
  listCampaigns() {
    return this.platformService.listCampaigns();
  }

  @Post('campaigns')
  @Roles('superadmin')
  createCampaign(@Body() body: CreateCampaignInput) {
    return this.platformService.createCampaign(body);
  }

  @Patch('campaigns/:id')
  @Roles('superadmin')
  updateCampaign(@Param('id', ParseIntPipe) id: number, @Body() body: { name?: string; type?: string; active?: boolean }) {
    return this.platformService.updateCampaign(id, body);
  }

  @Post('campaigns/:id/reset-admin-password')
  @Roles('superadmin')
  resetCampaignAdminPassword(@Param('id', ParseIntPipe) id: number) {
    return this.platformService.resetCampaignAdminPassword(id);
  }

  // Censo nacional: subir archivos, reimportar y registros a mano siguen en
  // /census/* (ahora solo para el Super Admin); aquí, lo que es de todas.
  @Get('census/cross-stats')
  @Roles('superadmin')
  censusCrossStats() {
    return this.platformService.censusCrossStats();
  }

  @Post('census/cross-all')
  @Roles('superadmin')
  crossAllCampaigns() {
    return this.platformService.crossAllCampaigns();
  }

  // ---- Entre campañas: cruzar e integrar ----

  @Get('compare/matrix')
  @Roles('superadmin')
  overlapMatrix() {
    return this.campaignOps.overlapMatrix();
  }

  // GET /platform/compare?a=1&b=2
  @Get('compare')
  @Roles('superadmin')
  compare(@Query('a', ParseIntPipe) a: number, @Query('b', ParseIntPipe) b: number) {
    return this.campaignOps.compare(a, b);
  }

  // POST /platform/integrate/preview  { sourceId, destinationId } — no escribe nada
  @Post('integrate/preview')
  @Roles('superadmin')
  previewIntegration(@Body() body: { sourceId: number; destinationId: number }) {
    return this.campaignOps.previewIntegration(Number(body.sourceId), Number(body.destinationId));
  }

  @Post('integrate')
  @Roles('superadmin')
  integrate(@Body() body: { sourceId: number; destinationId: number }) {
    return this.campaignOps.integrate(Number(body.sourceId), Number(body.destinationId));
  }

  @Post('campaigns/:id/enter')
  @Roles('superadmin')
  enterCampaign(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.platformService.enterCampaign(id, req.user.username);
  }
}
