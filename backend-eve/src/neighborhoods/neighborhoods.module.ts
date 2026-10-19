import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { Neighborhood } from './neighborhood.entity.js';
import { NeighborhoodsController } from './neighborhoods.controller.js';
import { NeighborhoodsService } from './neighborhoods.service.js';

@Module({
  imports: [TenantDbModule.forFeature([Neighborhood]), AuthModule],
  controllers: [NeighborhoodsController],
  providers: [NeighborhoodsService],
})
export class NeighborhoodsModule {}
