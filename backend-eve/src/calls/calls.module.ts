import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { CallsController } from './calls.controller.js';
import { CallsService } from './calls.service.js';
import { CallLog } from './call-log.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TenantDbModule.forFeature([CallLog, Affiliate]), AuthModule],
  controllers: [CallsController],
  providers: [CallsService],
})
export class CallsModule {}
