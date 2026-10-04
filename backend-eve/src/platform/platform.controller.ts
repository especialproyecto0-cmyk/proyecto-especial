import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { PlatformService } from './platform.service.js';
import type { CreateCampaignInput } from './platform.service.js';

// Rutas solo del Super Admin.
@Controller('platform')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformController {
  constructor(private readonly platformService: PlatformService) {}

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

  @Post('campaigns/:id/enter')
  @Roles('superadmin')
  enterCampaign(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.platformService.enterCampaign(id, req.user.username);
  }
}
