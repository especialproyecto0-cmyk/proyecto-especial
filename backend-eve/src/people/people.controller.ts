import { Controller, Get, Post, Body, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { PeopleService } from './people.service.js';
import { Person } from './person.entity.js';

// Antes estas rutas no pedían iniciar sesión: cualquiera con la dirección del
// servidor podía bajar todas las personas. Ahora solo el Admin de la campaña.
@Controller('people')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PeopleController {
  constructor(private readonly peopleService: PeopleService) {}

  // GET /people
  @Get()
  @Roles('admin')
  findAll() {
    return this.peopleService.findAll();
  }

  // GET /people/:cedula
  @Get(':cedula')
  @Roles('admin')
  findOne(@Param('cedula') cedula: string) {
    return this.peopleService.findOne(cedula);
  }

  // POST /people
  @Post()
  @Roles('admin')
  create(@Body() data: Partial<Person>) {
    return this.peopleService.create(data);
  }
}