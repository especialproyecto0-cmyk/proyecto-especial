import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Optional,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  ParseIntPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AffiliatePedagogyService } from './affiliate-pedagogy.service.js';
import { PedagogyFlagReason } from '../affiliates/affiliate.entity.js';
import { parseExcelSheet } from '../shared/parse-excel-sheet.util.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { RequireSecurityCode } from '../tenancy/security-code.guard.js';
import { AffiliateRemovalsService } from '../affiliates/affiliate-removals.service.js';

function parseRoundId(raw: string | undefined): number {
  const id = Number(raw);
  if (!raw || Number.isNaN(id)) {
    throw new BadRequestException('Falta la ronda');
  }
  return id;
}

@Controller('affiliate-pedagogy')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AffiliatePedagogyController {
  constructor(
    private readonly service: AffiliatePedagogyService,
    // Quién confirma las eliminaciones (queda en el rastro de eliminados)
    @Optional() private readonly removals?: AffiliateRemovalsService,
  ) {}

  // ---- Panel del Pedagogo ----

  @Get('my-rounds')
  @Roles('pedagogo_afiliados')
  getMyRounds(@Req() req: any) {
    return this.service.getMyRounds(req.user.personCedula);
  }

  @Get('my-leaders')
  @Roles('pedagogo_afiliados')
  getMyLeaders(@Query('roundId') roundId: string, @Req() req: any) {
    return this.service.getMyLeaders(req.user.personCedula, parseRoundId(roundId));
  }

  @Get('leaders/:leaderCedula/affiliates')
  @Roles('pedagogo_afiliados', 'admin', 'supervisor', 'viewer')
  async getAffiliatesForLeader(@Param('leaderCedula') leaderCedula: string, @Query('roundId') roundId: string, @Req() req: any) {
    const id = parseRoundId(roundId);
    if (req.user.role === 'pedagogo_afiliados') {
      await this.service.assertPedagogoCanAccessLeaderInRound(req.user.personCedula, id, leaderCedula);
    }
    return this.service.getAffiliatesForLeader(leaderCedula, id, req.user.personCedula);
  }

  @Get('affiliates/:cedula/upload-signature')
  @Roles('pedagogo_afiliados')
  getUploadSignature(@Param('cedula') cedula: string, @Query('roundId') roundId: string, @Req() req: any) {
    return this.service.getUploadSignature(cedula, parseRoundId(roundId), req.user.personCedula);
  }

  // PATCH /affiliate-pedagogy/affiliates/:cedula/photo   body: { roundId, photoPath }
  @Patch('affiliates/:cedula/photo')
  @Roles('pedagogo_afiliados')
  savePhoto(@Param('cedula') cedula: string, @Body() body: { roundId: number; photoPath: string }, @Req() req: any) {
    return this.service.savePhoto(cedula, Number(body.roundId), body.photoPath, req.user.personCedula);
  }

  // DELETE /affiliate-pedagogy/affiliates/:cedula/photo?roundId= — por si el
  // Pedagogo se equivocó de persona al tomar la foto (solo las suyas). El
  // Admin las quita desde Rondas › Quitar fotos.
  @Delete('affiliates/:cedula/photo')
  @Roles('pedagogo_afiliados')
  removePhoto(@Param('cedula') cedula: string, @Query('roundId') roundId: string, @Req() req: any) {
    return this.service.removePhoto(cedula, parseRoundId(roundId), req.user.personCedula);
  }

  @Get('affiliates/:cedula/photo-url')
  @Roles('pedagogo_afiliados', 'admin', 'supervisor', 'viewer')
  getPhotoUrl(@Param('cedula') cedula: string, @Query('roundId') roundId: string, @Req() req: any) {
    return this.service.getPhotoUrl(cedula, parseRoundId(roundId), req.user);
  }

  // PATCH /affiliate-pedagogy/affiliates/:cedula/flag   body: { roundId, reason, comment? }
  // Marca al afiliado "para eliminar" — no borra nada (ver getFlaggedAffiliates:
  // la eliminación real la hace Jorge a mano en su Excel de carga de afiliados).
  @Patch('affiliates/:cedula/flag')
  @Roles('pedagogo_afiliados')
  flagAffiliate(@Param('cedula') cedula: string, @Body() body: { roundId: number; reason: PedagogyFlagReason; comment?: string }, @Req() req: any) {
    return this.service.flagAffiliate(cedula, Number(body.roundId), req.user.personCedula, body.reason, body.comment ?? null);
  }

  // DELETE /affiliate-pedagogy/affiliates/:cedula/flag — el mismo Pedagogo deshace su marca
  @Delete('affiliates/:cedula/flag')
  @Roles('pedagogo_afiliados')
  unflagAffiliate(@Param('cedula') cedula: string, @Req() req: any) {
    return this.service.unflagAffiliate(cedula, req.user.personCedula);
  }

  // ---- Solo Admin ----

  @Get('rounds')
  @Roles('admin', 'supervisor', 'viewer')
  getRounds() {
    return this.service.getRounds();
  }

  // POST /affiliate-pedagogy/rounds   body: { name }
  @Post('rounds')
  @Roles('admin', 'supervisor')
  createRound(@Body('name') name: string) {
    return this.service.createRound(name);
  }

  // PATCH /affiliate-pedagogy/rounds/:id   body: { name } — mismo permiso que crearla
  @Patch('rounds/:id')
  @Roles('admin', 'supervisor')
  renameRound(@Param('id', ParseIntPipe) id: number, @Body('name') name: string) {
    return this.service.renameRound(id, name);
  }

  // GET /affiliate-pedagogy/rounds/:id/preview-delete — cuántas asignaciones
  // y fotos se perderían, para mostrarlo ANTES de confirmar el borrado.
  // Solo Admin (no Supervisor): es un borrado permanente, sin reconexión —
  // mismo criterio que el resto de "borrado definitivo" en la app (notas,
  // asignaciones de Pedagogía de Líderes, historial de Revisión de Fotos).
  @Get('rounds/:id/preview-delete')
  @Roles('admin')
  previewDeleteRound(@Param('id') id: string) {
    return this.service.previewDeleteRound(Number(id));
  }

  // DELETE /affiliate-pedagogy/rounds/:id   body: { specialCode } — borra la
  // ronda completa (con sus asignaciones y fotos) para poder limpiar rondas de
  // prueba o mal creadas. Solo Admin, mismo motivo de arriba, y con el código
  // de seguridad como los demás borrados en bloque.
  @Delete('rounds/:id')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar una ronda de pedagogía de afiliados')
  deleteRound(@Param('id') id: string) {
    return this.service.deleteRound(Number(id));
  }

  // GET /affiliate-pedagogy/rounds/:id/photos — cuántas fotos tiene la ronda
  // por Coordinador y Líder, para elegir a quién quitárselas.
  @Get('rounds/:id/photos')
  @Roles('admin')
  getRoundPhotoSummary(@Param('id', ParseIntPipe) id: number) {
    return this.service.getRoundPhotoSummary(id);
  }

  // GET /affiliate-pedagogy/rounds/:id/photos/:leaderCedula — las fotos de un
  // líder en la ronda, afiliado por afiliado y con quién las subió.
  @Get('rounds/:id/photos/:leaderCedula')
  @Roles('admin')
  getRoundLeaderPhotos(@Param('id', ParseIntPipe) id: number, @Param('leaderCedula') leaderCedula: string) {
    return this.service.getRoundLeaderPhotos(id, leaderCedula);
  }

  // DELETE /affiliate-pedagogy/rounds/:id/photos
  // body: { specialCode, all?: true, coordinatorCedulas?: [], leaderCedulas?: [], affiliateCedulas?: [] }
  // Quita las fotos de toda la ronda o de unos Coordinadores/Líderes/Afiliados.
  // Solo Admin, con código y respaldo antes.
  @Delete('rounds/:id/photos')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Quitar fotos de una ronda de pedagogía de afiliados')
  removeRoundPhotos(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { all?: boolean; coordinatorCedulas?: string[]; leaderCedulas?: string[]; affiliateCedulas?: string[] },
  ) {
    return this.service.removeRoundPhotos(id, body ?? {});
  }

  @Get('pedagogos')
  @Roles('admin', 'supervisor', 'viewer')
  getPedagogos() {
    return this.service.getPedagogos();
  }

  // GET /affiliate-pedagogy/pedagogos-locations — última ubicación conocida
  // de cada Pedagogo de Afiliados, para el mapa de "dónde están" del Admin.
  @Get('pedagogos-locations')
  @Roles('admin', 'supervisor', 'viewer')
  getPedagogoLocations() {
    return this.service.getPedagogoLocations();
  }

  @Get('assignments')
  @Roles('admin', 'supervisor', 'viewer')
  getAssignments(@Query('roundId') roundId: string) {
    return this.service.getAssignments(parseRoundId(roundId));
  }

  // POST /affiliate-pedagogy/assignments   body: { roundId, pedagogoCedula, leaderCedula }
  @Post('assignments')
  @Roles('admin', 'supervisor')
  assign(@Body() body: { roundId: number; pedagogoCedula: string; leaderCedula: string }) {
    return this.service.assign(Number(body.roundId), body.pedagogoCedula, body.leaderCedula);
  }

  // POST /affiliate-pedagogy/assignments/bulk   body: { roundId, pedagogoCedula, leaderCedulas: [] }
  // Para "todos los líderes de este Coordinador" de una sola vez.
  @Post('assignments/bulk')
  @Roles('admin', 'supervisor')
  bulkAssign(@Body() body: { roundId: number; pedagogoCedula: string; leaderCedulas: string[] }) {
    return this.service.bulkAssign(Number(body.roundId), body.pedagogoCedula, body.leaderCedulas ?? []);
  }

  @Delete('assignments/:id')
  @Roles('admin', 'supervisor')
  unassign(@Param('id') id: string) {
    return this.service.unassign(Number(id));
  }

  // POST /affiliate-pedagogy/assignments/bulk-remove   body: { ids: [] }
  // Quitar muchas de una vez (ej. todos los líderes de un Pedagogo en la ronda).
  @Post('assignments/bulk-remove')
  @Roles('admin', 'supervisor')
  unassignMany(@Body() body: { ids?: number[] }) {
    return this.service.unassignMany(body?.ids);
  }

  // GET /affiliate-pedagogy/progress — avance general agrupado por Coordinador
  // -> Líder -> Ronda, para revisar todo de un vistazo cuando hay muchos grupos
  @Get('progress')
  @Roles('admin', 'supervisor', 'viewer')
  getProgress() {
    return this.service.getProgress();
  }

  // GET /affiliate-pedagogy/affiliates/search?q=... — para buscar a un afiliado puntual y ver su historial
  @Get('affiliates/search')
  @Roles('admin', 'supervisor', 'viewer')
  searchAffiliates(@Query('q') q: string) {
    return this.service.searchAffiliates(q ?? '');
  }

  @Get('affiliates/:cedula/history')
  @Roles('admin', 'supervisor', 'viewer')
  getAffiliateHistory(@Param('cedula') cedula: string) {
    return this.service.getAffiliateHistory(cedula);
  }

  // GET /affiliate-pedagogy/leaders-by-neighborhood?q=...&roundId= — sugerido:
  // qué líderes conviene agrupar en un mismo Pedagogo porque sus afiliados
  // quedan en el mismo barrio (búsqueda parcial, el barrio es texto libre), y
  // quién los trabaja ya en esa ronda.
  @Get('leaders-by-neighborhood')
  @Roles('admin', 'supervisor', 'viewer')
  suggestLeadersByNeighborhood(@Query('q') q: string, @Query('roundId') roundId?: string) {
    return this.service.suggestLeadersByNeighborhood(q ?? '', roundId ? parseRoundId(roundId) : null);
  }

  // GET /affiliate-pedagogy/flagged?roundId=&leaderCedula=&coordinatorCedula=&pedagogoCedula=
  // La lista de "marcados para eliminar" — el Admin la filtra y descarga como
  // quiera; el frontend arma el Excel con estas mismas filas.
  @Get('flagged')
  @Roles('admin', 'supervisor', 'viewer')
  getFlaggedAffiliates(
    @Query('roundId') roundId?: string,
    @Query('leaderCedula') leaderCedula?: string,
    @Query('coordinatorCedula') coordinatorCedula?: string,
    @Query('pedagogoCedula') pedagogoCedula?: string,
  ) {
    return this.service.getFlaggedAffiliates({
      roundId: roundId ? Number(roundId) : undefined,
      leaderCedula: leaderCedula || undefined,
      coordinatorCedula: coordinatorCedula || undefined,
      pedagogoCedula: pedagogoCedula || undefined,
    });
  }

  // POST /affiliate-pedagogy/flagged/confirm-delete?roundId=&leaderCedula=&coordinatorCedula=&pedagogoCedula=   multipart: file
  // El Admin descarga la lista de arriba, deja en el Excel a quienes SÍ quiere
  // eliminar (y quita a quienes no) y lo vuelve a subir aquí: quien SIGUE en
  // el archivo se borra; a quien el Admin quitó del archivo no se le toca
  // nada — sigue como sugerencia pendiente. Mismos filtros que GET flagged,
  // para comparar solo contra lo que el Admin tenía filtrado cuando lo bajó.
  // Borra afiliados de verdad: pide el código de seguridad (en el encabezado
  // X-Security-Code, porque es una subida de archivo) y guarda un respaldo antes.
  @Post('flagged/confirm-delete')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Eliminar afiliados marcados (Excel de Pedagogía de Afiliados)')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async confirmDeletions(
    @UploadedFile() file: Express.Multer.File,
    @Query('roundId') roundId?: string,
    @Query('leaderCedula') leaderCedula?: string,
    @Query('coordinatorCedula') coordinatorCedula?: string,
    @Query('pedagogoCedula') pedagogoCedula?: string,
    @Req() req?: any,
  ) {
    if (!file) {
      throw new BadRequestException('Falta el archivo');
    }
    const rows = await parseExcelSheet(file.buffer);
    const cedulas = rows.map((r) => String(r.CEDULA ?? '').trim()).filter(Boolean);
    const by = (await this.removals?.whoName(req?.user)) ?? 'Admin';
    return this.service.confirmDeletions(
      {
        roundId: roundId ? Number(roundId) : undefined,
        leaderCedula: leaderCedula || undefined,
        coordinatorCedula: coordinatorCedula || undefined,
        pedagogoCedula: pedagogoCedula || undefined,
      },
      cedulas,
      by,
    );
  }

  // DELETE /affiliate-pedagogy/flagged/:cedula — quita la marca sin borrar a
  // nadie ("no, a este no lo voy a eliminar"). Solo Admin.
  @Delete('flagged/:cedula')
  @Roles('admin')
  adminClearFlag(@Param('cedula') cedula: string) {
    return this.service.adminClearFlag(cedula);
  }
}
