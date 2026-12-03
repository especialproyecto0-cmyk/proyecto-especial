import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { Activity, ActivityDelivery, ActivityHandout } from './activity.entities.js';
import { ActivitiesService } from './activities.service.js';
import { ActivitiesController } from './activities.controller.js';

// «Actividades» con los líderes (docs/contexto.md, punto 64; ADR 0016)
@Module({
  imports: [TenantDbModule.forFeature([Activity, ActivityDelivery, ActivityHandout]), AuthModule],
  controllers: [ActivitiesController],
  providers: [ActivitiesService],
  exports: [ActivitiesService],
})
export class ActivitiesModule {}
