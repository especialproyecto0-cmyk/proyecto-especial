import { Global, Module } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenancyService } from './tenancy.service.js';
import { migrateLegacyIntoFirstCampaign, ensurePlatformAdmin } from './tenancy.bootstrap.js';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { DataVersions, DataVersionInterceptor } from './data-versions.js';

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
    // Cuándo cambiaron los datos de cada campaña (ver data-versions.ts)
    {
      provide: DataVersions,
      useFactory: (main: DataSource, tenancy: TenancyService) => new DataVersions(main, tenancy),
      inject: [getDataSourceToken(), TenancyService],
    },
    { provide: APP_INTERCEPTOR, useClass: DataVersionInterceptor },
  ],
  exports: [TenancyService, DataVersions],
})
export class TenancyModule {}
