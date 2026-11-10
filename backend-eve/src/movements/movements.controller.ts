import { Controller, Get, Param, ParseIntPipe, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { MovementsService } from './movements.service.js';

// «Movimientos» de cada campaña: solo el Super Admin (ver ADR 0010).
@Controller('platform/campaigns/:id/movements')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MovementsController {
  constructor(private readonly movements: MovementsService) {}

  // GET /platform/campaigns/:id/movements/month?month=2026-11 — el calendario del mes
  @Get('month')
  @Roles('superadmin')
  month(@Param('id', ParseIntPipe) id: number, @Query('month') month?: string) {
    return this.movements.month(id, month);
  }

  // GET /platform/campaigns/:id/movements/day?day=2026-11-10 — lo de un día
  @Get('day')
  @Roles('superadmin')
  day(@Param('id', ParseIntPipe) id: number, @Query('day') day?: string) {
    return this.movements.day(id, day);
  }

  // GET /platform/campaigns/:id/movements/totals?from=&to= — cuántos había cada día (la gráfica)
  @Get('totals')
  @Roles('superadmin')
  totals(@Param('id', ParseIntPipe) id: number, @Query() query: Record<string, unknown>) {
    return this.movements.totals(id, query ?? {});
  }

  // GET /platform/campaigns/:id/movements/export.xlsx?from=&to= — el Excel
  @Get('export.xlsx')
  @Roles('superadmin')
  async excel(@Param('id', ParseIntPipe) id: number, @Query() query: Record<string, unknown>, @Res() res: Response) {
    const { buffer, fileName } = await this.movements.excel(id, query ?? {});
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }
}
