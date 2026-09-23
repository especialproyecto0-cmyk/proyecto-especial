import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemController } from './system.controller.js';
import { SystemService } from './system.service.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AffiliateClaimAttempt } from '../affiliates/affiliate-claim-attempt.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { Group } from '../groups/group.entity.js';
import { Person } from '../people/person.entity.js';
import { SystemSetting } from './system-setting.entity.js';
import { PedagogyNote } from '../pedagogy/pedagogy-note.entity.js';
import { PedagogyAssignment } from '../pedagogy/pedagogy-assignment.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Affiliate,
      AffiliateClaimAttempt,
      Leader,
      Coordinator,
      Group,
      Person,
      SystemSetting,
      PedagogyNote,
      PedagogyAssignment,
    ]),
    AuthModule,
  ],
  controllers: [SystemController],
  providers: [SystemService],
})
export class SystemModule {}