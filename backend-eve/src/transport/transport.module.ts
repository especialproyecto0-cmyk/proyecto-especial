import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { TransportController } from './transport.controller.js';
import { TransportService } from './transport.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Person } from '../people/person.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TenantDbModule.forFeature([Affiliate, Person]), AuthModule],
  controllers: [TransportController],
  providers: [TransportService],
})
export class TransportModule {}
