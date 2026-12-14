import { Controller, Delete, Get, Patch, Post, Body, Param, Req, UseGuards } from '@nestjs/common';
import { SystemService, type SettingsPatch } from './system.service.js';
import { addedMunicipalities, officialMunicipality } from '../shared/municipalities.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { RequireSecurityCode } from '../tenancy/security-code.guard.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { SETTINGS } from '../sensitive-log/sensitive-specs.js';

@Controller('system')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SystemController {
  constructor(private readonly systemService: SystemService) {}

  // DELETE /system/wipe-all   body: { specialCode: "189220" }
  @Delete('wipe-all')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar TODO')
  wipeAll(@Body('specialCode') specialCode: string) {
    return this.systemService.wipeAll(specialCode);
  }

  // GET /system/wipe-coordinator/:cedula/preview — cuánto se borraría, antes de confirmar
  @Get('wipe-coordinator/:cedula/preview')
  @Roles('admin')
  previewCoordinatorWipe(@Param('cedula') cedula: string) {
    return this.systemService.previewCoordinatorWipe(cedula);
  }

  // DELETE /system/wipe-coordinator/:cedula   body: { specialCode: "189220" }
  @Delete('wipe-coordinator/:cedula')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar un coordinador con su estructura')
  wipeCoordinator(@Param('cedula') cedula: string, @Body('specialCode') specialCode: string) {
    return this.systemService.wipeCoordinator(cedula, specialCode);
  }

  // GET /system/wipe-leader/:cedula/preview — cuánto se borraría, antes de confirmar
  @Get('wipe-leader/:cedula/preview')
  @Roles('admin')
  previewLeaderWipe(@Param('cedula') cedula: string) {
    return this.systemService.previewLeaderWipe(cedula);
  }

  // DELETE /system/wipe-leader/:cedula   body: { specialCode: "189220" }
  @Delete('wipe-leader/:cedula')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar un líder con sus afiliados')
  wipeLeader(@Param('cedula') cedula: string, @Body('specialCode') specialCode: string) {
    return this.systemService.wipeLeader(cedula, specialCode);
  }

  // POST /system/wipe-affiliates-by-cedulas/preview   body: { cedulas: [...] }
  @Post('wipe-affiliates-by-cedulas/preview')
  @Roles('admin')
  previewWipeAffiliatesByCedulas(@Body('cedulas') cedulas: string[]) {
    return this.systemService.previewWipeAffiliatesByCedulas(cedulas ?? []);
  }

  // DELETE /system/wipe-affiliates-by-cedulas   body: { cedulas: [...], specialCode: "189220" }
  @Delete('wipe-affiliates-by-cedulas')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar afiliados por lista de cédulas')
  // body: { cedulas, specialCode, reason?, note? } — el motivo (opcional) queda en el rastro de eliminados
  async wipeAffiliatesByCedulas(@Body() body: { cedulas: string[]; specialCode: string; reason?: unknown; note?: unknown }, @Req() req?: any) {
    return this.systemService.wipeAffiliatesByCedulas(body.cedulas ?? [], body.specialCode, {
      ...this.systemService.removalReason(body.reason, body.note),
      byName: await this.systemService.removalBy(req?.user),
    });
  }

  // POST /system/wipe-leaders-by-cedulas/preview   body: { cedulas: [...] }
  @Post('wipe-leaders-by-cedulas/preview')
  @Roles('admin')
  previewWipeLeadersByCedulas(@Body('cedulas') cedulas: string[]) {
    return this.systemService.previewWipeLeadersByCedulas(cedulas ?? []);
  }

  // DELETE /system/wipe-leaders-by-cedulas   body: { cedulas: [...], specialCode: "189220" }
  @Delete('wipe-leaders-by-cedulas')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar líderes por lista de cédulas')
  wipeLeadersByCedulas(@Body() body: { cedulas: string[]; specialCode: string }) {
    return this.systemService.wipeLeadersByCedulas(body.cedulas ?? [], body.specialCode);
  }

  // GET /system/orphaned-persons/preview-delete — cuántas Personas
  // geocodificadas quedaron sin usar (sobrevivieron a un borrado a
  // propósito, pero nunca se volvieron a subir), antes de purgarlas para siempre.
  @Get('orphaned-persons/preview-delete')
  @Roles('admin')
  previewPurgeOrphanedGeocodedPersons() {
    return this.systemService.previewPurgeOrphanedGeocodedPersons();
  }

  // DELETE /system/orphaned-persons   body: { specialCode } — borra para siempre esas Personas huérfanas.
  @Delete('orphaned-persons')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar personas sin uso')
  purgeOrphanedGeocodedPersons() {
    return this.systemService.purgeOrphanedGeocodedPersons();
  }

  // GET /system/settings — interruptores globales. Pedagogo y Pedagogo de
  // Afiliados también pueden leerlos (no solo Admin): necesitan saber
  // requireLocation para decidir si les toca pedir permiso de ubicación antes
  // de dejarlos entrar a su panel (ver LocationGate.jsx en el frontend).
  @Get('settings')
  @Roles('admin', 'pedagogo', 'pedagogo_afiliados')
  getSettings() {
    return this.systemService.getSettings();
  }

  // GET /system/cities — para escoger la ciudad de una persona: el municipio
  // de la campaña («Municipio que ven los líderes», sale de primero) y las
  // ciudades que agregó el Super Admin (la lista oficial viene en la app)
  @Get('cities')
  @Roles('admin', 'supervisor', 'digitador', 'coordinator', 'ayudante', 'leader')
  async cities() {
    const campaign = officialMunicipality((await this.systemService.getSettings()).leadersMunicipality) ?? null;
    return { campaign, added: addedMunicipalities() };
  }

  // GET /system/settings/municipalities — dónde votan los afiliados según el
  // censo, para elegir el municipio que ven los Líderes
  @Get('settings/municipalities')
  @Roles('admin')
  affiliateMunicipalities() {
    return this.systemService.affiliateMunicipalities();
  }

  // PATCH /system/settings   body: { hideNotFoundFromLeaders?: boolean, leadersOnlyNameAndCedula?: boolean, requireLocation?: boolean, leadersMunicipality?: string | null, pedagogosSeeHistory?: boolean, bigDownloadAlert?: number }
  @Patch('settings')
  @Roles('admin')
  @Sensitive(SETTINGS)
  updateSettings(@Body() body: SettingsPatch) {
    return this.systemService.updateSettings(body ?? {});
  }
}