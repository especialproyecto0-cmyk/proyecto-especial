import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { S3CheckService } from './s3-check.service.js';

// Amazon S3: por ahora solo la prueba de conexión (Super Admin › Respaldos).
@Controller('platform/storage')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StorageController {
  constructor(private readonly s3Check: S3CheckService) {}

  // POST /platform/storage/s3-check — variables y los dos buckets, desde el servidor
  @Post('s3-check')
  @Roles('superadmin')
  serverCheck() {
    return this.s3Check.serverCheck();
  }

  // POST /platform/storage/s3-check/browser-ticket — permiso para subir una imagen de prueba
  @Post('s3-check/browser-ticket')
  @Roles('superadmin')
  browserTicket() {
    return this.s3Check.browserTicket();
  }

  // POST /platform/storage/s3-check/browser-verify   body: { key }
  @Post('s3-check/browser-verify')
  @Roles('superadmin')
  browserVerify(@Body('key') key: string) {
    return this.s3Check.browserVerify(key);
  }
}
