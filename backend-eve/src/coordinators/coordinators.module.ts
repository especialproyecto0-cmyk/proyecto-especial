import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoordinatorsController } from './coordinators.controller.js';
import { CoordinatorsService } from './coordinators.service.js';
import { Coordinator } from './coordinator.entity.js';
import { Person } from '../people/person.entity.js';
import { Group } from '../groups/group.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Coordinator, Person, Group]), AuthModule],
  controllers: [CoordinatorsController],
  providers: [CoordinatorsService],
})
export class CoordinatorsModule {}