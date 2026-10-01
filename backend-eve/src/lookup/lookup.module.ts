import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LookupController } from './lookup.controller.js';
import { LookupService } from './lookup.service.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Person, Coordinator, Leader, Affiliate]), AuthModule],
  controllers: [LookupController],
  providers: [LookupService],
})
export class LookupModule {}
