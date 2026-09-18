import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, UseInterceptors, UploadedFile, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import * as XLSX from 'xlsx';
import { CoordinatorsService } from './coordinators.service.js';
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

@Controller('coordinators')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorsController {
  constructor(private readonly coordinatorsService: CoordinatorsService) {}

  @Get()
  @Roles('admin')
  findAll() {
    return this.coordinatorsService.findAll();
  }

  @Post()
  @Roles('admin')
  async create(@Body() data: any) {
    const { coordinator } = await this.coordinatorsService.create(data);
    return coordinator;
  }

  @Post('bulk-upload')
  @Roles('admin')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async bulkUpload(
    @UploadedFile() file: Express.Multer.File,
    @Body('sheetName') sheetName?: string,
    // Si el frontend eligió un Grupo de antemano (como en Elector: eliges el Grupo
    // ANTES de subir el archivo), se aplica a TODAS las filas, sin importar si el
    // Excel trae o no columna GRUPO.
    @Body('groupCode') fixedGroupCode?: string,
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

    const normalizedRows = rawRows.map((row) => {
      const clean: any = {};
      for (const key in row) {
        clean[key.trim()] = row[key];
      }
      return clean;
    });

    const rows = normalizedRows.map((row) => ({
      cedula: String(row['CC COORDINADOR'] ?? '').trim(),
      firstName: String(row['NOMBRES'] ?? '').trim(),
      lastName: String(row['APELLIDOS'] ?? '').trim(),
      phone: row['TELEFONO'] ? String(row['TELEFONO']).trim() : undefined,
      phone2: row['TELEFONO2'] ? String(row['TELEFONO2']).trim() : undefined,
      email: row['EMAIL'] ? String(row['EMAIL']).trim() : undefined,
      address: row['DIRECCION'] ? String(row['DIRECCION']).trim() : (row['DIRRECION'] ? String(row['DIRRECION']).trim() : undefined),
      neighborhood: row['BARRIO'] ? String(row['BARRIO']).trim() : undefined,
      municipality: row['MUNICIPIO'] ? String(row['MUNICIPIO']).trim() : undefined,
      birthDate: parseExcelDate(row['FECHA DE NACIMIENTO']),
      groupCode: fixedGroupCode || (row['GRUPO'] ? String(row['GRUPO']).trim() : undefined),
    }));

    return this.coordinatorsService.bulkCreate(rows);
  }

  // Editar datos y/o transferir a otro grupo (mismo endpoint: groupCode es opcional)
  @Patch(':cedula')
  @Roles('admin')
  update(@Param('cedula') cedula: string, @Body() data: any) {
    return this.coordinatorsService.update(cedula, data);
  }

  @Delete(':cedula')
  @Roles('admin')
  remove(@Param('cedula') cedula: string) {
    return this.coordinatorsService.remove(cedula);
  }
}