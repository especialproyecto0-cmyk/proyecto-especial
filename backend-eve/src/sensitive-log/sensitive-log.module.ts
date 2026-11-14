import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PlatformSensitiveLogController, SensitiveLogController } from './sensitive-log.controller.js';
import { SensitiveLogService } from './sensitive-log.service.js';
import { SensitiveInterceptor } from './sensitive.decorator.js';

// Global: cualquier ruta se marca con @Sensitive(...) y cualquier servicio anota en el historial
// (ver ADR 0012).
@Global()
@Module({
  imports: [AuthModule],
  controllers: [SensitiveLogController, PlatformSensitiveLogController],
  providers: [SensitiveLogService, SensitiveInterceptor],
  exports: [SensitiveLogService, SensitiveInterceptor],
})
export class SensitiveLogModule {}
