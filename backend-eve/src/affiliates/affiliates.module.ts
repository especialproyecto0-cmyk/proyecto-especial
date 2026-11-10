import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AffiliatesController } from './affiliates.controller.js';
import { AffiliatesService } from './affiliates.service.js';
import { AffiliateRemovalsService } from './affiliate-removals.service.js';
import { AffiliateRemovalsController } from './affiliate-removals.controller.js';
import { AffiliateRemoval } from './affiliate-removal.entity.js';
import { Affiliate } from './affiliate.entity.js';
import { AffiliateClaimAttempt } from './affiliate-claim-attempt.entity.js';
import { AffiliatePhotoReview } from './affiliate-photo-review.entity.js';
import { AffiliatePedagogyFlag } from '../affiliate-pedagogy/affiliate-pedagogy-flag.entity.js';
import { Person } from '../people/person.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [
    TenantDbModule.forFeature([Affiliate, Person, Leader, AffiliateClaimAttempt, AffiliatePhotoReview, AffiliatePedagogyFlag, SystemSetting, AffiliateRemoval]),
    AuthModule, // en vez de PassportModule directo, importamos AuthModule (que ya lo exporta)
  ],
  controllers: [AffiliatesController, AffiliateRemovalsController],
  // AffiliateRemovalsService: el rastro de eliminados, también para Pedagogía, Configuración y Digitadores
  providers: [AffiliatesService, AffiliateRemovalsService],
  exports: [AffiliatesService, AffiliateRemovalsService],
})
export class AffiliatesModule {}