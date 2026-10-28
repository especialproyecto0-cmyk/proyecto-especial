import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  ParseIntPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { CallsService } from './calls.service.js';
import { CallAssignmentsService } from './call-assignments.service.js';
import { parseCallingPageQuery } from './calling-page.js';
import type { CallResult } from './call-log.entity.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { parseExcelSheet } from '../shared/parse-excel-sheet.util.js';

// Un Llamador solo trabaja con lo que le asignaron; el Admin, con todo.
const scopeOf = (req: any): string | null => (req.user?.role === 'llamador' ? req.user.personCedula : null);

@Controller('calls')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CallsController {
  constructor(
    private readonly callsService: CallsService,
    private readonly assignmentsService: CallAssignmentsService,
  ) {}

  // GET /calls/affiliates — para el panel del Llamador: toda la lista de
  // Afiliados con su última llamada (si tiene) y a qué Líder/Coordinador pertenecen.
  // Ya no la usa ninguna pantalla (el Llamador va por páginas): solo Admin,
  // para que un Llamador no pueda bajar a todos los afiliados.
  @Get('affiliates')
  @Roles('admin')
  listAffiliates() {
    return this.callsService.listAffiliatesForCalling();
  }

  // GET /calls/affiliates/page?search=&status=&coordinatorCedula=&leaderCedula=&limit=&offset=
  // La misma lista, por páginas y filtrada en el servidor (ver calling-page.ts).
  @Get('affiliates/page')
  @Roles('admin', 'llamador')
  listAffiliatesPage(@Query() query: Record<string, unknown>, @Req() req: any) {
    return this.callsService.listAffiliatesPage(parseCallingPageQuery(query), scopeOf(req));
  }

  // GET /calls/affiliates/filter-options — coordinadores y líderes para los filtros.
  @Get('affiliates/filter-options')
  @Roles('admin', 'llamador')
  filterOptions(@Req() req: any) {
    return this.callsService.callingFilterOptions(scopeOf(req));
  }

  @Get('affiliates/:cedula/history')
  @Roles('admin', 'llamador')
  async getHistory(@Param('cedula') cedula: string, @Req() req: any) {
    const scope = scopeOf(req);
    if (scope) await this.callsService.assertCallerCanCall(scope, cedula);
    return this.callsService.getHistory(cedula);
  }

  // ---- Asignaciones (qué le toca a cada Llamador) ----

  // GET /calls/my-assignments — para el panel del Llamador (si no tiene nada, se lo dice)
  @Get('my-assignments')
  @Roles('llamador')
  myAssignments(@Req() req: any) {
    return this.assignmentsService.summaryFor(req.user.personCedula);
  }

  @Get('assignments')
  @Roles('admin', 'supervisor')
  listAssignments() {
    return this.assignmentsService.list();
  }

  @Get('llamadores')
  @Roles('admin', 'supervisor')
  llamadores() {
    return this.assignmentsService.llamadores();
  }

  // POST /calls/assignments   body: { callerCedula, coordinatorCedulas?: [], leaderCedulas?: [] }
  @Post('assignments')
  @Roles('admin')
  assign(@Body() body: { callerCedula: string; coordinatorCedulas?: string[]; leaderCedulas?: string[] }) {
    return this.assignmentsService.assign(body?.callerCedula, body?.coordinatorCedulas, body?.leaderCedulas);
  }

  @Delete('assignments/:id')
  @Roles('admin')
  unassign(@Param('id', ParseIntPipe) id: number) {
    return this.assignmentsService.unassign(id);
  }

  // POST /calls/assignments/bulk-remove   body: { ids: [] } — quitar las marcadas de una vez
  @Post('assignments/bulk-remove')
  @Roles('admin')
  unassignMany(@Body('ids') ids: unknown) {
    return this.assignmentsService.unassignMany(ids);
  }

  // POST /calls   body: { personCedula, result, note?, callbackAt? }
  @Post()
  @Roles('admin', 'llamador')
  async registerCall(
    @Body() body: { personCedula: string; result: CallResult; note?: string; callbackAt?: string },
    @Req() req: any,
  ) {
    const scope = scopeOf(req);
    if (scope) await this.callsService.assertCallerCanCall(scope, body.personCedula);
    return this.callsService.registerCall(
      body.personCedula,
      req.user.personCedula,
      body.result,
      body.note ?? null,
      body.callbackAt ?? null,
    );
  }

  // GET /calls — para Admin y Supervisor (solo consulta): historial completo,
  // con filtros opcionales
  @Get()
  @Roles('admin', 'supervisor')
  findAll(
    @Query('result') result?: CallResult,
    @Query('callerCedula') callerCedula?: string,
    @Query('coordinatorCedula') coordinatorCedula?: string,
    @Query('leaderCedula') leaderCedula?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.callsService.findAll({ result, callerCedula, coordinatorCedula, leaderCedula, dateFrom, dateTo });
  }

  // POST /calls/bulk-upload — Excel con columnas CEDULA, RESULTADO (y NOTA opcional)
  @Post('bulk-upload')
  @Roles('admin')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async bulkUpload(@UploadedFile() file: Express.Multer.File, @Body('sheetName') sheetName: string | undefined, @Req() req: any) {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }
    const normalizedRows = await parseExcelSheet(file.buffer, sheetName);
    const rows = normalizedRows.map((row) => ({
      personCedula: String(row['CEDULA'] ?? '').trim(),
      resultRaw: String(row['RESULTADO'] ?? '').trim(),
      note: row['NOTA'] ? String(row['NOTA']).trim() : undefined,
    }));
    return this.callsService.bulkImport(rows, req.user.personCedula);
  }

  // POST /calls/bulk-delete   body: { ids: number[], specialCode }
  // Borra en bloque (las marcadas o todas las filtradas). Solo Admin, con el
  // código de seguridad, y con respaldo automático antes.
  @Post('bulk-delete')
  @Roles('admin')
  @BackupBefore('Borrar llamadas en bloque')
  removeMany(@Body() body: { ids: number[]; specialCode: string }) {
    return this.callsService.removeMany(body?.ids, String(body?.specialCode ?? ''));
  }

  @Delete(':id')
  @Roles('admin')
  remove(@Param('id') id: string) {
    return this.callsService.remove(Number(id));
  }
}
