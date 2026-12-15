import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { NotebookAdminService, type AdminActor } from './notebook-admin.service.js';
import { isPersonKey } from './notebook.rules.js';
import { SUPPORT_NAME } from '../shared/support-name.js';

// «Libreta del Visor» para el Admin: solo leer (no hay rutas que cambien la
// libreta del Visor). Las notas, solo con el código de seguridad (ver el servicio).
// En el registro «Quién las ha abierto» (lo ven el Visor y los Admin de la campaña) queda el usuario del Admin;
// el soporte del Super Admin queda como «Soporte de EVE», sin su usuario (hallazgos n.º 2, 36, 37 y 113).
const adminOf = (req: any): AdminActor => {
  const userId = Number(req.user?.userId);
  if (!Number.isInteger(userId) || userId <= 0) throw new BadRequestException('Usuario inválido');
  const username = String(req.user?.username || 'Admin');
  return {
    userId,
    username: req.user?.impersonatedBy ? SUPPORT_NAME : username,
    sessionId: req.user?.sessionId ? String(req.user.sessionId) : null,
  };
};

const cedulaParam = (cedula: string) => {
  if (!isPersonKey(cedula)) throw new BadRequestException('La persona no es válida');
  return cedula;
};

@Controller('notebook-admin')
// El RolesGuard mira el permiso de cada ruta (no el de la clase): todas llevan @Roles('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotebookAdminController {
  constructor(private readonly admin: NotebookAdminService) {}

  @Roles('admin')
  @Get('visors')
  visors(@Req() req: any) {
    return this.admin.visors(adminOf(req));
  }

  // «Escoger coordinador» en los filtros: ?kind=coordinator&q=
  @Roles('admin')
  @Get('pick')
  pick(@Query() query: Record<string, unknown>) {
    return this.admin.pick(query);
  }

  // En la ficha, «📷 Fotos»: las de las reuniones a las que llegó (de cualquier Visor), de a 24
  @Roles('admin')
  @Get('person/:cedula/photos')
  personPhotos(@Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.admin.personPhotos(cedulaParam(cedula), query);
  }

  // En la ficha de una persona: las reuniones de cada Visor con ella y cuántas notas tiene
  @Roles('admin')
  @Get('person/:cedula/summary')
  personSummary(@Req() req: any, @Param('cedula') cedula: string) {
    return this.admin.personSummary(adminOf(req), cedulaParam(cedula));
  }

  @Roles('admin')
  @Get(':visor/person/:cedula/meetings')
  personMeetings(@Param('visor', ParseIntPipe) visor: number, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.admin.personMeetings(visor, cedulaParam(cedula), query);
  }

  @Roles('admin')
  @Get(':visor/person/:cedula/notes')
  personNotes(@Req() req: any, @Param('visor', ParseIntPipe) visor: number, @Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.admin.personNotes(adminOf(req), visor, cedulaParam(cedula), query);
  }

  // ---- Reuniones ----

  @Roles('admin')
  @Get(':visor/meetings')
  meetings(@Param('visor', ParseIntPipe) visor: number, @Query() query: Record<string, unknown>) {
    return this.admin.meetingsList(visor, query);
  }

  @Roles('admin')
  @Get(':visor/meetings/:id')
  meeting(@Param('visor', ParseIntPipe) visor: number, @Param('id', ParseIntPipe) id: number) {
    return this.admin.meeting(visor, id);
  }

  // ---- Notas ----

  @Roles('admin')
  @Get(':visor/notes/status')
  notesStatus(@Req() req: any, @Param('visor', ParseIntPipe) visor: number) {
    return this.admin.notesStatus(adminOf(req), visor);
  }

  @Roles('admin')
  @Post(':visor/notes/open')
  openNotes(@Req() req: any, @Param('visor', ParseIntPipe) visor: number, @Body('specialCode') code: unknown) {
    return this.admin.openNotes(adminOf(req), visor, code);
  }

  @Roles('admin')
  @Post(':visor/notes/close')
  closeNotes(@Req() req: any, @Param('visor', ParseIntPipe) visor: number) {
    return this.admin.closeNotes(adminOf(req), visor);
  }

  @Roles('admin')
  @Get(':visor/notes')
  notes(@Req() req: any, @Param('visor', ParseIntPipe) visor: number, @Query() query: Record<string, unknown>) {
    return this.admin.notes(adminOf(req), visor, query);
  }

  @Roles('admin')
  @Get(':visor/notes/by-person')
  notesByPerson(@Req() req: any, @Param('visor', ParseIntPipe) visor: number, @Query() query: Record<string, unknown>) {
    return this.admin.notesByPerson(adminOf(req), visor, query);
  }
}
