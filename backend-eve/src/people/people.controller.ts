import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { PeopleService } from './people.service.js';
import { Person } from './person.entity.js';

@Controller('people')
export class PeopleController {
  constructor(private readonly peopleService: PeopleService) {}

  // GET /people
  @Get()
  findAll() {
    return this.peopleService.findAll();
  }

  // GET /people/:cedula
  @Get(':cedula')
  findOne(@Param('cedula') cedula: string) {
    return this.peopleService.findOne(cedula);
  }

  // POST /people
  @Post()
  create(@Body() data: Partial<Person>) {
    return this.peopleService.create(data);
  }
}