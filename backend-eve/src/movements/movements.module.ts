import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MovementsController } from './movements.controller.js';
import { MovementsService } from './movements.service.js';
import { RecordUploadInterceptor } from './record-upload.interceptor.js';

// Global: cualquier servicio anota lo suyo (cargas, borrados, lo uno por uno, integraciones).
@Global()
@Module({
  imports: [AuthModule],
  controllers: [MovementsController],
  providers: [MovementsService, RecordUploadInterceptor],
  exports: [MovementsService, RecordUploadInterceptor],
})
export class MovementsModule {}
