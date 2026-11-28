import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { NotebookService } from './notebook.service.js';
import { MeetingsService } from './meetings.service.js';
import { ContactsService } from './contacts.service.js';
import { isPersonKey } from './notebook.rules.js';
import { NotebookActors } from './notebook-actors.service.js';
import { VisorAuxService } from './visor-aux.service.js';
import { notesOf } from './notebook-actor.js';

const cedulaParam = (cedula: string) => {
  if (!isPersonKey(cedula)) throw new BadRequestException('La persona no es válida');
  return cedula;
};

// «Mi libreta»: el Visor y su Auxiliar (docs/contexto.md, puntos 36 y 60). La libreta es del Visor
// (ownerUserId); el auxiliar trabaja en la de su Visor, ve solo sus propias notas y cambia o borra
// solo lo que creó él (ver notebook-actor.ts y notebook-actors.service.ts). Nadie más tiene rutas aquí.
@Controller('notebook')
// El RolesGuard mira el permiso de cada ruta (no el de la clase): todas llevan @Roles
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotebookController {
  constructor(
    private readonly notebook: NotebookService,
    private readonly meetings: MeetingsService,
    private readonly contacts: ContactsService,
    private readonly actors: NotebookActors,
    private readonly aux: VisorAuxService,
  ) {}

  // «Para hoy»: recordatorios (hoy o atrasados) y reuniones de hoy, con los conteos de las pestañas.
  // book: de quién es la libreta y si quien mira es su auxiliar
  @Roles('viewer', 'visor_aux')
  @Get('today')
  async today(@Req() req: any) {
    const a = await this.actors.of(req);
    return { ...(await this.notebook.today(notesOf(a))), book: { ownerName: a.ownerName, aux: a.aux, me: a.name, userId: a.userId } };
  }

  // «Tus auxiliares»: solo el Visor, con el usuario y la contraseña de cada uno para pasárselos
  @Roles('viewer')
  @Get('team')
  async team(@Req() req: any) {
    const a = await this.actors.of(req);
    return this.aux.teamOf(a.owner);
  }

  // ---- Notas (el auxiliar, solo las suyas) ----

  @Roles('viewer', 'visor_aux')
  @Get('notes')
  async notes(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.notebook.notes(notesOf(await this.actors.of(req)), query);
  }

  // «Ver por persona»: cada persona una vez (con los mismos filtros)
  @Roles('viewer', 'visor_aux')
  @Get('notes/by-person')
  async notesByPerson(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.notebook.notesByPerson(notesOf(await this.actors.of(req)), query);
  }

  @Roles('viewer', 'visor_aux')
  @Post('notes')
  async createNote(@Req() req: any, @Body() body: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.notebook.createNote(notesOf(a), body, undefined, a);
  }

  @Roles('viewer', 'visor_aux')
  @Patch('notes/:id')
  async updateNote(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.notebook.updateNote(notesOf(await this.actors.of(req)), id, body);
  }

  @Roles('viewer', 'visor_aux')
  @Delete('notes/:id')
  async removeNote(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.notebook.removeNote(notesOf(await this.actors.of(req)), id);
  }

  // En la ficha: «Mis notas» y a cuáles reuniones fue (o no llegó)
  @Roles('viewer', 'visor_aux')
  @Get('person/:cedula')
  async person(@Req() req: any, @Param('cedula') cedula: string) {
    return this.notebook.personHistory(notesOf(await this.actors.of(req)), cedulaParam(cedula));
  }

  // La ficha corta (la que ve el auxiliar en vez de la ficha completa de la campaña): quién es, de
  // quién, su celular, sus reuniones de la libreta y cuántas notas suyas tiene quien mira
  @Roles('viewer', 'visor_aux')
  @Get('person/:cedula/card')
  async personCard(@Req() req: any, @Param('cedula') cedula: string) {
    const a = await this.actors.of(req);
    const key = cedulaParam(cedula);
    const [card, notes] = await Promise.all([this.meetings.card(a.owner, key), this.notebook.noteCount(notesOf(a), key)]);
    return { ...card, notes };
  }

  // Las caras de las personas que se ven en la lista: { cedulas } → { faces: [{ cedula, thumb }] }
  @Roles('viewer', 'visor_aux')
  @Post('faces')
  async faces(@Req() req: any, @Body('cedulas') cedulas: unknown) {
    // Como todas: con el Visor suspendido o eliminado, su auxiliar ya no la usa (por validar n.º 2 de la fase 4)
    await this.actors.of(req);
    return this.notebook.faces(cedulas);
  }

  // La ficha en partes: el resumen y, al abrirlos, las reuniones, las fotos, sus líderes y sus notas
  @Roles('viewer', 'visor_aux')
  @Get('person/:cedula/summary')
  async personSummary(@Req() req: any, @Param('cedula') cedula: string) {
    return this.notebook.personSummary(notesOf(await this.actors.of(req)), cedulaParam(cedula));
  }

  @Roles('viewer', 'visor_aux')
  @Get('person/:cedula/meetings')
  async personMeetings(@Req() req: any, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.notebook.personMeetings((await this.actors.of(req)).owner, cedulaParam(cedula), query);
  }

  @Roles('viewer', 'visor_aux')
  @Get('person/:cedula/photos')
  async personPhotos(@Req() req: any, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.notebook.personPhotos((await this.actors.of(req)).owner, cedulaParam(cedula), query);
  }

  @Roles('viewer', 'visor_aux')
  @Get('person/:cedula/leaders')
  async personLeaders(@Req() req: any, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.notebook.personLeaders((await this.actors.of(req)).owner, cedulaParam(cedula), query);
  }

  @Roles('viewer', 'visor_aux')
  @Get('person/:cedula/notes')
  async personNotes(@Req() req: any, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.notebook.personNotesPage(notesOf(await this.actors.of(req)), cedulaParam(cedula), query);
  }

  // ---- Reuniones (las ven los dos; el auxiliar cambia y borra solo las suyas) ----

  @Roles('viewer', 'visor_aux')
  @Get('meetings')
  async meetingsList(@Req() req: any, @Query() query: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.meetings.list(a.owner, query, undefined, a);
  }

  // Buscar a quién traer: ?kind=coordinator|person&q=
  @Roles('viewer', 'visor_aux')
  @Get('pick')
  async pick(@Req() req: any, @Query() query: Record<string, unknown>) {
    await this.actors.of(req);
    return this.meetings.pick(query);
  }

  // Cuántos quedarían en la lista con esos grupos (sin crear nada)
  @Roles('viewer', 'visor_aux')
  @Post('meetings/preview')
  async preview(@Req() req: any, @Body('groups') groups: unknown) {
    return this.meetings.preview((await this.actors.of(req)).owner, groups);
  }

  @Roles('viewer', 'visor_aux')
  @Post('meetings')
  async createMeeting(@Req() req: any, @Body() body: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.meetings.create(a.owner, body, undefined, a);
  }

  @Roles('viewer', 'visor_aux')
  @Get('meetings/:id')
  async meeting(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    const a = await this.actors.of(req);
    return this.meetings.detail(a.owner, id, a);
  }

  @Roles('viewer', 'visor_aux')
  @Patch('meetings/:id')
  async updateMeeting(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.meetings.update(a.owner, id, body, undefined, a);
  }

  @Roles('viewer', 'visor_aux')
  @Delete('meetings/:id')
  async removeMeeting(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    const a = await this.actors.of(req);
    return this.meetings.remove(a.owner, id, a);
  }

  // Pasar lista: [{ cedula, here, at }] (también lo guardado sin señal)
  @Roles('viewer', 'visor_aux')
  @Post('meetings/:id/marks')
  async mark(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('marks') marks: unknown) {
    return this.meetings.mark((await this.actors.of(req)).owner, id, marks);
  }

  // «+ Agregar» dentro de la reunión: cuántos entran con esos grupos, y agregarlos
  @Roles('viewer', 'visor_aux')
  @Post('meetings/:id/add-groups/preview')
  async addPreview(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('groups') groups: unknown) {
    return this.meetings.addPreview((await this.actors.of(req)).owner, id, groups);
  }

  @Roles('viewer', 'visor_aux')
  @Post('meetings/:id/add-groups')
  async addGroups(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('groups') groups: unknown) {
    return this.meetings.addGroups((await this.actors.of(req)).owner, id, groups);
  }

  // «Quitar este grupo»: solo los que no han llegado
  @Roles('viewer', 'visor_aux')
  @Delete('meetings/:id/groups/:cedula')
  async removeGroup(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('cedula') cedula: string) {
    const a = await this.actors.of(req);
    return this.meetings.removeGroup(a.owner, id, cedula, a);
  }

  @Roles('viewer', 'visor_aux')
  @Post('meetings/:id/attendees')
  async addPerson(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.meetings.addPerson((await this.actors.of(req)).owner, id, body);
  }

  @Roles('viewer', 'visor_aux')
  @Delete('meetings/:id/attendees/:cedula')
  async removePerson(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('cedula') cedula: string) {
    const a = await this.actors.of(req);
    return this.meetings.removePerson(a.owner, id, cedula, a);
  }

  @Roles('viewer', 'visor_aux')
  @Post('meetings/:id/guests')
  async addGuest(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    const a = await this.actors.of(req);
    const guest = await this.meetings.addGuest(a.owner, id, body);
    // Pasa solo a Contactos (ver contacts.service.ts)
    await this.contacts.syncGuests(a.owner);
    return guest;
  }

  @Roles('viewer', 'visor_aux')
  @Delete('meetings/:id/guests/:guestId')
  async removeGuest(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('guestId', ParseIntPipe) guestId: number) {
    const a = await this.actors.of(req);
    const { gone, ...done } = await this.meetings.removeGuest(a.owner, id, guestId, a);
    // Solo si de verdad se quitó de ESA reunión: antes, con el número de una invitada de otra reunión (por ejemplo,
    // una del Visor), el auxiliar le borraba ese contacto al Visor (por validar n.º 2 de la fase 4)
    if (gone) await this.contacts.guestRemoved(a.owner, guestId);
    return done;
  }

  @Roles('viewer', 'visor_aux')
  @Get('meetings/:id/photo-ticket')
  async photoTicket(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.meetings.photoTicket((await this.actors.of(req)).owner, id);
  }

  @Roles('viewer', 'visor_aux')
  @Post('meetings/:id/photos')
  async savePhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('photoPath') photoPath: unknown) {
    const a = await this.actors.of(req);
    return this.meetings.savePhoto(a.owner, id, photoPath, a);
  }

  @Roles('viewer', 'visor_aux')
  @Delete('meetings/:id/photos/:photoId')
  async removePhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('photoId', ParseIntPipe) photoId: number) {
    const a = await this.actors.of(req);
    return this.meetings.removePhoto(a.owner, id, photoId, a);
  }

  // ---- Contactos (ver contacts.service.ts y ADR 0009; los ven los dos, el auxiliar cambia solo los suyos) ----

  @Roles('viewer', 'visor_aux')
  @Get('contacts')
  async contactsList(@Req() req: any, @Query() query: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.contacts.list(a.owner, query, a);
  }

  // Si la cédula ya está en EVE (al escribirla)
  @Roles('viewer', 'visor_aux')
  @Get('contacts/check')
  async contactCheck(@Req() req: any, @Query('cedula') cedula: string) {
    await this.actors.of(req);
    return this.contacts.check(cedula);
  }

  @Roles('viewer', 'visor_aux')
  @Post('contacts')
  async createContact(@Req() req: any, @Body() body: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.contacts.create(a.owner, body, a);
  }

  // «Pasar a afiliado»: uno o varios a la vez, con un líder para todos
  @Roles('viewer', 'visor_aux')
  @Post('contacts/send')
  async sendContacts(@Req() req: any, @Body() body: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.contacts.send(a.owner, body, undefined, a);
  }

  @Roles('viewer', 'visor_aux')
  @Post('contacts/withdraw')
  async withdrawContacts(@Req() req: any, @Body() body: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.contacts.withdraw(a.owner, body, a);
  }

  @Roles('viewer', 'visor_aux')
  @Patch('contacts/:id')
  async updateContact(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    const a = await this.actors.of(req);
    return this.contacts.update(a.owner, id, body, a);
  }

  @Roles('viewer', 'visor_aux')
  @Delete('contacts/:id')
  async removeContact(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    const a = await this.actors.of(req);
    return this.contacts.remove(a.owner, id, a);
  }

  @Roles('viewer', 'visor_aux')
  @Get('contacts/:id/photo-ticket')
  async contactPhotoTicket(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    const a = await this.actors.of(req);
    return this.contacts.photoTicket(a.owner, id, a);
  }

  @Roles('viewer', 'visor_aux')
  @Post('contacts/:id/photo')
  async saveContactPhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('photoPath') photoPath: unknown) {
    const a = await this.actors.of(req);
    return this.contacts.savePhoto(a.owner, id, photoPath, a);
  }

  @Roles('viewer', 'visor_aux')
  @Delete('contacts/:id/photo')
  async removeContactPhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    const a = await this.actors.of(req);
    return this.contacts.removePhoto(a.owner, id, a);
  }
}
