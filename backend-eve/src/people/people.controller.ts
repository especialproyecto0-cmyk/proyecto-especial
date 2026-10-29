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

  // GET /people/cities — «Ciudades por revisar»: las escritas que no son de la lista oficial
  @Get('cities')
  @Roles('admin')
  cityReview() {
    return this.peopleService.cityReview();
  }

  // POST /people/cities/fix   body: { from: "BARANQUILLA", to: "BARRANQUILLA" | null }
  @Post('cities/fix')
  @Roles('admin')
  fixCity(@Body() body: { from?: unknown; to?: unknown }) {
    return this.peopleService.fixCity(body?.from, body?.to ?? null);
  }

  // POST /people/cities/fix-known — las que son la misma ciudad escrita distinto, todas de una vez
  @Post('cities/fix-known')
  @Roles('admin')
  fixKnownCities() {
    return this.peopleService.fixKnownCities();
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