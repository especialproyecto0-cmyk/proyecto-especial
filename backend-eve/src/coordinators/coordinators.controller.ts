import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, UseInterceptors, UploadedFile, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { CoordinatorsService } from './coordinators.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RecordUpload } from '../movements/record-upload.interceptor.js';
import { parseExcelDate } from '../shared/parse-excel-date.util.js';
import { parseExcelSheet } from '../shared/parse-excel-sheet.util.js';
import { chosenMunicipality, parseCityChoices } from '../shared/municipalities.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { DELETE_COORDINATOR } from '../sensitive-log/sensitive-specs.js';

@Controller('coordinators')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoordinatorsController {
  constructor(private readonly coordinatorsService: CoordinatorsService) {}

  @Get()
  @Roles('admin', 'supervisor', 'viewer')
  findAll() {
    return this.coordinatorsService.findAll();
  }

  @Post()
  @Roles('admin')
  create(@Body() data: any) {
    return this.coordinatorsService.create(data);
  }

  @Post('bulk-upload')
  @Roles('admin')
  @RecordUpload('coordinators')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async bulkUpload(
    @UploadedFile() file: Express.Multer.File,
    @Body('sheetName') sheetName?: string,
    // Si el frontend eligió un Grupo de antemano (como en Elector: eliges el Grupo
    // ANTES de subir el archivo), se aplica a TODAS las filas, sin importar si el
    // Excel trae o no columna GRUPO.
    @Body('groupCode') fixedGroupCode?: string,
    // Lo que se decidió antes de subir para las ciudades que no son de la lista (ver chosenMunicipality)
    @Body('cityChoices') cityChoices?: string,
  ) {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }

    const normalizedRows = await parseExcelSheet(file.buffer, sheetName);
    const cities = parseCityChoices(cityChoices);

    // Mismos nombres de columna que Elector (CEDULA, TELCELU, TELFIJO, CIUDAD, FECNAC,
    // SEXO...) — quien ya sabe armar el Excel de Elector no tiene que aprender nada
    // nuevo para EVE. Los "??" con el nombre viejo son solo para no romper un Excel
    // armado con el formato anterior de EVE, si alguien todavía tiene uno guardado.
    const rows = normalizedRows.map((row) => ({
      cedula: String(row['CEDULA'] ?? row['CC COORDINADOR'] ?? '').trim(),
      firstName: String(row['NOMBRES'] ?? '').trim(),
      lastName: String(row['APELLIDOS'] ?? '').trim(),
      phone: row['TELCELU'] ?? row['TELEFONO'] ? String(row['TELCELU'] ?? row['TELEFONO']).trim() : undefined,
      phone2: row['TELFIJO'] ?? row['TELEFONO2'] ? String(row['TELFIJO'] ?? row['TELEFONO2']).trim() : undefined,
      email: row['EMAIL'] ? String(row['EMAIL']).trim() : undefined,
      address: row['DIRECCION'] ? String(row['DIRECCION']).trim() : (row['DIRRECION'] ? String(row['DIRRECION']).trim() : undefined),
      neighborhood: row['BARRIO'] ? String(row['BARRIO']).trim() : undefined,
      municipality: chosenMunicipality(row['CIUDAD'] ?? row['MUNICIPIO'] ? String(row['CIUDAD'] ?? row['MUNICIPIO']).trim() : undefined, cities),
      sex: row['SEXO'] ? String(row['SEXO']).trim() : undefined,
      birthDate: parseExcelDate(row['FECNAC'] ?? row['FECHA DE NACIMIENTO']),
      groupCode: fixedGroupCode || (row['GRUPO'] ? String(row['GRUPO']).trim() : undefined),
    }));

    return this.coordinatorsService.bulkCreate(rows);
  }

  // Editar datos y/o transferir a otro grupo (mismo endpoint: groupCode es opcional)
  @Patch(':cedula')
  @Roles('admin', 'supervisor')
  update(@Param('cedula') cedula: string, @Body() data: any) {
    return this.coordinatorsService.update(cedula, data);
  }

  @Delete(':cedula')
  @Roles('admin', 'supervisor')
  @Sensitive(DELETE_COORDINATOR)
  remove(@Param('cedula') cedula: string) {
    return this.coordinatorsService.remove(cedula);
  }
}