import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PeopleController } from './people.controller.js';
import { PeopleService } from './people.service.js';
import { Person } from './person.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Person])], // registra la entidad Person dentro de este módulo
  controllers: [PeopleController],
  providers: [PeopleService],
})
export class PeopleModule {}