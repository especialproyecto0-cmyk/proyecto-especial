import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, UseGuards, BadRequestException, ParseIntPipe } from '@nestjs/common';
import { PedagogyService, PedagogyPhotoType } from './pedagogy.service.js';
import { PedagogyStatus } from '../leaders/leader.entity.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { RequireSecurityCode } from '../tenancy/security-code.guard.js';

function parsePhotoType(type: string): PedagogyPhotoType {
  if (type !== 'leader' && type !== 'house') {
    throw new BadRequestException('El tipo de foto debe ser "leader" o "house"');
  }
  return type;
}

@Controller('pedagogy')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PedagogyController {
  constructor(private readonly pedagogyService: PedagogyService) {}

  // GET /pedagogy/my-leaders — el propio panel de campo del Pedagogo
  @Get('my-leaders')
  @Roles('pedagogo')
  async getMyLeaders(@Req() req: any) {
    await this.pedagogyService.assertVisitsTab(req.user.userId);
    return this.pedagogyService.getMyLeaders(req.user.personCedula);
  }

  // El pedagogo solo con el historial abierto en Configuración («Los Pedagogos ven el historial de visitas»)
  @Get('leaders/:cedula/notes')
  @Roles('pedagogo', 'admin', 'supervisor', 'viewer')
  async getNotes(@Param('cedula') cedula: string, @Req() req: any) {
    if (req.user.role === 'pedagogo') {
      await this.pedagogyService.assertVisitsTab(req.user.userId);
      await this.pedagogyService.assertPedagogoCanAccessLeader(req.user.personCedula, cedula);
      await this.pedagogyService.assertHistoryOpen();
    }
    return this.pedagogyService.getNotesForLeader(cedula);
  }

  // GET /pedagogy/leaders/:cedula/my-visits — cuántas veces lo visitó este pedagogo y la última (sin lo anotado)
  @Get('leaders/:cedula/my-visits')
  @Roles('pedagogo')
  async myVisits(@Param('cedula') cedula: string, @Req() req: any) {
    await this.pedagogyService.assertVisitsTab(req.user.userId);
    await this.pedagogyService.assertPedagogoCanAccessLeader(req.user.personCedula, cedula);
    return this.pedagogyService.myVisits(req.user.personCedula, cedula);
  }

  // POST /pedagogy/notes   body: { leaderCedula, status, hasPublicity?, addressCorrect?, suggestedAddress?, suggestedNeighborhood?, addressUnknown?, phoneCorrect?, suggestedPhone?, phoneUnknown?, notes? }
  @Post('notes')
  @Roles('pedagogo')
  async createNote(
    @Body()
    body: {
      leaderCedula: string;
      status: PedagogyStatus;
      hasPublicity?: boolean;
      addressCorrect?: boolean;
      suggestedAddress?: string;
      suggestedNeighborhood?: string;
      addressUnknown?: boolean;
      phoneCorrect?: boolean;
      suggestedPhone?: string;
      phoneUnknown?: boolean;
      notes?: string;
    },
    @Req() req: any,
  ) {
    await this.pedagogyService.assertVisitsTab(req.user.userId);
    return this.pedagogyService.createNote(req.user.personCedula, {
      leaderCedula: body.leaderCedula,
      status: body.status,
      hasPublicity: body.hasPublicity ?? null,
      addressCorrect: body.addressCorrect ?? null,
      suggestedAddress: body.suggestedAddress ?? null,
      suggestedNeighborhood: body.suggestedNeighborhood ?? null,
      addressUnknown: body.addressUnknown === true,
      phoneCorrect: body.phoneCorrect ?? null,
      suggestedPhone: body.suggestedPhone ?? null,
      phoneUnknown: body.phoneUnknown === true,
      notes: body.notes ?? null,
    });
  }

  // GET /pedagogy/corrections/pending — para Admin: correcciones sugeridas sin aplicar
  @Get('corrections/pending')
  @Roles('admin')
  getPendingCorrections() {
    return this.pedagogyService.getPendingCorrections();
  }

  // POST /pedagogy/corrections/:noteId/resolve   body: { field?: 'address' | 'phone' }
  // "Ya lo resolví" de un "no vive aquí" (address, el de siempre) o de un "no sé el número" (phone)
  @Post('corrections/:noteId/resolve')
  @Roles('admin')
  resolveUnknown(@Param('noteId', ParseIntPipe) noteId: number, @Body() body: { field?: string }) {
    return this.pedagogyService.resolveUnknown(noteId, body?.field === 'phone' ? 'phone' : 'address');
  }

  // POST /pedagogy/corrections/apply   body: { items: [{ noteId, field: 'address'|'phone' }] }
  @Post('corrections/apply')
  @Roles('admin')
  applyCorrections(@Body() body: { items: Array<{ noteId: number; field: 'address' | 'phone' }> }) {
    return this.pedagogyService.applyCorrections(body.items ?? []);
  }

  // GET /pedagogy/notes/:id/upload-signature?type=leader|house
  @Get('notes/:id/upload-signature')
  @Roles('pedagogo')
  async getUploadSignature(@Param('id') id: string, @Query('type') type: string, @Req() req: any) {
    await this.pedagogyService.assertVisitsTab(req.user.userId);
    return this.pedagogyService.getUploadSignature(Number(id), parsePhotoType(type), req.user.personCedula);
  }

  // PATCH /pedagogy/notes/:id/photo   body: { type: 'leader'|'house', photoPath }
  @Patch('notes/:id/photo')
  @Roles('pedagogo')
  async savePhoto(@Param('id') id: string, @Body() body: { type: string; photoPath: string }, @Req() req: any) {
    await this.pedagogyService.assertVisitsTab(req.user.userId);
    return this.pedagogyService.savePhoto(Number(id), parsePhotoType(body.type), body.photoPath, req.user.personCedula);
  }

  // GET /pedagogy/notes/:id/photo-url?type=leader|house
  @Get('notes/:id/photo-url')
  @Roles('pedagogo', 'admin', 'supervisor', 'viewer')
  getPhotoUrl(@Param('id') id: string, @Query('type') type: string, @Req() req: any) {
    return this.pedagogyService.getPhotoUrl(Number(id), parsePhotoType(type), req.user);
  }

  // ---- Solo Admin ----

  @Get('flagged')
  @Roles('admin', 'supervisor', 'viewer')
  getFlagged() {
    return this.pedagogyService.getFlagged();
  }

  @Get('revisit')
  @Roles('admin', 'supervisor', 'viewer')
  getRevisit() {
    return this.pedagogyService.getRevisit();
  }

  // GET /pedagogy/visits?mode=latest|all — todas las visitas con su relación
  // completa (por defecto, la última de cada líder).
  @Get('visits')
  @Roles('admin', 'supervisor', 'viewer')
  getVisits(@Query('mode') mode?: string) {
    return this.pedagogyService.getVisits(mode === 'all' ? 'all' : 'latest');
  }

  @Get('pedagogos')
  @Roles('admin', 'supervisor', 'viewer')
  getPedagogos() {
    return this.pedagogyService.getPedagogos();
  }

  @Get('assignments')
  @Roles('admin', 'supervisor', 'viewer')
  getAssignments() {
    return this.pedagogyService.getAssignments();
  }

  // GET /pedagogy/assignments/roster — una fila por cada líder que le tocó a
  // cada Pedagogo, con el contacto de su Coordinador — para el botón
  // "Descargar Excel/PDF" del tab de Asignaciones.
  @Get('assignments/roster')
  @Roles('admin', 'supervisor', 'viewer')
  getPedagogoLeaderRoster() {
    return this.pedagogyService.getPedagogoLeaderRoster();
  }

  // POST /pedagogy/assignments   body: { pedagogoCedula, coordinatorCedula }
  @Post('assignments')
  @Roles('admin', 'supervisor')
  assign(@Body() body: { pedagogoCedula: string; coordinatorCedula: string }) {
    return this.pedagogyService.assign(body.pedagogoCedula, body.coordinatorCedula);
  }

  @Delete('assignments/:id')
  @Roles('admin', 'supervisor')
  unassign(@Param('id') id: string) {
    return this.pedagogyService.unassign(Number(id));
  }

  // POST /pedagogy/assignments/bulk   body: { pedagogoCedula, coordinatorCedulas: [], leaderCedulas: [] }
  // Coordinadores completos y líderes sueltos a un Pedagogo, de una vez.
  @Post('assignments/bulk')
  @Roles('admin', 'supervisor')
  assignBulk(@Body() body: { pedagogoCedula: string; coordinatorCedulas?: string[]; leaderCedulas?: string[] }) {
    return this.pedagogyService.assignBulk(body?.pedagogoCedula, body?.coordinatorCedulas, body?.leaderCedulas);
  }

  // POST /pedagogy/assignments/bulk-remove   body: { coordinatorAssignmentIds: [], leaderAssignmentIds: [] }
  // Quitar muchas asignaciones de una vez (las marcadas en pantalla).
  @Post('assignments/bulk-remove')
  @Roles('admin', 'supervisor')
  removeBulk(@Body() body: { coordinatorAssignmentIds?: number[]; leaderAssignmentIds?: number[] }) {
    return this.pedagogyService.removeBulk(body?.coordinatorAssignmentIds, body?.leaderAssignmentIds);
  }

  // Líderes sueltos (de cualquier Coordinador), además de Coordinadores completos.
  @Get('leader-assignments')
  @Roles('admin', 'supervisor', 'viewer')
  getLeaderAssignments() {
    return this.pedagogyService.getLeaderAssignments();
  }

  // GET /pedagogy/leaders-by-neighborhood?q= — "Sugerido": líderes de un
  // barrio (búsqueda parcial) y qué Pedagogo los ve ya, para asignarlos juntos.
  @Get('leaders-by-neighborhood')
  @Roles('admin', 'supervisor', 'viewer')
  leadersByNeighborhood(@Query('q') q?: string) {
    return this.pedagogyService.leadersByNeighborhood(q ?? '');
  }

  // POST /pedagogy/leader-assignments   body: { pedagogoCedula, leaderCedulas: [] }
  @Post('leader-assignments')
  @Roles('admin', 'supervisor')
  assignLeaders(@Body() body: { pedagogoCedula: string; leaderCedulas: string[] }) {
    return this.pedagogyService.assignLeaders(body.pedagogoCedula, body.leaderCedulas);
  }

  @Delete('leader-assignments/:id')
  @Roles('admin', 'supervisor')
  unassignLeader(@Param('id', ParseIntPipe) id: number) {
    return this.pedagogyService.unassignLeader(id);
  }

  // GET /pedagogy/assignments/preview-delete?coordinatorCedula= — cuántas
  // asignaciones se borrarían: TODAS, o solo las de un Coordinador puntual
  // (sin el query param). Sobreviven a "Borrar TODO"; esto sí las borra de verdad.
  @Get('assignments/preview-delete')
  @Roles('admin')
  previewDeleteAssignments(@Query('coordinatorCedula') coordinatorCedula?: string) {
    return this.pedagogyService.previewDeleteAssignments(coordinatorCedula || undefined);
  }

  // DELETE /pedagogy/assignments?coordinatorCedula=
  @Delete('assignments')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar asignaciones de pedagogía')
  deleteAssignments(@Query('coordinatorCedula') coordinatorCedula?: string) {
    return this.pedagogyService.deleteAssignments(coordinatorCedula || undefined);
  }

  // GET /pedagogy/leaders/:cedula/notes/preview-delete — cuántas notas se
  // borrarían, para mostrarlo ANTES de confirmar (ver Configuración)
  @Get('leaders/:cedula/notes/preview-delete')
  @Roles('admin')
  previewDeleteNotes(@Param('cedula') cedula: string) {
    return this.pedagogyService.previewDeleteNotes(cedula);
  }

  // DELETE /pedagogy/leaders/:cedula/notes — borra TODAS las notas de ese líder
  @Delete('leaders/:cedula/notes')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar las notas de pedagogía de un líder')
  deleteNotes(@Param('cedula') cedula: string) {
    return this.pedagogyService.deleteNotesForLeader(cedula);
  }

  // GET /pedagogy/coordinators/:cedula/notes/preview-delete — cuántas notas se
  // borrarían de TODOS los líderes de ese Coordinador
  @Get('coordinators/:cedula/notes/preview-delete')
  @Roles('admin')
  previewDeleteNotesForCoordinator(@Param('cedula') cedula: string) {
    return this.pedagogyService.previewDeleteNotesForCoordinator(cedula);
  }

  // DELETE /pedagogy/coordinators/:cedula/notes
  @Delete('coordinators/:cedula/notes')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar las notas de pedagogía de un coordinador')
  deleteNotesForCoordinator(@Param('cedula') cedula: string) {
    return this.pedagogyService.deleteNotesForCoordinator(cedula);
  }

  // GET /pedagogy/notes/preview-delete-all — cuántas notas se borrarían en
  // total, de TODOS los líderes (ver Configuración)
  @Get('notes/preview-delete-all')
  @Roles('admin')
  previewDeleteAllNotes() {
    return this.pedagogyService.previewDeleteAllNotes();
  }

  // DELETE /pedagogy/notes — borra TODAS las notas de Pedagogía de TODOS los líderes
  @Delete('notes')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar todas las notas de pedagogía')
  deleteAllNotes() {
    return this.pedagogyService.deleteAllNotes();
  }

  // GET /pedagogy/pedagogos-locations — última ubicación conocida de cada
  // Pedagogo, para el mapa de "dónde están" del Admin
  @Get('pedagogos-locations')
  @Roles('admin', 'supervisor', 'viewer')
  getPedagogoLocations() {
    return this.pedagogyService.getPedagogoLocations();
  }

  // GET /pedagogy/leaders-locations?coordinatorCedulas=aaa,bbb — todos los
  // Líderes con dirección geocodificada, para que el Admin también pueda ver
  // el mismo mapa de líderes que ve el Pedagogo (no solo dónde están los
  // Pedagogos). Sin coordinatorCedulas, trae de todos los Coordinadores.
  @Get('leaders-locations')
  @Roles('admin', 'supervisor', 'viewer')
  getLeadersLocations(@Query('coordinatorCedulas') coordinatorCedulas?: string) {
    return this.pedagogyService.getLeadersLocations(parseCoordinatorCedulas(coordinatorCedulas));
  }

  // GET /pedagogy/geocode-status?coordinatorCedulas=aaa,bbb — cuántos Líderes
  // con dirección ya tienen coordenadas, para mostrar progreso mientras corre
  // la geocodificación. Sin coordinatorCedulas, cuenta sobre todos los líderes.
  // PATCH /pedagogy/leaders/:cedula/home   body: { lat, lng } — «Poner en el mapa» la casa de un líder (punto 81)
  @Patch('leaders/:cedula/home')
  @Roles('admin')
  setLeaderHome(@Param('cedula') cedula: string, @Body() body: { lat?: unknown; lng?: unknown }) {
    return this.pedagogyService.setLeaderHome(cedula, body ?? {});
  }

  @Get('geocode-status')
  @Roles('admin', 'supervisor', 'viewer')
  getGeocodeStatus(@Query('coordinatorCedulas') coordinatorCedulas?: string) {
    return this.pedagogyService.getGeocodeStatus(parseCoordinatorCedulas(coordinatorCedulas));
  }

  // POST /pedagogy/geocode-leaders — arranca en segundo plano la
  // geocodificación de los Líderes con dirección que aún no se han intentado.
  // body: { coordinatorCedulas?: string[] } — para acotar a uno o varios
  // Coordinadores en vez de correr sobre todos los líderes.
  @Post('geocode-leaders')
  @Roles('admin', 'supervisor')
  startGeocoding(@Body() body: { coordinatorCedulas?: string[] }) {
    return this.pedagogyService.startGeocodingLeaders(body?.coordinatorCedulas);
  }

  // POST /pedagogy/geocode-retry-failed — limpia el intento fallido de los
  // líderes que no lograron ubicarse (útil cuando la falla fue nuestra, ej.
  // la clave de Google mal configurada, no la dirección en sí), para que el
  // próximo "geocode-leaders" los vuelva a tomar.
  @Post('geocode-retry-failed')
  @Roles('admin', 'supervisor')
  retryFailedGeocoding(@Body() body: { coordinatorCedulas?: string[] }) {
    return this.pedagogyService.retryFailedGeocodes(body?.coordinatorCedulas);
  }
}

function parseCoordinatorCedulas(raw?: string): string[] | undefined {
  if (!raw) return undefined;
  return raw
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
}
