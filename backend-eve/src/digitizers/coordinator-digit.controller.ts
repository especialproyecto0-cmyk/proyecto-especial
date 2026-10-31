import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CoordinatorDigitService } from './coordinator-digit.service.js';
import type { DraftData } from './digitizer-sheets.service.js';

// El coordinador que digita los afiliados de sus líderes (ver CoordinatorDigitService)
@Controller('coordinator-digit')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorDigitController {
  constructor(private readonly service: CoordinatorDigitService) {}

  @Get('me')
  @Roles('coordinator')
  me(@Req() req: any) {
    return this.service.me(req.user);
  }

  @Get('leaders')
  @Roles('coordinator')
  leaders(@Req() req: any) {
    return this.service.myLeaders(req.user);
  }

  // GET /coordinator-digit/check?cedula=…&leader=…
  @Get('check')
  @Roles('coordinator')
  check(@Req() req: any, @Query('cedula') cedula: unknown, @Query('leader') leader: unknown) {
    return this.service.check(req.user, cedula, leader);
  }

  @Post('affiliates')
  @Roles('coordinator')
  add(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.service.add(req.user, body ?? {});
  }

  @Get('leaders/:cedula/drafts')
  @Roles('coordinator')
  drafts(@Req() req: any, @Param('cedula') cedula: string) {
    return this.service.myDrafts(req.user, cedula);
  }

  // GET /coordinator-digit/search?q=… — «Buscar en todo lo que enviaste» (cédula o nombre)
  @Get('search')
  @Roles('coordinator')
  search(@Req() req: any, @Query('q') q: string) {
    return this.service.searchMine(req.user, q);
  }

  // GET /coordinator-digit/returned — lo que le devolvieron para corregir, de todos sus líderes
  @Get('returned')
  @Roles('coordinator')
  returned(@Req() req: any) {
    return this.service.myReturned(req.user);
  }

  // «Lo que no entró» (si el Admin se lo deja ver)
  @Get('not-in')
  @Roles('coordinator')
  notIn(@Req() req: any) {
    return this.service.myNotIn(req.user);
  }

  @Patch('drafts/:id')
  @Roles('coordinator')
  correct(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Partial<DraftData>) {
    return this.service.correct(req.user, id, body ?? {});
  }

  @Delete('drafts/:id')
  @Roles('coordinator')
  remove(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.remove(req.user, id);
  }

  @Get('drafts/:id/photo-ticket')
  @Roles('coordinator')
  photoTicket(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.photoTicket(req.user, id);
  }

  @Post('drafts/:id/photo')
  @Roles('coordinator')
  savePhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body('photoPath') photoPath: unknown) {
    return this.service.savePhoto(req.user, id, photoPath);
  }

  @Delete('drafts/:id/photo')
  @Roles('coordinator')
  removePhoto(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.removePhoto(req.user, id);
  }

  // La foto de la persona: la suya o la de uno de sus líderes, solo si no tiene
  @Get('person-photo/:cedula/ticket')
  @Roles('coordinator')
  personPhotoTicket(@Req() req: any, @Param('cedula') cedula: string) {
    return this.service.personPhotoTicket(req.user, cedula);
  }

  // POST /coordinator-digit/person-photo/:cedula   body: { photoPath }
  @Post('person-photo/:cedula')
  @Roles('coordinator')
  savePersonPhoto(@Req() req: any, @Param('cedula') cedula: string, @Body('photoPath') photoPath: unknown) {
    return this.service.savePersonPhoto(req.user, cedula, photoPath);
  }
}

// El digitador con el permiso «Verificar»: lo que digitan sus coordinadores, uno a uno
@Controller('coordinator-verify')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorVerifyController {
  constructor(private readonly service: CoordinatorDigitService) {}

  @Get()
  @Roles('digitador')
  summary(@Req() req: any) {
    return this.service.verifySummary(req.user);
  }

  // GET /coordinator-verify/next?coordinator=…&after=…
  @Get('next')
  @Roles('digitador')
  next(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.service.nextToVerify(req.user, query ?? {});
  }

  // GET /coordinator-verify/pending?coordinator=… — todo lo que falta, de líder en líder («Uno por uno» y «Tabla»)
  @Get('pending')
  @Roles('digitador')
  pending(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.service.pendingList(req.user, query ?? {});
  }

  // GET /coordinator-verify/drafts/:id — uno por verificar (al tocarlo en la tabla)
  @Get('drafts/:id')
  @Roles('digitador')
  record(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.pendingRecord(req.user, id);
  }

  // POST /coordinator-verify/drafts/:id   body: { decision, reason?, note?, firstName?, lastName?, … }
  @Post('drafts/:id')
  @Roles('digitador')
  decide(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.service.decide(req.user, id, body ?? {});
  }

  // POST /coordinator-verify/return   body: { ids, fields, note? } — devolver para corregir (uno o varios)
  @Post('return')
  @Roles('digitador')
  returnDrafts(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.service.returnDrafts(req.user, body ?? {});
  }

  @Post('drafts/:id/undo')
  @Roles('digitador')
  undo(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.undo(req.user, id);
  }
}

// El Admin: quién digita, hasta cuándo, qué ve y quién le verifica; lo que no entró y lo que falta verificar después
@Controller('coordinator-access')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorAccessController {
  constructor(private readonly service: CoordinatorDigitService) {}

  @Get()
  @Roles('admin')
  list() {
    return this.service.accessList();
  }

  // Quién está en línea y lo de hoy (liviano: la pestaña lo pide cada 30 s)
  @Get('presence')
  @Roles('admin')
  presence() {
    return this.service.presence();
  }

  // PATCH /coordinator-access   body: { cedulas, set: { digitEnabled?, digitUntil?, showRejected?, showLeaders?, verifier? }, extendAccount? }
  @Patch()
  @Roles('admin')
  update(@Body() body: unknown) {
    return this.service.updateAccess(body);
  }

  // PATCH /coordinator-access/settings   body: { photoRequired?, alerts? }
  @Patch('settings')
  @Roles('admin')
  updateSettings(@Body() body: unknown) {
    return this.service.updateSettings(body);
  }

  // GET /coordinator-access/:cedula/activity — el calendario de actividad de un coordinador
  @Get(':cedula/activity')
  @Roles('admin')
  activity(@Param('cedula') cedula: string) {
    return this.service.activityOf(cedula);
  }

  // GET /coordinator-access/:cedula/activity/typed?day=2026-10-14&offset=0 — lo que digitó ese día
  @Get(':cedula/activity/typed')
  @Roles('admin')
  activityTyped(@Param('cedula') cedula: string, @Query('day') day: unknown, @Query('offset') offset: unknown) {
    return this.service.typedOn(cedula, day, offset);
  }

  // GET /coordinator-access/not-in?coordinator=… — para el Excel de «No entraron»
  @Get('not-in')
  @Roles('admin')
  notIn(@Query('coordinator') coordinator: unknown) {
    return this.service.notInRows(coordinator);
  }

  @Get('follow-ups')
  @Roles('admin')
  followUps() {
    return this.service.followUps();
  }

  // POST /coordinator-access/follow-ups/:id   body: { action: 'confirm' | 'remove' }
  @Post('follow-ups/:id')
  @Roles('admin')
  resolveFollowUp(@Param('id', ParseIntPipe) id: number, @Body('action') action: unknown) {
    return this.service.resolveFollowUp(id, action);
  }
}
