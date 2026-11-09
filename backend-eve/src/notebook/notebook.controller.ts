import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { NotebookService } from './notebook.service.js';
import { MeetingsService } from './meetings.service.js';
import { NotebookAdminService } from './notebook-admin.service.js';
import { isPersonKey } from './notebook.rules.js';

// «Mi libreta»: solo el Visor, y cada uno ve solo lo suyo (ownerUserId)
const ownerOf = (req: any): number => {
  const id = Number(req.user?.userId);
  if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Usuario inválido');
  return id;
};

const cedulaParam = (cedula: string) => {
  if (!isPersonKey(cedula)) throw new BadRequestException('La persona no es válida');
  return cedula;
};

@Controller('notebook')
// El RolesGuard mira el permiso de cada ruta (no el de la clase): todas llevan @Roles('viewer')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotebookController {
  constructor(
    private readonly notebook: NotebookService,
    private readonly meetings: MeetingsService,
    private readonly access: NotebookAdminService,
  ) {}

  // «Para hoy»: recordatorios (hoy o atrasados) y reuniones de hoy, con los conteos de las pestañas
  @Roles('viewer')
  @Get('today')
  today(@Req() req: any) {
    return this.notebook.today(ownerOf(req));
  }

  // «El Admin abrió tus notas»: cuántas veces sin ver y las últimas 20; «Entendido»
  @Roles('viewer')
  @Get('note-access')
  noteAccess(@Req() req: any) {
    return this.access.myAccess(ownerOf(req));
  }

  @Roles('viewer')
  @Post('note-access/seen')
  noteAccessSeen(@Req() req: any) {
    return this.access.markSeen(ownerOf(req));
  }

  // ---- Notas ----

  @Roles('viewer')
  @Get('notes')
  notes(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.notebook.notes(ownerOf(req), query);
  }

  // «Ver por persona»: cada persona una vez (con los mismos filtros)
  @Roles('viewer')
  @Get('notes/by-person')
  notesByPerson(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.notebook.notesByPerson(ownerOf(req), query);
  }

  @Roles('viewer')
  @Post('notes')
  createNote(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.notebook.createNote(ownerOf(req), body);
  }

  @Roles('viewer')
  @Patch('notes/:id')
  updateNote(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.notebook.updateNote(ownerOf(req), id, body);
  }

  @Roles('viewer')
  @Delete('notes/:id')
  removeNote(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.notebook.removeNote(ownerOf(req), id);
  }

  // En la ficha: «Mis notas» y a cuáles reuniones fue (o no llegó)
  @Roles('viewer')
  @Get('person/:cedula')
  person(@Req() req: any, @Param('cedula') cedula: string) {
    return this.notebook.personHistory(ownerOf(req), cedulaParam(cedula));
  }

  // Las caras de las personas que se ven en la lista: { cedulas } → { faces: [{ cedula, thumb }] }
  @Roles('viewer')
  @Post('faces')
  faces(@Body('cedulas') cedulas: unknown) {
    return this.notebook.faces(cedulas);
  }

  // La ficha en partes: el resumen y, al abrirlos, las reuniones, las fotos, sus líderes y sus notas
  @Roles('viewer')
  @Get('person/:cedula/summary')
  personSummary(@Req() req: any, @Param('cedula') cedula: string) {
    return this.notebook.personSummary(ownerOf(req), cedulaParam(cedula));
  }

  @Roles('viewer')
  @Get('person/:cedula/meetings')
  personMeetings(@Req() req: any, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.notebook.personMeetings(ownerOf(req), cedulaParam(cedula), query);
  }

  @Roles('viewer')
  @Get('person/:cedula/photos')
  personPhotos(@Req() req: any, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.notebook.personPhotos(ownerOf(req), cedulaParam(cedula), query);
  }

  @Roles('viewer')
  @Get('person/:cedula/leaders')
  personLeaders(@Req() req: any, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.notebook.personLeaders(ownerOf(req), cedulaParam(cedula), query);
  }

  @Roles('viewer')
  @Get('person/:cedula/notes')
  personNotes(@Req() req: any, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.notebook.personNotesPage(ownerOf(req), cedulaParam(cedula), query);
  }

  // ---- Reuniones ----

  @Roles('viewer')
  @Get('meetings')
  meetingsList(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.meetings.list(ownerOf(req), query);
  }

  // Buscar a quién traer: ?kind=coordinator|person&q=
  @Roles('viewer')
  @Get('pick')
  pick(@Query() query: Record<string, unknown>) {
    return this.meetings.pick(query);
  }

  // Cuántos quedarían en la lista con esos grupos (sin crear nada)
  @Roles('viewer')
  @Post('meetings/preview')
  preview(@Req() req: any, @Body('groups') groups: unknown) {
    return this.meetings.preview(ownerOf(req), groups);
  }

  @Roles('viewer')
  @Post('meetings')
  createMeeting(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.meetings.create(ownerOf(req), body);
  }

  @Roles('viewer')
  @Get('meetings/:id')
  meeting(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.meetings.detail(ownerOf(req), id);
  }

  @Roles('viewer')
  @Patch('meetings/:id')
  updateMeeting(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.meetings.update(ownerOf(req), id, body);
  }

  @Roles('viewer')
  @Delete('meetings/:id')
  removeMeeting(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.meetings.remove(ownerOf(req), id);
  }

  // Pasar lista: [{ cedula, here, at }] (también lo guardado sin señal)
  @Roles('viewer')
  @Post('meetings/:id/marks')
  mark(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('marks') marks: unknown) {
    return this.meetings.mark(ownerOf(req), id, marks);
  }

  // «+ Agregar» dentro de la reunión: cuántos entran con esos grupos, y agregarlos
  @Roles('viewer')
  @Post('meetings/:id/add-groups/preview')
  addPreview(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('groups') groups: unknown) {
    return this.meetings.addPreview(ownerOf(req), id, groups);
  }

  @Roles('viewer')
  @Post('meetings/:id/add-groups')
  addGroups(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('groups') groups: unknown) {
    return this.meetings.addGroups(ownerOf(req), id, groups);
  }

  // «Quitar este grupo»: solo los que no han llegado
  @Roles('viewer')
  @Delete('meetings/:id/groups/:cedula')
  removeGroup(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('cedula') cedula: string) {
    return this.meetings.removeGroup(ownerOf(req), id, cedula);
  }

  @Roles('viewer')
  @Post('meetings/:id/attendees')
  addPerson(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.meetings.addPerson(ownerOf(req), id, body);
  }

  @Roles('viewer')
  @Delete('meetings/:id/attendees/:cedula')
  removePerson(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('cedula') cedula: string) {
    return this.meetings.removePerson(ownerOf(req), id, cedula);
  }

  @Roles('viewer')
  @Post('meetings/:id/guests')
  addGuest(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.meetings.addGuest(ownerOf(req), id, body);
  }

  @Roles('viewer')
  @Delete('meetings/:id/guests/:guestId')
  removeGuest(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('guestId', ParseIntPipe) guestId: number) {
    return this.meetings.removeGuest(ownerOf(req), id, guestId);
  }

  @Roles('viewer')
  @Get('meetings/:id/photo-ticket')
  photoTicket(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.meetings.photoTicket(ownerOf(req), id);
  }

  @Roles('viewer')
  @Post('meetings/:id/photos')
  savePhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('photoPath') photoPath: unknown) {
    return this.meetings.savePhoto(ownerOf(req), id, photoPath);
  }

  @Roles('viewer')
  @Delete('meetings/:id/photos/:photoId')
  removePhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('photoId', ParseIntPipe) photoId: number) {
    return this.meetings.removePhoto(ownerOf(req), id, photoId);
  }
}
