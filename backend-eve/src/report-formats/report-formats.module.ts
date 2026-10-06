import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ReportFormat } from './report-format.entity.js';
import { ReportFormatsController } from './report-formats.controller.js';
import { ReportFormatsService } from './report-formats.service.js';

@Module({
  imports: [TenantDbModule.forFeature([ReportFormat]), AuthModule],
  controllers: [ReportFormatsController],
  providers: [ReportFormatsService],
})
export class ReportFormatsModule {}
