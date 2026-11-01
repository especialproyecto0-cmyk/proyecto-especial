import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { CensusModule } from '../census/census.module.js';
import { User } from '../users/user.entity.js';
import { CampaignVerifyService } from './campaign-verify.service.js';
import { CampaignVerifyController, PlatformVerifyController, VerifyReturnsController } from './campaign-verify.controller.js';

@Module({
  imports: [TenantDbModule.forFeature([User]), CensusModule],
  controllers: [CampaignVerifyController, VerifyReturnsController, PlatformVerifyController],
  providers: [CampaignVerifyService],
  exports: [CampaignVerifyService],
})
export class CampaignVerifyModule {}
