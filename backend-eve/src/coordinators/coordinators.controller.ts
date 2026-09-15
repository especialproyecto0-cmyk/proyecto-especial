import { Controller, Get, Post, Body, UseGuards } from '@nestjs/common';
import { CoordinatorsService } from './coordinators.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('coordinators')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorsController {
  constructor(private readonly coordinatorsService: CoordinatorsService) {}

  @Get()
  @Roles('admin')
  findAll() {
    return this.coordinatorsService.findAll();
  }

  @Post()
  @Roles('admin')
  create(@Body() data: any) {
    return this.coordinatorsService.create(data);
  }
}