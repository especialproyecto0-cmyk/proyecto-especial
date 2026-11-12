import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { MapController } from './map.controller.js';
import { MapService } from './map.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { VotingPlace } from '../voting-places/voting-place.entity.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TenantDbModule.forFeature([Affiliate, Leader, VotingPlace, SystemSetting]), AuthModule],
  controllers: [MapController],
  providers: [MapService],
})
export class MapModule {}
