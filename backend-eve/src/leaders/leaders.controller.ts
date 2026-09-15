import { Controller, Get, Post, Body, Param, UseGuards, Req, ForbiddenException } from '@nestjs/common';
import { LeadersService } from './leaders.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('leaders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LeadersController {
    constructor(private readonly leadersService: LeadersService) { }

    @Get()
    @Roles('admin')
    findAll() {
        return this.leadersService.findAll();
    }

    @Get('by-coordinator/:coordinatorCedula')
    @Roles('admin', 'coordinator')
    findByCoordinator(@Param('coordinatorCedula') coordinatorCedula: string, @Req() req: any) {
        const { role, personCedula } = req.user;

        // Un Coordinador solo puede ver SUS PROPIOS líderes
        if (role === 'coordinator' && personCedula !== coordinatorCedula) {
            throw new ForbiddenException('No puedes ver los líderes de otro coordinador');
        }

        return this.leadersService.findByCoordinator(coordinatorCedula);
    }

    @Post()
    @Roles('admin')
    create(@Body() data: any) {
        return this.leadersService.create(data);
    }
}