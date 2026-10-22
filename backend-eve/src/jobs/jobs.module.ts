import { Global, Module } from '@nestjs/common';
import { PlatformJobs } from './platform-jobs.service.js';

// Global: el censo, Transporte y Pedagogía anotan sus corridas largas aquí.
@Global()
@Module({
  providers: [PlatformJobs],
  exports: [PlatformJobs],
})
export class JobsModule {}
