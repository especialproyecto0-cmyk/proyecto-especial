import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BackupsController } from './backups.controller.js';
import { BackupsService } from './backups.service.js';
import { BackupBeforeInterceptor } from './backup-before.interceptor.js';
import { PersonRestoreService } from './person-restore.service.js';

// Global: cualquier módulo puede marcar una ruta con @BackupBefore(...) o
// pedir un respaldo (Plataforma, al eliminar o integrar campañas).
@Global()
@Module({
  imports: [AuthModule],
  controllers: [BackupsController],
  providers: [BackupsService, BackupBeforeInterceptor, PersonRestoreService],
  exports: [BackupsService, BackupBeforeInterceptor],
})
export class BackupsModule {}
