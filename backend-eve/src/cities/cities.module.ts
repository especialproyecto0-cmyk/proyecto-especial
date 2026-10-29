import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AddedMunicipality } from './added-municipality.entity.js';
import { CitiesController } from './cities.controller.js';
import { CitiesService } from './cities.service.js';

@Module({
  imports: [TenantDbModule.forFeature([AddedMunicipality]), AuthModule],
  controllers: [CitiesController],
  providers: [CitiesService],
})
export class CitiesModule {}
