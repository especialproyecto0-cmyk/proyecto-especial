import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AffiliatePedagogyController } from './affiliate-pedagogy.controller.js';
import { AffiliatePedagogyService } from './affiliate-pedagogy.service.js';
import { AffiliatePedagogyRound } from './affiliate-pedagogy-round.entity.js';
import { AffiliatePedagogyAssignment } from './affiliate-pedagogy-assignment.entity.js';
import { AffiliatePedagogyPhoto } from './affiliate-pedagogy-photo.entity.js';
import { AffiliatePedagogyFlag } from './affiliate-pedagogy-flag.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { User } from '../users/user.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { AffiliatesModule } from '../affiliates/affiliates.module.js';

@Module({
  imports: [
    TenantDbModule.forFeature([
      AffiliatePedagogyRound,
      AffiliatePedagogyAssignment,
      AffiliatePedagogyPhoto,
      AffiliatePedagogyFlag,
      Affiliate,
      AffiliateClaimAttempt,
      Leader,
      User,
    ]),
    AuthModule,
    // El rastro de los eliminados (AffiliateRemovalsService)
    AffiliatesModule,
  ],
  controllers: [AffiliatePedagogyController],
  providers: [AffiliatePedagogyService],
})
export class AffiliatePedagogyModule {}
