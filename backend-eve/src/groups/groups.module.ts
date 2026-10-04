import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { GroupsController } from './groups.controller.js';
import { GroupsService } from './groups.service.js';
import { Group } from './group.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TenantDbModule.forFeature([Group]), AuthModule],
  controllers: [GroupsController],
  providers: [GroupsService],
})
export class GroupsModule {}