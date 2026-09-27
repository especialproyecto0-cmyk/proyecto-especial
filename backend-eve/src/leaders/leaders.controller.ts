import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, Req, ForbiddenException, UseInterceptors, UploadedFile, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { LeadersService } from './leaders.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { parseExcelDate } from '../shared/parse-excel-date.util.js';
import { parseExcelSheet } from '../shared/parse-excel-sheet.util.js';

@Controller('leaders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LeadersController {
  constructor(private readonly leadersService: LeadersService) {}

  @Get()
  @Roles('admin', 'supervisor')
  findAll() {
    return this.leadersService.findAll();
  }

  @Get('by-coordinator/:coordinatorCedula')
  @Roles('admin', 'coordinator', 'supervisor')
  findByCoordinator(@Param('coordinatorCedula') coordinatorCedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'coordinator' && personCedula !== coordinatorCedula) {
      throw new ForbiddenException('No puedes ver los líderes de otro coordinador');
    }

    return this.leadersService.findByCoordinator(coordinatorCedula);
  }

  @Post()
  @Roles('admin')
  create(@Body() data: any) {
    return this.leadersService.create(data);
  }

  // POST /leaders/bulk-upload   (form-data, campo "file", opcionales "sheetName" y "coordinatorCedula")
  @Post('bulk-upload')
  @Roles('admin')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async bulkUpload(
    @UploadedFile() file: Express.Multer.File,
    @Body('sheetName') sheetName?: string,
    // Si el frontend eligió un Coordinador de antemano, se aplica a TODAS las
    // filas, sin importar si el Excel trae o no columna COORDINA.
    @Body('coordinatorCedula') fixedCoordinatorCedula?: string,
  ) {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }

    const normalizedRows = parseExcelSheet(file.buffer, sheetName);

    // Mismos nombres de columna que Elector (CEDULA, COORDINA, TELCELU, TELFIJO,
    // CIUDAD, FECNAC, SEXO...) — ver el mismo comentario en coordinators.controller.ts.
    const rows = normalizedRows.map((row) => ({
      cedula: String(row['CEDULA'] ?? row['CC LIDER'] ?? '').trim(),
      firstName: String(row['NOMBRES'] ?? '').trim(),
      lastName: String(row['APELLIDOS'] ?? '').trim(),
      phone: row['TELCELU'] ?? row['TELEFONO'] ? String(row['TELCELU'] ?? row['TELEFONO']).trim() : undefined,
      phone2: row['TELFIJO'] ?? row['TELEFONO2'] ? String(row['TELFIJO'] ?? row['TELEFONO2']).trim() : undefined,
      email: row['EMAIL'] ? String(row['EMAIL']).trim() : undefined,
      address: row['DIRECCION'] ? String(row['DIRECCION']).trim() : undefined,
      neighborhood: row['BARRIO'] ? String(row['BARRIO']).trim() : undefined,
      municipality: row['CIUDAD'] ?? row['MUNICIPIO'] ? String(row['CIUDAD'] ?? row['MUNICIPIO']).trim() : undefined,
      sex: row['SEXO'] ? String(row['SEXO']).trim() : undefined,
      birthDate: parseExcelDate(row['FECNAC'] ?? row['FECHA DE NACIMIENTO']),
      coordinatorCedula: fixedCoordinatorCedula || String(row['COORDINA'] ?? row['CC COORDINADOR'] ?? '').trim(),
    }));

    return this.leadersService.bulkCreate(rows);
  }

  // PATCH /leaders/:cedula/review-status   body: { "reviewStatus": "approved" }
  @Patch(':cedula/review-status')
  @Roles('admin', 'supervisor')
  updateReviewStatus(@Param('cedula') cedula: string, @Body('reviewStatus') reviewStatus: any) {
    return this.leadersService.updateReviewStatus(cedula, reviewStatus);
  }

  // Editar datos y/o transferir a otro coordinador (mismo endpoint: coordinatorCedula es opcional)
  @Patch(':cedula')
  @Roles('admin', 'supervisor')
  update(@Param('cedula') cedula: string, @Body() data: any) {
    return this.leadersService.update(cedula, data);
  }

  @Delete(':cedula')
  @Roles('admin', 'supervisor')
  remove(@Param('cedula') cedula: string) {
    return this.leadersService.remove(cedula);
  }

  // GET /leaders/self-affiliates/preview-backfill — cuántos líderes de ANTES
  // de este cambio todavía no tienen su propio registro de Afiliado (ver
  // ensureSelfAffiliate en el servicio) — para mostrarlo ANTES de aplicarlo.
  @Get('self-affiliates/preview-backfill')
  @Roles('admin')
  previewSelfAffiliateBackfill() {
    return this.leadersService.previewSelfAffiliateBackfill();
  }

  // POST /leaders/self-affiliates/backfill — les crea el afiliado propio a
  // los líderes que les falte. Seguro de repetir (solo llena lo que falte).
  @Post('self-affiliates/backfill')
  @Roles('admin')
  runSelfAffiliateBackfill() {
    return this.leadersService.runSelfAffiliateBackfill();
  }
}