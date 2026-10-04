import { Global, Module } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenancyService } from './tenancy.service.js';
import { migrateLegacyIntoFirstCampaign, ensurePlatformAdmin } from './tenancy.bootstrap.js';

// Se arma ANTES que cualquier otro servicio que use la base: primero mueve los
// datos de siempre a la Campaña 1 (solo la primera vez), luego abre las
// conexiones de todas las campañas y asegura el Super Admin.
@Global()
@Module({
  providers: [
    {
      provide: TenancyService,
      useFactory: async (main: DataSource) => {
        await migrateLegacyIntoFirstCampaign(main);
        const tenancy = new TenancyService(main);
        await tenancy.warmUp();
        await ensurePlatformAdmin(main);
        return tenancy;
      },
      inject: [getDataSourceToken()],
    },
  ],
  exports: [TenancyService],
})
export class TenancyModule {}
