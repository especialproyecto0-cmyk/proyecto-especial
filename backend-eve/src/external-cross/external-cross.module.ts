import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { ExternalCrossController } from './external-cross.controller.js';
import { ExternalCrossService } from './external-cross.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TenantDbModule.forFeature([Affiliate]), AuthModule],
  controllers: [ExternalCrossController],
  providers: [ExternalCrossService],
})
export class ExternalCrossModule {}
