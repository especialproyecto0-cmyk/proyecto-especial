import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ReportFormatsService } from './report-formats.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

type AuthUser = { user: { username: string; role: string } };

// Formatos guardados de Informes: los ve quien entra a Informes; los crean y
// borran Admin y Supervisor (el Supervisor, solo los suyos).
@Controller('report-formats')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReportFormatsController {
  constructor(private readonly formats: ReportFormatsService) {}

  @Get()
  @Roles('admin', 'supervisor', 'viewer')
  findAll() {
    return this.formats.findAll();
  }

  @Post()
  @Roles('admin', 'supervisor')
  create(@Body() body: unknown, @Req() req: AuthUser) {
    return this.formats.create(body, req.user.username);
  }

  @Delete(':id')
  @Roles('admin', 'supervisor')
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: AuthUser) {
    return this.formats.remove(id, req.user);
  }
}
