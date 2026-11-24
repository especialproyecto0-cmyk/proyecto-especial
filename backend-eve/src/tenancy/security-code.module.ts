import { Global, Module } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { LoginAttempts } from '../auth/login-attempts.service.js';
import { SensitiveLogService } from '../sensitive-log/sensitive-log.service.js';
import { SecurityCodeService } from './security-code.service.js';
import { TenancyService } from './tenancy.service.js';

// El código de seguridad de la campaña, con un solo contador de intentos para todo lo que lo
// pide (ver security-code.service.ts). Global: lo usan el guardia de los borrados y varios servicios.
@Global()
@Module({
  providers: [
    {
      provide: SecurityCodeService,
      useFactory: (main: DataSource, tenancy: TenancyService, sensitive?: SensitiveLogService) =>
        new SecurityCodeService(tenancy, new LoginAttempts(main), sensitive),
      inject: [getDataSourceToken(), TenancyService, { token: SensitiveLogService, optional: true }],
    },
  ],
  exports: [SecurityCodeService],
})
export class SecurityCodeModule {}
