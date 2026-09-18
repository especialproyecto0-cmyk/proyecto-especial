import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, Req, ForbiddenException, UseInterceptors, UploadedFile, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import * as XLSX from 'xlsx';
import { LeadersService } from './leaders.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

function parseExcelDate(value: any): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === 'number') {
    const utcDays = value - 25569;
    const utcMs = utcDays * 86400 * 1000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }

  return String(value).trim();
}

@Controller('leaders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LeadersController {
  constructor(private readonly leadersService: LeadersService) {}

  @Get()
  @Roles('admin')
  findAll() {
    return this.leadersService.findAll();
  }

  @Get('by-coordinator/:coordinatorCedula')
  @Roles('admin', 'coordinator')
  findByCoordinator(@Param('coordinatorCedula') coordinatorCedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'coordinator' && personCedula !== coordinatorCedula) {
      throw new ForbiddenException('No puedes ver los líderes de otro coordinador');
    }

    return this.leadersService.findByCoordinator(coordinatorCedula);
  }

  @Post()
  @Roles('admin')
  async create(@Body() data: any) {
    const { leader } = await this.leadersService.create(data);
    return leader;
  }

  // POST /leaders/bulk-upload   (form-data, campo "file", opcionales "sheetName" y "coordinatorCedula")
  @Post('bulk-upload')
  @Roles('admin')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async bulkUpload(
    @UploadedFile() file: Express.Multer.File,
    @Body('sheetName') sheetName?: string,
    // Si el frontend eligió un Coordinador de antemano, se aplica a TODAS las
    // filas, sin importar si el Excel trae o no columna CC COORDINADOR.
    @Body('coordinatorCedula') fixedCoordinatorCedula?: string,
  ) {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }

    const workbook = XLSX.read(file.buffer, { type: 'buffer' });

    const targetSheetName = sheetName && workbook.SheetNames.includes(sheetName)
      ? sheetName
      : workbook.SheetNames[0];

    if (sheetName && !workbook.SheetNames.includes(sheetName)) {
      throw new BadRequestException(`La hoja "${sheetName}" no existe en este archivo`);
    }

    const sheet = workbook.Sheets[targetSheetName];
    const rawRows: any[] = XLSX.utils.sheet_to_json(sheet);

    // Quitamos espacios extra de los nombres de columna (ej. "CC LIDER " -> "CC LIDER"),
    // por si el Excel trae inconsistencias de digitación
    const normalizedRows = rawRows.map((row) => {
      const clean: any = {};
      for (const key in row) {
        clean[key.trim()] = row[key];
      }
      return clean;
    });

    const rows = normalizedRows.map((row) => ({
      cedula: String(row['CC LIDER'] ?? '').trim(),
      firstName: String(row['NOMBRES'] ?? '').trim(),
      lastName: String(row['APELLIDOS'] ?? '').trim(),
      phone: row['TELEFONO'] ? String(row['TELEFONO']).trim() : undefined,
      phone2: row['TELEFONO2'] ? String(row['TELEFONO2']).trim() : undefined,
      email: row['EMAIL'] ? String(row['EMAIL']).trim() : undefined,
      address: row['DIRECCION'] ? String(row['DIRECCION']).trim() : undefined,
      neighborhood: row['BARRIO'] ? String(row['BARRIO']).trim() : undefined,
      municipality: row['MUNICIPIO'] ? String(row['MUNICIPIO']).trim() : undefined,
      birthDate: parseExcelDate(row['FECHA DE NACIMIENTO']),
      coordinatorCedula: fixedCoordinatorCedula || String(row['CC COORDINADOR'] ?? '').trim(),
    }));

    return this.leadersService.bulkCreate(rows);
  }

  // PATCH /leaders/:cedula/review-status   body: { "reviewStatus": "approved" }
  @Patch(':cedula/review-status')
  @Roles('admin')
  updateReviewStatus(@Param('cedula') cedula: string, @Body('reviewStatus') reviewStatus: any) {
    return this.leadersService.updateReviewStatus(cedula, reviewStatus);
  }

  // Editar datos y/o transferir a otro coordinador (mismo endpoint: coordinatorCedula es opcional)
  @Patch(':cedula')
  @Roles('admin')
  update(@Param('cedula') cedula: string, @Body() data: any) {
    return this.leadersService.update(cedula, data);
  }

  @Delete(':cedula')
  @Roles('admin')
  remove(@Param('cedula') cedula: string) {
    return this.leadersService.remove(cedula);
  }
}