import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { DigitizersService, type PersonInput } from './digitizers.service.js';
import { DigitizerSheetsService } from './digitizer-sheets.service.js';
import { parseSheetFilter } from './digitizer-sheets.rules.js';
import { RequireSecurityCode } from '../tenancy/security-code.guard.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import {
  DIGITIZER_CREATED,
  DIGITIZER_MODE,
  DIGITIZER_REACTIVATE,
  DIGITIZER_REMOVE,
  DIGITIZER_RESET,
  DIGITIZER_SUSPEND,
  MOVE_ASSIGNMENTS,
  RECOVER_ACCOUNT,
  REQUIRED_FIELDS,
  REQUIRED_FIELDS_OWN,
  serverExcel,
} from '../sensitive-log/sensitive-specs.js';
import { RemovedAccountsService } from '../users/removed-accounts.service.js';
import { UploadFile } from '../shared/upload-file.js';
import { RequiredFieldsService } from './required-fields.service.js';

// El Excel lleno de «Digitar sin internet» (a un temporal en disco; hasta 10 MB)
const EXCEL_FILE = UploadFile('file', 10);

// Cargas › Digitadores: lo maneja el Admin de la campaña (Edil o Concejal).
@Controller('digitizers')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DigitizersController {
  constructor(
    private readonly digitizers: DigitizersService,
    private readonly sheets: DigitizerSheetsService,
    private readonly removed: RemovedAccountsService,
    private readonly requiredFields_: RequiredFieldsService,
  ) {}

  // Cupo, última solicitud y el equipo (con sus asignaciones y lo que lleva cada uno)
  @Get()
  @Roles('admin')
  overview(@Req() req: any) {
    return this.digitizers.overview(req.user);
  }

  // POST /digitizers/card-dismissal   body: { key } — la × de la tarjeta de Manual (key null = deshacer)
  @Post('card-dismissal')
  @Roles('admin')
  dismissCard(@Body() body: { key?: unknown }, @Req() req: any) {
    return this.digitizers.dismissCard(req.user, body?.key);
  }

  // ---- «Campos obligatorios al digitar afiliados» (punto 86, ver required-fields.rules.ts) ----

  // Lo que está prendido (la línea plegada de la tarjeta lo muestra sin pedir el código)
  @Get('required-fields')
  @Roles('admin')
  requiredFields() {
    return this.digitizers.requiredFields();
  }

  // POST /digitizers/required-fields/open   body: { specialCode } — abrir la tarjeta para cambiarlos
  // (solo revisa el código, con su contador de intentos, y devuelve lo de ahora)
  @Post('required-fields/open')
  @Roles('admin')
  @RequireSecurityCode()
  openRequiredFields() {
    return this.digitizers.requiredFields();
  }

  // PATCH /digitizers/required-fields   body: { specialCode, coordinator?, leader?, digitizer? } (la lista completa de cada grupo)
  @Patch('required-fields')
  @Roles('admin')
  @RequireSecurityCode()
  @Sensitive(REQUIRED_FIELDS)
  updateRequiredFields(@Body() body: unknown) {
    return this.digitizers.updateRequiredFields(body);
  }

  // GET /digitizers/required-fields/people?group=&q=&offset= — «A la medida de cada persona» (punto 92):
  // cuántos hay en cada grupo y los que van a su medida, de a 50, con su nombre
  @Get('required-fields/people')
  @Roles('admin')
  async requiredFieldsPeople(@Query() query: Record<string, unknown>) {
    const [counts, page] = await Promise.all([this.requiredFields_.counts(), this.requiredFields_.people(query)]);
    return { counts, ...page };
  }

  // POST /digitizers/required-fields/people   body: { specialCode, group, cedulas (de a 1.000), fields: { campo: 'group'|'require'|'skip' } }
  // Les pone sus campos a los marcados; con todo «como todos», vuelven a lo de todos
  @Post('required-fields/people')
  @Roles('admin')
  @RequireSecurityCode()
  @Sensitive(REQUIRED_FIELDS_OWN)
  setRequiredFieldsPeople(@Body() body: unknown) {
    return this.requiredFields_.setOwn(body);
  }

  // Coordinadores y líderes para asignar
  @Get('assignable')
  @Roles('admin')
  assignable() {
    return this.digitizers.assignable();
  }

  // ---- «Eliminados»: digitadores y ayudantes eliminados (punto 49, ver docs/adr/0013) ----

  // GET /digitizers/removed?search=&limit=&offset=
  @Get('removed')
  @Roles('admin')
  removedList(@Query() query: Record<string, unknown>) {
    return this.removed.list('team', query);
  }

  // GET /digitizers/removed/similar?role=&firstName=&lastName=&helperOf= — «Ya existió»
  @Get('removed/similar')
  @Roles('admin')
  removedSimilar(@Query() query: Record<string, unknown>) {
    return this.removed.similar('team', query);
  }

  // GET /digitizers/removed/:id — qué vuelve con él (asignaciones, cupo, su coordinador)
  @Get('removed/:id')
  @Roles('admin')
  removedPreview(@Param('id', ParseIntPipe) id: number) {
    return this.removed.preview('team', id);
  }

  // POST /digitizers/removed/:id/recover   body: { accessUntil? }
  @Post('removed/:id/recover')
  @Roles('admin')
  @Sensitive(RECOVER_ACCOUNT)
  recoverRemoved(@Param('id', ParseIntPipe) id: number, @Body() body: { accessUntil?: unknown }) {
    return this.removed.recover('team', id, body ?? {});
  }

  // ---- Asignaciones en bloque (van antes de las rutas con :cedula) ----

  // POST /digitizers/assignments/remove   body: { ids } — «Quitar» (uno o los marcados)
  @Post('assignments/remove')
  @Roles('admin')
  removeAssignments(@Body('ids') ids: unknown) {
    return this.digitizers.removeAssignments(ids);
  }

  // POST /digitizers/assignments/move   body: { ids, to } — «Pasar a otro digitador» (to = su cédula)
  @Post('assignments/move')
  @Roles('admin')
  @Sensitive(MOVE_ASSIGNMENTS)
  moveAssignments(@Body() body: { ids?: unknown; to?: unknown }) {
    return this.digitizers.moveAssignments(body?.ids, body?.to);
  }

  // POST /digitizers/assignments/undo   body: el `undo` que devolvieron quitar o pasar — «Deshacer»
  @Post('assignments/undo')
  @Roles('admin')
  undoAssignments(@Body() body: unknown) {
    return this.digitizers.undoAssignments(body);
  }

  // GET /digitizers/assignments/roster — «líderes por digitador» para el Excel/PDF
  @Get('assignments/roster')
  @Roles('admin')
  assignmentRoster() {
    return this.digitizers.assignmentRoster();
  }

  // POST /digitizers/requests   body: { count, until?, reason? } — "Pedir digitadores"
  @Post('requests')
  @Roles('admin')
  createRequest(@Body() body: { count?: unknown; until?: unknown; reason?: unknown }, @Req() req: any) {
    return this.digitizers.createRequest(body ?? {}, req.user);
  }

  // ---- Modo planilla (van antes de las rutas con :cedula) ----

  // body: { mode: 'direct' | 'sheets', specialCode? } — cómo entra lo que digitan. Pasar de planilla a
  // directo pide el código de seguridad de la campaña (punto 77) y queda en el Historial.
  @Patch('mode')
  @Roles('admin')
  @Sensitive(DIGITIZER_MODE)
  setMode(@Body('mode') mode: unknown, @Body('specialCode') specialCode: unknown) {
    return this.sheets.setMode(mode, specialCode);
  }

  // body: { columns: string[] | null } — las columnas del Excel de las planillas (null = las de la carga masiva)
  @Patch('excel-columns')
  @Roles('admin')
  setExcelColumns(@Body('columns') columns: unknown) {
    return this.sheets.setColumns(columns);
  }

  // GET /digitizers/sheets/days?status=open|closed&closed=&from=&to=&who=&q=&order=
  // El resumen por día (la pantalla abre cada día aparte), cuántas hay en cada
  // pestaña y estado, y el día más viejo sin revisar. Ver parseSheetFilter.
  @Get('sheets/days')
  @Roles('admin')
  sheetDays(@Query() query: Record<string, unknown>) {
    return this.sheets.sheetDays(parseSheetFilter(query ?? {}));
  }

  // GET /digitizers/sheets?…mismos filtros…&day= — las planillas (de un día)
  @Get('sheets')
  @Roles('admin')
  listSheets(@Query() query: Record<string, unknown>) {
    return this.sheets.listSheets(parseSheetFilter(query ?? {}));
  }

  // POST /digitizers/sheets/rows   body: { ids } — sus afiliados (para el Excel y para verlos)
  @Post('sheets/rows')
  @Roles('admin')
  sheetRows(@Body('ids') ids: unknown) {
    return this.sheets.adminSheetRows(ids);
  }

  // La ventana «Integrar»: de las planillas marcadas, lo que ya se había eliminado como afiliado (punto 77)
  @Post('sheets/removed')
  @Roles('admin')
  removedToIntegrate(@Body('ids') ids: unknown, @Req() req: any) {
    return this.sheets.removedToIntegrate(ids, req.user.username);
  }

  // Integrar una planilla a la base (una por petición: la pantalla las va pasando de a una).
  // body: { letIn?: number[] } — los que ya se habían eliminado y el Admin marcó «Que entre igual»
  @Post('sheets/:id/integrate')
  @Roles('admin')
  integrate(@Param('id', ParseIntPipe) id: number, @Body('letIn') letIn: unknown, @Req() req: any) {
    return this.sheets.integrate(id, req.user.username, new Date(), letIn);
  }

  @Post('sheets/:id/discard')
  @Roles('admin')
  discard(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.sheets.discard(id, req.user.username);
  }

  // «Ya la subí por Excel»: se cierra sin tocar la base (ni cruces)
  @Post('sheets/:id/mark-uploaded')
  @Roles('admin')
  markUploaded(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.sheets.markUploaded(id, req.user.username);
  }

  // POST /digitizers   body: { firstName, lastName, scope: { affiliates, leaders, coordinators }, accessUntil? }
  // La contraseña solo se ve esta vez, como en Credenciales.
  @Post()
  @Roles('admin')
  @Sensitive(DIGITIZER_CREATED)
  create(@Body() body: { firstName?: string; lastName?: string; scope?: unknown; accessUntil?: unknown }) {
    return this.digitizers.createDigitizer(body ?? {});
  }

  // GET /digitizers/:cedula/activity — su calendario de actividad
  @Get(':cedula/activity')
  @Roles('admin')
  activity(@Param('cedula') cedula: string) {
    return this.digitizers.activityOf(cedula);
  }

  // GET /digitizers/:cedula/activity/typed?day=2026-10-14&offset=0 — lo que digitó ese día
  @Get(':cedula/activity/typed')
  @Roles('admin')
  activityTyped(@Param('cedula') cedula: string, @Query('day') day: unknown, @Query('offset') offset: unknown) {
    return this.digitizers.typedOn(cedula, day, offset);
  }

  // GET /digitizers/:cedula/activity/verified?day=…&source=3&offset=0 — lo que verificó de otra campaña ese día
  @Get(':cedula/activity/verified')
  @Roles('admin')
  activityVerified(@Param('cedula') cedula: string, @Query('day') day: unknown, @Query('source') source: unknown, @Query('offset') offset: unknown) {
    return this.digitizers.verifiedOn(cedula, day, source, offset);
  }

  // GET /digitizers/:cedula/activity/history?q=&kind=typed|verified&from=&to=&offset= — «Historial»
  @Get(':cedula/activity/history')
  @Roles('admin')
  activityHistory(@Param('cedula') cedula: string, @Query() query: Record<string, unknown>) {
    return this.digitizers.historyOf(cedula, query ?? {});
  }

  // GET /digitizers/:cedula/activity/export.xlsx?from=&to= — «Descargar» › Excel
  @Get(':cedula/activity/export.xlsx')
  @Roles('admin')
  @Sensitive(serverExcel('Lo que digitó un digitador', ['Nombre', 'Cédula'], 'Digitadores'))
  async activityExcel(@Param('cedula') cedula: string, @Query() query: Record<string, unknown>, @Res() res: Response) {
    const { buffer, fileName } = await this.digitizers.historyExcel(cedula, query ?? {});
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  }

  @Patch(':cedula')
  @Roles('admin')
  update(@Param('cedula') cedula: string, @Body() body: { firstName?: string; lastName?: string; scope?: unknown; accessUntil?: unknown }) {
    return this.digitizers.updateDigitizer(cedula, body ?? {});
  }

  @Post(':cedula/suspend')
  @Roles('admin')
  @Sensitive(DIGITIZER_SUSPEND)
  suspend(@Param('cedula') cedula: string) {
    return this.digitizers.setSuspended(cedula, true);
  }

  @Post(':cedula/reactivate')
  @Roles('admin')
  @Sensitive(DIGITIZER_REACTIVATE)
  reactivate(@Param('cedula') cedula: string) {
    return this.digitizers.setSuspended(cedula, false);
  }

  @Post(':cedula/reset-password')
  @Roles('admin')
  @Sensitive(DIGITIZER_RESET)
  resetPassword(@Param('cedula') cedula: string) {
    return this.digitizers.resetPassword(cedula);
  }

  // Quitarlo libera el cupo; lo que digitó se queda. Pide el código de
  // seguridad de la campaña (body: { specialCode }), como los borrados.
  @Delete(':cedula')
  @Roles('admin')
  @RequireSecurityCode()
  @Sensitive(DIGITIZER_REMOVE)
  remove(@Param('cedula') cedula: string) {
    return this.digitizers.removeDigitizer(cedula);
  }

  // ---- Digitar sin internet, a nombre de un digitador ----

  // Sus líderes (para bajarle la plantilla)
  @Get(':cedula/leaders')
  @Roles('admin')
  digitizerLeaders(@Param('cedula') cedula: string) {
    return this.digitizers.digitizerLeaders(cedula);
  }

  // POST /digitizers/:cedula/excel/check   archivo: file — revisar su Excel, sin guardar nada
  @Post(':cedula/excel/check')
  @Roles('admin')
  @UseInterceptors(EXCEL_FILE)
  excelCheckFor(@Param('cedula') cedula: string, @UploadedFile() file?: Express.Multer.File) {
    return this.digitizers.excelCheck({ digitizerCedula: cedula }, file);
  }

  // POST /digitizers/:cedula/excel/import   body: { rows } — subir lo revisado (queda «Digitado por» él)
  @Post(':cedula/excel/import')
  @Roles('admin')
  excelImportFor(@Param('cedula') cedula: string, @Body('rows') rows: unknown) {
    return this.digitizers.excelImport({ digitizerCedula: cedula }, rows);
  }

  // POST /digitizers/:cedula/assignments   body: { coordinatorCedulas?, leaderCedulas? }
  @Post(':cedula/assignments')
  @Roles('admin')
  assign(@Param('cedula') cedula: string, @Body() body: { coordinatorCedulas?: unknown; leaderCedulas?: unknown }) {
    return this.digitizers.assign(cedula, body?.coordinatorCedulas, body?.leaderCedulas);
  }

  @Delete('assignments/:id')
  @Roles('admin')
  unassign(@Param('id', ParseIntPipe) id: number) {
    return this.digitizers.unassign(id);
  }
}

