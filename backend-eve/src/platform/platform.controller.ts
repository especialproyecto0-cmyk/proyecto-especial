import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { PlatformService } from './platform.service.js';
import { CampaignOpsService } from './campaign-ops.service.js';
import { CensusSwitchService } from './census-switch.service.js';
import type { CampaignUpdate, CreateCampaignInput } from './platform.service.js';
import { describeDevice } from '../auth/session-device.js';
import { clientConnection } from '../auth/client-connection.js';
import { publicBase } from '../tenancy/look.js';

// Rutas solo del Super Admin.
@Controller('platform')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformController {
  constructor(
    private readonly platformService: PlatformService,
    private readonly campaignOps: CampaignOpsService,
    private readonly censusSwitch: CensusSwitchService,
  ) {}

  @Get('campaigns')
  @Roles('superadmin')
  listCampaigns() {
    return this.platformService.listCampaigns();
  }

  @Post('campaigns')
  @Roles('superadmin')
  createCampaign(@Body() body: CreateCampaignInput) {
    return this.platformService.createCampaign(body);
  }

  @Patch('campaigns/:id')
  @Roles('superadmin')
  updateCampaign(@Param('id', ParseIntPipe) id: number, @Body() body: CampaignUpdate) {
    return this.platformService.updateCampaign(id, body);
  }

  // El modo discreto de toda la app (ver docs/adr/0015): uno solo, para todas las campañas
  @Get('discreet-mode')
  @Roles('superadmin')
  discreetMode() {
    return this.platformService.discreetMode();
  }

  // PATCH /platform/discreet-mode   body: { discreet?, discreetName?, bare?, phrase?, color?, background? } —
  // nombre vacío = «Registro»; la frase, el color y el fondo son del punto 94
  @Patch('discreet-mode')
  @Roles('superadmin')
  setDiscreetMode(@Body() body: { discreet?: unknown; discreetName?: unknown; bare?: unknown; phrase?: unknown; color?: unknown; background?: unknown }) {
    return this.platformService.setDiscreetMode(body ?? {});
  }

  // Palabras neutras para la gente de calle (punto 94, docs/adr/0023): aparte del modo discreto
  @Get('neutral-words')
  @Roles('superadmin')
  neutralWords() {
    return this.platformService.neutralWords();
  }

  // PATCH /platform/neutral-words   body: { on?, words?: { leader: 'promotor', … }, roles?: ['coordinator', …] }
  @Patch('neutral-words')
  @Roles('superadmin')
  setNeutralWords(@Body() body: { on?: unknown; words?: unknown; roles?: unknown }) {
    return this.platformService.setNeutralWords(body ?? {});
  }

  // PUT /platform/discreet-mode/icon   body: { id, color, images: { 64, 180, 192, 512, maskable } } (PNG en
  // base64, ver look.ts) — el ícono que ve la gente (punto 63)
  @Put('discreet-mode/icon')
  @Roles('superadmin')
  setDiscreetIcon(@Body() body: { id?: unknown; color?: unknown; images?: unknown }, @Req() req: { headers: Record<string, unknown>; protocol?: string }) {
    const base = publicBase(req.headers['x-forwarded-proto'] ?? req.protocol, req.headers['x-forwarded-host'] ?? req.headers.host);
    return this.platformService.setDiscreetIcon(body ?? {}, base);
  }

  // DELETE /platform/discreet-mode/icon — volver al ícono de siempre
  @Delete('discreet-mode/icon')
  @Roles('superadmin')
  resetDiscreetIcon() {
    return this.platformService.resetDiscreetIcon();
  }

  // La dirección neutra del modo discreto (ver docs/adr/0011), una para toda la plataforma
  @Get('neutral-address')
  @Roles('superadmin')
  neutralAddress() {
    return this.platformService.neutralAddress();
  }

  // PATCH /platform/neutral-address   body: { neutralHost } — vacío = ninguna
  @Patch('neutral-address')
  @Roles('superadmin')
  setNeutralAddress(@Body('neutralHost') neutralHost: unknown) {
    return this.platformService.setNeutralAddress(neutralHost);
  }

  // DELETE /platform/campaigns/:id   body: { confirmName } — para siempre
  @Delete('campaigns/:id')
  @Roles('superadmin')
  deleteCampaign(@Param('id', ParseIntPipe) id: number, @Body('confirmName') confirmName: string, @Req() req: { user: { username: string } }) {
    return this.platformService.deleteCampaign(id, confirmName, req.user.username);
  }

  @Post('campaigns/:id/reset-admin-password')
  @Roles('superadmin')
  resetCampaignAdminPassword(@Param('id', ParseIntPipe) id: number) {
    return this.platformService.resetCampaignAdminPassword(id);
  }

  // Censo nacional: subir archivos, reimportar y registros a mano siguen en
  // /census/* (ahora solo para el Super Admin); aquí, lo que es de todas.
  @Get('census/cross-stats')
  @Roles('superadmin')
  censusCrossStats() {
    return this.censusSwitch.crossStats();
  }

  // Quitarle el cruce con el censo a una campaña, o devolvérselo (punto 67, ADR 0018).
  // POST …/off arranca y responde de una vez (sigue sola, por partes); GET …/off, cómo va.
  // POST …/on se lo devuelve y la cruza.
  @Post('census/campaigns/:id/off')
  @Roles('superadmin')
  censusOff(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.censusSwitch.turnOff(id, { username: req.user.username, device: describeDevice(req.headers?.['user-agent']) });
  }

  @Get('census/campaigns/:id/off')
  @Roles('superadmin')
  censusOffStatus(@Param('id', ParseIntPipe) id: number) {
    return this.censusSwitch.status(id);
  }

  @Post('census/campaigns/:id/on')
  @Roles('superadmin')
  censusOn(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.censusSwitch.turnOn(id, { username: req.user.username, device: describeDevice(req.headers?.['user-agent']) });
  }

  @Post('census/cross-all')
  @Roles('superadmin')
  crossAllCampaigns() {
    return this.platformService.crossAllCampaigns();
  }

  // Cruzar el censo solo con UNA campaña (ej. la que acaba de cargar afiliados)
  @Post('census/cross/:id')
  @Roles('superadmin')
  crossCampaign(@Param('id', ParseIntPipe) id: number) {
    return this.platformService.crossCampaign(id);
  }

  // ---- Entre campañas: cruzar e integrar ----

  @Get('compare/matrix')
  @Roles('superadmin')
  overlapMatrix() {
    return this.campaignOps.overlapMatrix();
  }

  // GET /platform/compare/campaigns — las campañas con cuántas personas tiene
  // cada una, sin la tabla de traslape (Cruzar › «Con una lista de cédulas»)
  @Get('compare/campaigns')
  @Roles('superadmin')
  campaignsWithTotals() {
    return this.campaignOps.campaignsWithTotals();
  }

  // GET /platform/compare?a=1&b=2  (opcional: &scopeA=coordinator:123&scopeB=leader:456)
  @Get('compare')
  @Roles('superadmin')
  compare(
    @Query('a', ParseIntPipe) a: number,
    @Query('b', ParseIntPipe) b: number,
    @Query('scopeA') scopeA?: string,
    @Query('scopeB') scopeB?: string,
  ) {
    return this.campaignOps.compare(a, b, scopeA, scopeB);
  }

  // POST /platform/compare/list  { cedulas: ['123', …], campaignIds?: [1, 3] } — sin campaignIds, todas
  @Post('compare/list')
  @Roles('superadmin')
  crossList(@Body() body: { cedulas?: unknown; campaignIds?: unknown }) {
    return this.campaignOps.crossList(body?.cedulas, body?.campaignIds);
  }

  // Grupos, coordinadores y líderes de una campaña (para elegir en Cruzar e Integrar).
  @Get('campaigns/:id/structure')
  @Roles('superadmin')
  structure(@Param('id', ParseIntPipe) id: number) {
    return this.campaignOps.structure(id);
  }

  // GET /platform/campaigns/:id/people?q=  — buscar personas de su estructura
  @Get('campaigns/:id/people')
  @Roles('superadmin')
  searchPeople(@Param('id', ParseIntPipe) id: number, @Query('q') q?: string) {
    return this.campaignOps.searchPeople(id, q ?? '');
  }

  // GET /platform/campaigns/:id/tree — grupos › coordinadores › líderes (con cuántos afiliados), para Integrar específico
  @Get('campaigns/:id/tree')
  @Roles('superadmin')
  tree(@Param('id', ParseIntPipe) id: number) {
    return this.campaignOps.tree(id);
  }

  // GET /platform/campaigns/:id/leaders/:cedula/affiliates — al abrir un líder en ese árbol
  @Get('campaigns/:id/leaders/:cedula/affiliates')
  @Roles('superadmin')
  leaderAffiliates(@Param('id', ParseIntPipe) id: number, @Param('cedula') cedula: string) {
    return this.campaignOps.leaderAffiliates(id, cedula);
  }

  // POST /platform/campaigns/:id/locate  { cedulas } — dónde está cada cédula pegada (no escribe nada)
  @Post('campaigns/:id/locate')
  @Roles('superadmin')
  locate(@Param('id', ParseIntPipe) id: number, @Body() body: { cedulas?: unknown }) {
    return this.campaignOps.locate(id, body?.cedulas);
  }

  // POST /platform/integrate/preview  { sourceId, destinationId } — no escribe nada
  @Post('integrate/preview')
  @Roles('superadmin')
  previewIntegration(@Body() body: { sourceId: number; destinationId: number }) {
    return this.campaignOps.previewIntegration(Number(body.sourceId), Number(body.destinationId));
  }

  @Post('integrate')
  @Roles('superadmin')
  integrate(@Body() body: { sourceId: number; destinationId: number }, @Req() req: { user: { username: string } }) {
    return this.campaignOps.integrate(Number(body.sourceId), Number(body.destinationId), req.user.username);
  }

  // POST /platform/integrate/start  { sourceId, destinationId } — integrar como trabajo del servidor:
  // responde enseguida y sigue sola (ver GET /platform/integrate/jobs)
  @Post('integrate/start')
  @Roles('superadmin')
  startIntegration(@Body() body: { sourceId: number; destinationId: number }, @Req() req: { user: { username: string } }) {
    return this.campaignOps.startIntegration(Number(body.sourceId), Number(body.destinationId), req.user.username);
  }

  // GET /platform/integrate/jobs — las integraciones en curso o de las últimas 24 horas, con cómo van
  @Get('integrate/jobs')
  @Roles('superadmin')
  integrationJobs() {
    return this.campaignOps.integrationJobs();
  }

  // Integrar específico — { sourceId, destinationId, coordinators: [{cedula, group}], leaders: [{cedula, coordinator}],
  //   affiliates: [{cedula, leader}], exclude: [cédulas], bring: [cédulas] } (ver selected-integration.ts)
  @Post('integrate/selected/preview')
  @Roles('superadmin')
  previewSelected(@Body() body: Record<string, unknown>) {
    return this.campaignOps.previewSelected(body);
  }

  @Post('integrate/selected')
  @Roles('superadmin')
  integrateSelected(@Body() body: Record<string, unknown>, @Req() req: { user: { username: string } }) {
    return this.campaignOps.integrateSelected(body, req.user.username);
  }

  // Verificación en dos pasos del Admin (punto 48)
  // PATCH /platform/campaigns/:id/admin-two-factor   body: { on, code } — apagarla pide el código
  @Patch('campaigns/:id/admin-two-factor')
  @Roles('superadmin')
  setAdminTwoFactor(@Param('id', ParseIntPipe) id: number, @Body() body: { on?: unknown; code?: unknown }, @Req() req: any) {
    return this.platformService.setAdminTwoFactor(id, body?.on, body?.code, { username: req.user.username, device: describeDevice(req.headers?.['user-agent']) }, clientConnection(req));
  }

  // POST /platform/campaigns/:id/admins/:userId/two-factor/reset   body: { code } — quitársela (perdió el celular)
  @Post('campaigns/:id/admins/:userId/two-factor/reset')
  @Roles('superadmin')
  resetAdminTwoFactor(@Param('id', ParseIntPipe) id: number, @Param('userId', ParseIntPipe) userId: number, @Body() body: { code?: unknown }, @Req() req: any) {
    return this.platformService.resetAdminTwoFactor(id, userId, body?.code, { username: req.user.username, device: describeDevice(req.headers?.['user-agent']) }, clientConnection(req));
  }

  @Post('campaigns/:id/enter')
  @Roles('superadmin')
  enterCampaign(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.platformService.enterCampaign(id, req.user.username, describeDevice(req.headers?.['user-agent']), req.user.sessionId);
  }
}
