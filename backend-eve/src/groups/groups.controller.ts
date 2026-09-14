import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { GroupsService } from './groups.service.js';
import { Group } from './group.entity.js';

@Controller('groups')
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get()
  findAll() {
    return this.groupsService.findAll();
  }

  @Get(':code')
  findOne(@Param('code') code: string) {
    return this.groupsService.findOne(code);
  }

  @Post()
  create(@Body() data: Partial<Group>) {
    return this.groupsService.create(data);
  }
}