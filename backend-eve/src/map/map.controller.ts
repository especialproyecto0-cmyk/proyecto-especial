import { Controller, Get, Patch, Post, Put, Param, Body, Query, Req, Res, UseGuards, BadRequestException, Optional } from '@nestjs/common';
import type { Response } from 'express';
import * as XLSX from 'xlsx';
import { MapService, COVER_MANY_MAX } from './map.service.js';
import type { UnlocatedKind } from './map.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { SensitiveLogService, userOf } from '../sensitive-log/sensitive-log.service.js';
import { exportEntry } from '../sensitive-log/sensitive-rules.js';

const DEFAULT_PAGE = 100;

// Quién usa el mapa: el personal de la campaña (Admin, Supervisor, Visor) y,
// con su alcance (ver map-scope.ts), Coordinador y Líder. Los roles de campo
// (Revisor, Pedagogos, Llamador) no: el Excel trae a todos los afiliados.
@Controller('map')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MapController {
  constructor(
    private readonly mapService: MapService,
    // El historial de lo delicado (ADR 0012): esta descarga la pueden hacer varios roles, con celulares
    @Optional() private readonly sensitive?: SensitiveLogService,
  ) {}

  // GET /map/voting-places?coordinatorCedula=&leaderCedula=
  // Devuelve los puestos con un CONTEO de afiliados, no la lista. El alcance real lo
  // decide el rol (ver map-scope.ts); los filtros solo aplican donde el rol lo permite.
  @Get('voting-places')
  @Roles('admin', 'supervisor', 'viewer', 'coordinator', 'leader')
  getMap(@Req() req: any, @Query('coordinatorCedula') coordinatorCedula?: string, @Query('leaderCedula') leaderCedula?: string) {
    return this.mapService.getMap(req.user, { coordinatorCedula, leaderCedula });
  }

  // GET /map/voting-places/empty — los colegios de la ciudad sin afiliados (en gris, para planear)
  @Get('voting-places/empty')
  @Roles('admin', 'supervisor', 'viewer', 'coordinator', 'leader')
  emptyPlaces(@Req() req: any, @Query('coordinatorCedula') coordinatorCedula?: string, @Query('leaderCedula') leaderCedula?: string) {
    return this.mapService.emptyPlaces(req.user, { coordinatorCedula, leaderCedula });
  }

  // GET /map/voting-places/:key/affiliates — la lista de un puesto, al abrir su marcador
  @Get('voting-places/:key/affiliates')
  @Roles('admin', 'supervisor', 'viewer', 'coordinator', 'leader')
  affiliatesAtPlace(
    @Req() req: any,
    @Param('key') key: string,
    @Query('coordinatorCedula') coordinatorCedula?: string,
    @Query('leaderCedula') leaderCedula?: string,
  ) {
    return this.mapService.affiliatesAtPlace(req.user, { coordinatorCedula, leaderCedula }, key);
  }

  // GET /map/unlocated/:kind?limit=&offset=   kind: noCensus | noCoordinates
  @Get('unlocated/:kind')
  @Roles('admin', 'supervisor', 'viewer', 'coordinator', 'leader')
  unlocated(
    @Req() req: any,
    @Param('kind') kind: UnlocatedKind,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('coordinatorCedula') coordinatorCedula?: string,
    @Query('leaderCedula') leaderCedula?: string,
  ) {
    return this.mapService.unlocatedAffiliates(
      req.user,
      { coordinatorCedula, leaderCedula },
      kind,
      Number(limit) || DEFAULT_PAGE,
      Number(offset) || 0,
    );
  }

  // GET /map/recent-uploads?limit=20 — las últimas fotos subidas, para el
  // panel de "Actividad en vivo" (se consulta cada pocos segundos).
  @Get('recent-uploads')
  @Roles('admin', 'supervisor', 'viewer', 'coordinator', 'leader')
  recentUploads(
    @Req() req: any,
    @Query('limit') limit?: string,
    @Query('coordinatorCedula') coordinatorCedula?: string,
    @Query('leaderCedula') leaderCedula?: string,
  ) {
    return this.mapService.getRecentPhotoUploads(req.user, { coordinatorCedula, leaderCedula }, Number(limit) || 15);
  }

  // PATCH /map/voting-places/:key/covered   body: { "covered": true }
  // «Cubierto» es de cada campaña y queda quién lo cambió y cuándo (punto 55)
  @Patch('voting-places/:key/covered')
  @Roles('admin', 'coordinator', 'supervisor')
  setCovered(@Req() req: any, @Param('key') key: string, @Body('covered') covered: unknown) {
    if (typeof covered !== 'boolean') throw new BadRequestException('covered debe ser true o false');
    return this.mapService.setCovered(req.user, key, covered);
  }

  // POST /map/voting-places/covered   body: { "keys": ["…"], "covered": true } — varios a la vez
  @Post('voting-places/covered')
  @Roles('admin', 'coordinator', 'supervisor')
  setCoveredMany(@Req() req: any, @Body('keys') keys: unknown, @Body('covered') covered: unknown) {
    if (typeof covered !== 'boolean') throw new BadRequestException('covered debe ser true o false');
    if (!Array.isArray(keys) || keys.length === 0 || !keys.every((k) => typeof k === 'string' && k.length > 0 && k.length <= 200))
      throw new BadRequestException('Escoge al menos un puesto');
    if (keys.length > COVER_MANY_MAX) throw new BadRequestException(`Se pueden marcar hasta ${COVER_MANY_MAX.toLocaleString('es-CO')} puestos a la vez`);
    return this.mapService.setCoveredMany(req.user, keys as string[], covered);
  }

  // PUT /map/voting-places/:key/note   body: { "note": "…" } — vacía, la borra
  @Put('voting-places/:key/note')
  @Roles('admin', 'coordinator', 'supervisor')
  setNote(@Req() req: any, @Param('key') key: string, @Body('note') note: unknown) {
    if (typeof note !== 'string') throw new BadRequestException('Escribe la nota del puesto');
    return this.mapService.setNote(req.user, key, note);
  }

  // GET /map/export.xlsx — una fila por afiliado con su puesto y mesa.
  // Este sí trae todo: es una descarga, no una pantalla.
  @Get('export.xlsx')
  @Roles('admin', 'supervisor', 'viewer', 'coordinator', 'leader')
  async export(
    @Req() req: any,
    @Res() res: Response,
    @Query('coordinatorCedula') coordinatorCedula?: string,
    @Query('leaderCedula') leaderCedula?: string,
    // Solo los de un puesto: «Excel del puesto» en su ficha (punto 55)
    @Query('placeKey') placeKey?: string,
  ) {
    const rows = await this.mapService.buildExportRows(req.user, { coordinatorCedula, leaderCedula }, placeKey || undefined);
    const fileName = placeKey ? 'afiliados-del-puesto.xlsx' : 'afiliados-por-puesto.xlsx';
    const entry = exportEntry({
      fileName,
      format: 'excel',
      action: 'descargar',
      rows: rows.length,
      columns: Object.keys(rows[0] ?? {}).map((c) => (c === 'Direccion' ? 'Dirección del puesto' : c)),
      screen: 'Mapa de planeación',
    });
    if (!('error' in entry)) await this.sensitive?.recordExport(entry, { user: userOf(req.user) });

    const sheet = XLSX.utils.json_to_sheet(rows);
    sheet['!cols'] = [40, 28, 16, 6, 14, 18, 18, 14, 24, 24, 12, 10].map((wch) => ({ wch }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Afiliados por puesto');
    const buffer: Buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }
}
