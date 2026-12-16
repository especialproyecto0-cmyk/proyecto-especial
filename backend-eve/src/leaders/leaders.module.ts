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
import { AffiliatesModule } from '../affiliates/affiliates.module.js';

@Module({
  // AffiliatesModule: el rastro de eliminados (un líder nuevo vuelve a ser su propio afiliado; n.º 83)
  imports: [TenantDbModule.forFeature([Leader, Person, Coordinator, PedagogyNote, Affiliate]), AuthModule, AffiliatesModule],
  controllers: [LeadersController],
  providers: [LeadersService],
  exports: [LeadersService],
})
export class LeadersModule {}