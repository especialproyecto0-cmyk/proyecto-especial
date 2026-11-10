import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { SystemController } from './system.controller.js';
import { SystemService } from './system.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Group } from '../groups/group.entity.js';
import { Person } from '../people/person.entity.js';
import { SystemSetting } from './system-setting.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { AffiliatesModule } from '../affiliates/affiliates.module.js';

@Module({
  imports: [
    TenantDbModule.forFeature([
      Affiliate,
      AffiliateClaimAttempt,
      Leader,
      Coordinator,
      Group,
      Person,
      SystemSetting,
    ]),
    AuthModule,
    // El rastro de los eliminados (AffiliateRemovalsService)
    AffiliatesModule,
  ],
  controllers: [SystemController],
  providers: [SystemService],
})
export class SystemModule {}