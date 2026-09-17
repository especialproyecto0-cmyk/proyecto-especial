import { Controller, Get, Patch, Param, Body, Query, Req, Res, UseGuards, BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import * as XLSX from 'xlsx';
import { MapService } from './map.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('map')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MapController {
  constructor(private readonly mapService: MapService) {}

  // GET /map/voting-places?coordinatorCedula=&leaderCedula=
  // El alcance real lo decide el rol (ver map-scope.ts); los filtros solo aplican donde el rol lo permite.
  @Get('voting-places')
  getMap(@Req() req: any, @Query('coordinatorCedula') coordinatorCedula?: string, @Query('leaderCedula') leaderCedula?: string) {
    return this.mapService.getMap(req.user, { coordinatorCedula, leaderCedula });
  }

  // PATCH /map/voting-places/:key/covered   body: { "covered": true }
  @Patch('voting-places/:key/covered')
  @Roles('admin', 'coordinator')
  setCovered(@Param('key') key: string, @Body('covered') covered: unknown) {
    if (typeof covered !== 'boolean') throw new BadRequestException('covered debe ser true o false');
    return this.mapService.setCovered(key, covered);
  }

  // GET /map/export.xlsx — una fila por afiliado con su puesto y mesa
  @Get('export.xlsx')
  async export(
    @Req() req: any,
    @Res() res: Response,
    @Query('coordinatorCedula') coordinatorCedula?: string,
    @Query('leaderCedula') leaderCedula?: string,
  ) {
    const map = await this.mapService.getMap(req.user, { coordinatorCedula, leaderCedula });
    const rows = this.mapService.buildExportRows(map);

    const sheet = XLSX.utils.json_to_sheet(rows);
    sheet['!cols'] = [40, 28, 16, 6, 14, 18, 18, 14, 24, 24, 12, 10].map((wch) => ({ wch }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Afiliados por puesto');
    const buffer: Buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="afiliados-por-puesto.xlsx"');
    res.send(buffer);
  }
}
