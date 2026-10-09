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
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { CallsService } from './calls.service.js';
import { parseCallingPageQuery } from './calling-page.js';
import type { CallResult } from './call-log.entity.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { parseExcelSheet } from '../shared/parse-excel-sheet.util.js';

@Controller('calls')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CallsController {
  constructor(private readonly callsService: CallsService) {}

  // GET /calls/affiliates — para el panel del Llamador: toda la lista de
  // Afiliados con su última llamada (si tiene) y a qué Líder/Coordinador pertenecen.
  @Get('affiliates')
  @Roles('admin', 'llamador')
  listAffiliates() {
    return this.callsService.listAffiliatesForCalling();
  }

  // GET /calls/affiliates/page?search=&status=&coordinatorCedula=&leaderCedula=&limit=&offset=
  // La misma lista, por páginas y filtrada en el servidor (ver calling-page.ts).
  @Get('affiliates/page')
  @Roles('admin', 'llamador')
  listAffiliatesPage(@Query() query: Record<string, unknown>) {
    return this.callsService.listAffiliatesPage(parseCallingPageQuery(query));
  }

  // GET /calls/affiliates/filter-options — coordinadores y líderes para los filtros.
  @Get('affiliates/filter-options')
  @Roles('admin', 'llamador')
  filterOptions() {
    return this.callsService.callingFilterOptions();
  }

  @Get('affiliates/:cedula/history')
  @Roles('admin', 'llamador')
  getHistory(@Param('cedula') cedula: string) {
    return this.callsService.getHistory(cedula);
  }

  // POST /calls   body: { personCedula, result, note?, callbackAt? }
  @Post()
  @Roles('admin', 'llamador')
  registerCall(
    @Body() body: { personCedula: string; result: CallResult; note?: string; callbackAt?: string },
    @Req() req: any,
  ) {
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
    const normalizedRows = parseExcelSheet(file.buffer, sheetName);
    const rows = normalizedRows.map((row) => ({
      personCedula: String(row['CEDULA'] ?? '').trim(),
      resultRaw: String(row['RESULTADO'] ?? '').trim(),
      note: row['NOTA'] ? String(row['NOTA']).trim() : undefined,
    }));
    return this.callsService.bulkImport(rows, req.user.personCedula);
  }

  @Delete(':id')
  @Roles('admin')
  remove(@Param('id') id: string) {
    return this.callsService.remove(Number(id));
  }
}
