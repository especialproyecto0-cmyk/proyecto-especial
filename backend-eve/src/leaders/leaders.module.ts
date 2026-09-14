import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LeadersController } from './leaders.controller.js';
import { LeadersService } from './leaders.service.js';
import { Leader } from './leader.entity.js';
import { Person } from '../people/person.entity.js';
import { Coordinator } from '../coordinators/coordinator.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Leader, Person, Coordinator])],
  controllers: [LeadersController],
  providers: [LeadersService],
})
export class LeadersModule {}