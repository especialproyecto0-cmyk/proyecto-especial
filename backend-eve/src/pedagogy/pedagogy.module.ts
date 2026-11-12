import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { PedagogyController } from './pedagogy.controller.js';
import { PedagogyService } from './pedagogy.service.js';
import { PedagogyNote } from './pedagogy-note.entity.js';
import { PedagogyAssignment } from './pedagogy-assignment.entity.js';
import { PedagogyLeaderAssignment } from './pedagogy-leader-assignment.entity.js';
import { Leader } from '../leaders/leader.entity.js';
import { User } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';
import { AuthModule } from '../auth/auth.module.js';
import { SystemSetting } from '../system/system-setting.entity.js';

@Module({
  imports: [TenantDbModule.forFeature([PedagogyNote, PedagogyAssignment, PedagogyLeaderAssignment, Leader, User, Person, SystemSetting]), AuthModule],
  controllers: [PedagogyController],
  providers: [PedagogyService],
})
export class PedagogyModule {}
