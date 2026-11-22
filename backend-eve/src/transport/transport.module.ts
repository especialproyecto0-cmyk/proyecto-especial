import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { TransportWalkService } from './transport-walk.service.js';
import { TransportWalkController } from './transport-walk.controller.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { User } from '../users/user.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import {
  TransportCarRequest,
  TransportCoordinatorCars,
  TransportDelivery,
  TransportPoint,
  TransportPointPlan,
  TransportSettings,
  TransportTrustedCar,
  TransportRecommender,
  PushSubscription,
} from './transport.entities.js';
import { TransportDayService } from './transport-day.service.js';
import { TransportDayController } from './transport-day.controller.js';
import { TransportEventsService } from './transport-events.service.js';
import { TransportPushService } from './transport-push.service.js';
import { Leader } from '../leaders/leader.entity.js';
import { TransportPointsService } from './transport-points.service.js';
import { TransportPlanService } from './transport-plan.service.js';
import { PlatformTransportPointsController, TransportPlanController } from './transport-plan.controller.js';

@Module({
  imports: [
    TenantDbModule.forFeature([
      Affiliate,
      Person,
      User,
      Coordinator,
      TransportPoint,
      TransportSettings,
      TransportPointPlan,
      TransportCoordinatorCars,
      TransportTrustedCar,
      TransportRecommender,
      TransportDelivery,
      TransportCarRequest,
      PushSubscription,
      Leader,
    ]),
    AuthModule,
  ],
  controllers: [TransportWalkController, TransportPlanController, PlatformTransportPointsController, TransportDayController],
  providers: [TransportWalkService, TransportPointsService, TransportPlanService, TransportDayService, TransportEventsService, TransportPushService],
  exports: [TransportPlanService],
})
export class TransportModule {}
