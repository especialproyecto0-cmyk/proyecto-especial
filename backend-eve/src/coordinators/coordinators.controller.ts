import { Controller, Get, Post, Body } from '@nestjs/common';
import { CoordinatorsService } from './coordinators.service.js';

@Controller('coordinators')
export class CoordinatorsController {
  constructor(private readonly coordinatorsService: CoordinatorsService) {}

  @Get()
  findAll() {
    return this.coordinatorsService.findAll();
  }

  @Post()
  create(@Body() data: any) {
    return this.coordinatorsService.create(data);
  }
}