import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { CallsController } from './calls.controller.js';
import { CallsService } from './calls.service.js';
import { CallLog } from './call-log.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { CallAssignment } from './call-assignment.entity.js';
import { CallAssignmentsService } from './call-assignments.service.js';
import { User } from '../users/user.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [
    TenantDbModule.forFeature([
      CallLog,
      Affiliate,
      CallAssignment,
      User,
      Leader,
      Coordinator,
    ]),
    AuthModule,
  ],
  controllers: [CallsController],
  providers: [CallsService, CallAssignmentsService],
})
export class CallsModule {}
