import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards } from '@nestjs/common';
import { GroupsService } from './groups.service.js';
import { Group } from './group.entity.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('groups')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get()
  @Roles('admin', 'coordinator', 'supervisor', 'viewer')
  findAll() {
    return this.groupsService.findAll();
  }

  @Get(':code')
  @Roles('admin', 'coordinator', 'supervisor', 'viewer')
  findOne(@Param('code') code: string) {
    return this.groupsService.findOne(code);
  }

  @Post()
  @Roles('admin')
  create(@Body() data: Partial<Group>) {
    return this.groupsService.create(data);
  }

  @Patch(':code')
  @Roles('admin', 'supervisor')
  update(@Param('code') code: string, @Body() data: { name?: string }) {
    return this.groupsService.update(code, data);
  }

  @Delete(':code')
  @Roles('admin', 'supervisor')
  remove(@Param('code') code: string) {
    return this.groupsService.remove(code);
  }
}