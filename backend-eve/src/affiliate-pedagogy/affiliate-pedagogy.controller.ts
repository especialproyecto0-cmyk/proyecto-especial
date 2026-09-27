import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, UseGuards, BadRequestException } from '@nestjs/common';
import { AffiliatePedagogyService } from './affiliate-pedagogy.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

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
  constructor(private readonly service: AffiliatePedagogyService) {}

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
  @Roles('pedagogo_afiliados', 'admin', 'supervisor')
  async getAffiliatesForLeader(@Param('leaderCedula') leaderCedula: string, @Query('roundId') roundId: string, @Req() req: any) {
    const id = parseRoundId(roundId);
    if (req.user.role === 'pedagogo_afiliados') {
      await this.service.assertPedagogoCanAccessLeaderInRound(req.user.personCedula, id, leaderCedula);
    }
    return this.service.getAffiliatesForLeader(leaderCedula, id);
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

  @Get('affiliates/:cedula/photo-url')
  @Roles('pedagogo_afiliados', 'admin', 'supervisor')
  getPhotoUrl(@Param('cedula') cedula: string, @Query('roundId') roundId: string, @Req() req: any) {
    return this.service.getPhotoUrl(cedula, parseRoundId(roundId), req.user);
  }

  // ---- Solo Admin ----

  @Get('rounds')
  @Roles('admin', 'supervisor')
  getRounds() {
    return this.service.getRounds();
  }

  // POST /affiliate-pedagogy/rounds   body: { name }
  @Post('rounds')
  @Roles('admin', 'supervisor')
  createRound(@Body('name') name: string) {
    return this.service.createRound(name);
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

  // DELETE /affiliate-pedagogy/rounds/:id — borra la ronda completa (con sus
  // asignaciones y fotos) para poder limpiar rondas de prueba o mal creadas.
  // Solo Admin, mismo motivo de arriba.
  @Delete('rounds/:id')
  @Roles('admin')
  deleteRound(@Param('id') id: string) {
    return this.service.deleteRound(Number(id));
  }

  @Get('pedagogos')
  @Roles('admin', 'supervisor')
  getPedagogos() {
    return this.service.getPedagogos();
  }

  @Get('assignments')
  @Roles('admin', 'supervisor')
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

  // GET /affiliate-pedagogy/progress — avance general agrupado por Coordinador
  // -> Líder -> Ronda, para revisar todo de un vistazo cuando hay muchos grupos
  @Get('progress')
  @Roles('admin', 'supervisor')
  getProgress() {
    return this.service.getProgress();
  }

  // GET /affiliate-pedagogy/affiliates/search?q=... — para buscar a un afiliado puntual y ver su historial
  @Get('affiliates/search')
  @Roles('admin', 'supervisor')
  searchAffiliates(@Query('q') q: string) {
    return this.service.searchAffiliates(q ?? '');
  }

  @Get('affiliates/:cedula/history')
  @Roles('admin', 'supervisor')
  getAffiliateHistory(@Param('cedula') cedula: string) {
    return this.service.getAffiliateHistory(cedula);
  }

  // GET /affiliate-pedagogy/leaders-by-neighborhood?q=... — sugerido: qué
  // líderes conviene agrupar en un mismo Pedagogo porque sus afiliados quedan
  // en el mismo barrio (búsqueda parcial, el barrio es texto libre)
  @Get('leaders-by-neighborhood')
  @Roles('admin', 'supervisor')
  suggestLeadersByNeighborhood(@Query('q') q: string) {
    return this.service.suggestLeadersByNeighborhood(q ?? '');
  }
}
