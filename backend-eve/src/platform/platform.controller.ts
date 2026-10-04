import { Body, Controller, Get, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common';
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

  @Post('campaigns/:id/enter')
  @Roles('superadmin')
  enterCampaign(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.platformService.enterCampaign(id, req.user.username);
  }
}
