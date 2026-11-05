import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { CensusModule } from '../census/census.module.js';
import { User } from '../users/user.entity.js';
import { CampaignVerifyService } from './campaign-verify.service.js';
import { VerifyTeamService } from './verify-team.service.js';
import { VerifyOriginService } from './verify-origin.service.js';
import { CampaignVerifyController, PlatformVerifyController, VerifyReturnsController, VerifyTeamController } from './campaign-verify.controller.js';

@Module({
  imports: [TenantDbModule.forFeature([User]), CensusModule],
  controllers: [CampaignVerifyController, VerifyReturnsController, VerifyTeamController, PlatformVerifyController],
  providers: [CampaignVerifyService, VerifyTeamService, VerifyOriginService],
  exports: [CampaignVerifyService, VerifyTeamService],
})
export class CampaignVerifyModule {}
