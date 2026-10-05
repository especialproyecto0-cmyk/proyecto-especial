import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { LookupController } from './lookup.controller.js';
import { LookupService } from './lookup.service.js';
import { PersonDetailService } from './person-detail.service.js';
import { SummaryService } from './summary.service.js';
import { PersonPhotosService } from './person-photos.service.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { CallLog } from '../calls/call-log.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TenantDbModule.forFeature([Person, Coordinator, Leader, Affiliate, CallLog]), AuthModule],
  controllers: [LookupController],
  providers: [LookupService, PersonDetailService, SummaryService, PersonPhotosService],
})
export class LookupModule {}
