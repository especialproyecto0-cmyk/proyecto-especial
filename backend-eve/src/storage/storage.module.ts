import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { StorageController } from './storage.controller.js';
import { S3CheckService } from './s3-check.service.js';

@Module({
  imports: [AuthModule],
  controllers: [StorageController],
  providers: [S3CheckService],
})
export class StorageModule {}
