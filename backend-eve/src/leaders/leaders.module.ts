import { Module } from '@nestjs/common';
import { TenantDbModule } from '../tenancy/tenant-db.module.js';
import { LeadersController } from './leaders.controller.js';
import { LeadersService } from './leaders.service.js';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';
import { PedagogyNote } from '../pedagogy/pedagogy-note.entity.js';
import { Affiliate } from '../affiliates/affiliate.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TenantDbModule.forFeature([Leader, Person, Coordinator, PedagogyNote, Affiliate]), AuthModule],
  controllers: [LeadersController],
  providers: [LeadersService],
  exports: [LeadersService],
})
export class LeadersModule {}