import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { LeadersService } from './leaders.service.js';

@Controller('leaders')
export class LeadersController {
    constructor(private readonly leadersService: LeadersService) { }

    @Get()
    findAll() {
        return this.leadersService.findAll();
    }

    // GET /leaders/by-coordinator/9998887771
    @Get('by-coordinator/:coordinatorCedula')
    findByCoordinator(@Param('coordinatorCedula') coordinatorCedula: string) {
        return this.leadersService.findByCoordinator(coordinatorCedula);
    }

    @Post()
    create(@Body() data: any) {
        return this.leadersService.create(data);
    }
}