// La pantalla del Digitador: solo lo suyo.
@Controller('digitizer')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DigitizerController {
  constructor(
    private readonly digitizers: DigitizersService,
    private readonly sheets: DigitizerSheetsService,
  ) {}

  @Get('me')
  @Roles('digitador')
  me(@Req() req: any) {
    return this.digitizers.me(req.user);
  }

  // Los líderes que le tocan (para digitar afiliados)
  @Get('leaders')
  @Roles('digitador')
  leaders(@Req() req: any) {
    return this.digitizers.myLeaders(req.user);
  }

  // Los coordinadores que le tocan (para digitar líderes)
  @Get('coordinators')
  @Roles('digitador')
  coordinators(@Req() req: any) {
    return this.digitizers.myCoordinators(req.user);
  }

  // Los grupos (para digitar coordinadores)
  @Get('groups')
  @Roles('digitador')
  groups(@Req() req: any) {
    return this.digitizers.myGroups(req.user);
  }

  @Get('leaders/:cedula/entries')
  @Roles('digitador')
  leaderEntries(@Req() req: any, @Param('cedula') cedula: string) {
    return this.digitizers.leaderEntries(req.user, cedula);
  }

  @Get('coordinators/:cedula/entries')
  @Roles('digitador')
  coordinatorEntries(@Req() req: any, @Param('cedula') cedula: string) {
    return this.digitizers.coordinatorEntries(req.user, cedula);
  }

  @Get('coordinator-entries')
  @Roles('digitador')
  myCoordinatorEntries(@Req() req: any) {
    return this.digitizers.myCoordinatorEntries(req.user);
  }

  // GET /digitizer/check?kind=affiliate|leader|coordinator&cedula=…&parent=…
  @Get('check')
  @Roles('digitador')
  check(@Req() req: any, @Query('kind') kind: string, @Query('cedula') cedula: string, @Query('parent') parent: string) {
    return this.digitizers.check(req.user, kind, cedula, parent ?? '');
  }

  // ---- Digitar sin internet: su Excel ----

  // POST /digitizer/excel/check   archivo: file — revisar el Excel lleno, sin guardar nada
  @Post('excel/check')
  @Roles('digitador')
  @UseInterceptors(EXCEL_FILE)
  excelCheck(@Req() req: any, @UploadedFile() file?: Express.Multer.File) {
    return this.digitizers.excelCheck({ me: req.user }, file);
  }

  // POST /digitizer/excel/import   body: { rows } — subir lo revisado, de a pocas filas
  @Post('excel/import')
  @Roles('digitador')
  excelImport(@Req() req: any, @Body('rows') rows: unknown) {
    return this.digitizers.excelImport({ me: req.user }, rows);
  }

  // POST /digitizer/crosses   body: { cedula, leaderCedula } — «Anotar como cruce»:
  // ya es afiliada de otro líder; queda para este en «Cruzado no ingresado»
  @Post('crosses')
  @Roles('digitador')
  recordCross(@Req() req: any, @Body() body: { cedula?: unknown; leaderCedula?: unknown }) {
    return this.digitizers.recordCross(req.user, body ?? {});
  }

  @Post('affiliates')
  @Roles('digitador')
  createAffiliate(@Req() req: any, @Body() body: PersonInput & { leaderCedula?: string }) {
    return this.digitizers.createAffiliate(req.user, body ?? {});
  }

  @Post('leaders')
  @Roles('digitador')
  createLeader(@Req() req: any, @Body() body: PersonInput & { coordinatorCedula?: string }) {
    return this.digitizers.createLeader(req.user, body ?? {});
  }

  @Post('coordinators')
  @Roles('digitador')
  createCoordinator(@Req() req: any, @Body() body: PersonInput & { groupCode?: string }) {
    return this.digitizers.createCoordinator(req.user, body ?? {});
  }

  // Corregir lo suyo
  @Patch('people/:cedula')
  @Roles('digitador')
  correct(@Req() req: any, @Param('cedula') cedula: string, @Body() body: PersonInput) {
    return this.digitizers.correct(req.user, cedula, body ?? {});
  }

  // ---- Modo planilla ----

  // Lo pendiente de un líder (lo suyo completo, lo de otros solo el nombre)
  @Get('leaders/:cedula/drafts')
  @Roles('digitador')
  leaderDrafts(@Req() req: any, @Param('cedula') cedula: string) {
    return this.digitizers.leaderDrafts(req.user, cedula);
  }

  // La foto (opcional) de uno de su planilla, mientras no se haya revisado:
  // el permiso para subirla y después guardarla (ver DigitizerSheetsService)
  @Get('drafts/:id/photo-ticket')
  @Roles('digitador')
  draftPhotoTicket(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.sheets.draftPhotoTicket(req.user.username, id);
  }

  // POST /digitizer/drafts/:id/photo   body: { photoPath }
  @Post('drafts/:id/photo')
  @Roles('digitador')
  saveDraftPhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('photoPath') photoPath: unknown) {
    return this.sheets.saveDraftPhoto(req.user.username, id, photoPath);
  }

  // La foto (opcional) de alguien que acaba de digitar, solo si no tiene (ver DigitizersService)
  @Get('person-photo/:cedula/ticket')
  @Roles('digitador')
  personPhotoTicket(@Req() req: any, @Param('cedula') cedula: string) {
    return this.digitizers.personPhotoTicket(req.user, cedula);
  }

  // POST /digitizer/person-photo/:cedula   body: { photoPath }
  @Post('person-photo/:cedula')
  @Roles('digitador')
  savePersonPhoto(@Req() req: any, @Param('cedula') cedula: string, @Body('photoPath') photoPath: unknown) {
    return this.digitizers.savePersonPhoto(req.user, cedula, photoPath);
  }

  // Corregir o borrar uno suyo mientras su planilla no se haya revisado
  @Patch('drafts/:id')
  @Roles('digitador')
  correctDraft(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: PersonInput) {
    return this.sheets.correctDraft(req.user.username, id, body ?? {});
  }

  @Delete('drafts/:id')
  @Roles('digitador')
  removeDraft(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.sheets.removeDraft(req.user.username, id);
  }

  // "Mi trabajo": sus planillas, y los afiliados de una (para su Excel)
  // ?from=2026-10-13 — desde ese día (y cuántas tiene de antes)
  @Get('sheets')
  @Roles('digitador')
  mySheets(@Req() req: any, @Query('from') from?: string) {
    return this.sheets.mySheets(req.user.username, parseSheetFilter({ from }).from);
  }

  @Get('sheets/:id/rows')
  @Roles('digitador')
  mySheetRows(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.sheets.mySheetRows(req.user.username, id);
  }
}

