import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemController } from './system.controller.js';
import { SystemService } from './system.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Group } from '../groups/group.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Affiliate, Leader, Coordinator, Group]), AuthModule],
  controllers: [SystemController],
  providers: [SystemService],
})
export class SystemModule {}