import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoordinatorsController } from './coordinators.controller.js';
import { CoordinatorsService } from './coordinators.service.js';
import { Coordinator } from './coordinator.entity.js';
import { Person } from '../people/person.entity.js';

@Module({
  // Registramos AMBAS entidades porque el service necesita inyectar
  // el repositorio de Coordinator Y el de Person
  imports: [TypeOrmModule.forFeature([Coordinator, Person])],
  controllers: [CoordinatorsController],
  providers: [CoordinatorsService],
})
export class CoordinatorsModule {}