// Super Admin: las solicitudes de todas las campañas y el cupo de cada una.
@Controller('platform')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DigitizerRequestsController {
  constructor(
    private readonly digitizers: DigitizersService,
    private readonly sheets: DigitizerSheetsService,
  ) {}

  @Get('digitizer-requests')
  @Roles('superadmin')
  list() {
    return this.digitizers.listRequests();
  }

  // body opcional: { count } — si no viene, se aprueba lo pedido
  @Post('digitizer-requests/:id/approve')
  @Roles('superadmin')
  approve(@Param('id', ParseIntPipe) id: number, @Body('count') count?: unknown) {
    return this.digitizers.approve(id, count);
  }

  // body opcional: { note } — el motivo, lo ve el Admin
  @Post('digitizer-requests/:id/reject')
  @Roles('superadmin')
  reject(@Param('id', ParseIntPipe) id: number, @Body('note') note?: unknown) {
    return this.digitizers.reject(id, note);
  }

  @Patch('campaigns/:id/digitizer-quota')
  @Roles('superadmin')
  setQuota(@Param('id', ParseIntPipe) id: number, @Body('quota') quota: unknown) {
    return this.digitizers.setQuota(id, quota);
  }

  // body: { enabled } — si el Admin de esa campaña puede solicitar usuarios de digitación
  @Patch('campaigns/:id/digitizer-requests')
  @Roles('superadmin')
  setRequestsEnabled(@Param('id', ParseIntPipe) id: number, @Body('enabled') enabled: unknown) {
    return this.digitizers.setRequestsEnabled(id, enabled);
  }

  // body: { enabled } — si esa campaña puede usar el modo planilla
  @Patch('campaigns/:id/digitizer-sheets')
  @Roles('superadmin')
  setSheetsEnabled(@Param('id', ParseIntPipe) id: number, @Body('enabled') enabled: unknown) {
    return this.sheets.setEnabled(id, enabled);
  }

  @Get('campaigns/:id/digitizers')
  @Roles('superadmin')
  campaignDigitizers(@Param('id', ParseIntPipe) id: number) {
    return this.digitizers.campaignDigitizers(id);
  }

  @Post('campaigns/:id/digitizers/:cedula/suspend')
  @Roles('superadmin')
  suspend(@Param('id', ParseIntPipe) id: number, @Param('cedula') cedula: string) {
    return this.digitizers.platformSetSuspended(id, cedula, true);
  }

  @Post('campaigns/:id/digitizers/:cedula/reactivate')
  @Roles('superadmin')
  reactivate(@Param('id', ParseIntPipe) id: number, @Param('cedula') cedula: string) {
    return this.digitizers.platformSetSuspended(id, cedula, false);
  }

  @Delete('campaigns/:id/digitizers/:cedula')
  @Roles('superadmin')
  remove(@Param('id', ParseIntPipe) id: number, @Param('cedula') cedula: string) {
    return this.digitizers.platformRemove(id, cedula);
  }
}
