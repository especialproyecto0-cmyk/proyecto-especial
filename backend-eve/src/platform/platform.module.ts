import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { UsersModule } from '../users/users.module.js';
import { CensusModule } from '../census/census.module.js';
import { User } from '../users/user.entity.js';
import { PlatformController } from './platform.controller.js';
import { PlatformService } from './platform.service.js';
import { CampaignOpsService } from './campaign-ops.service.js';
import { CensusSwitchService } from './census-switch.service.js';
import { CampaignVerifyModule } from '../campaign-verify/campaign-verify.module.js';

@Module({
  imports: [TenantDbModule.forFeature([User]), AuthModule, UsersModule, CensusModule, CampaignVerifyModule],
  controllers: [PlatformController],
  providers: [PlatformService, CampaignOpsService, CensusSwitchService],
})
export class PlatformModule {}
