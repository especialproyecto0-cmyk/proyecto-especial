import { Controller, Post, UseInterceptors, UploadedFile, UseGuards, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import * as XLSX from 'xlsx';
import { ExternalCrossService } from './external-cross.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { readWorkbook } from '../shared/parse-excel-sheet.util.js';

@Controller('external-cross')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ExternalCrossController {
  constructor(private readonly externalCrossService: ExternalCrossService) {}

  // POST /external-cross   form-data: file (Excel con una lista de cédulas,
  // normalmente una sola columna, con o sin encabezado)
  @Post()
  @Roles('admin', 'supervisor')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async cross(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }

    const workbook = readWorkbook(file.buffer);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];

    // header: 1 -> arreglo de arreglos (filas crudas) en vez de objetos por
    // nombre de columna — así no importa si el Excel trae encabezado, una
    // sola columna sin nombre, o varias: siempre se toma la primera columna
    // de cada fila. Un encabezado de texto (ej. "CEDULA") no tiene dígitos,
    // así que se descarta solo, sin tratamiento especial.
    const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1 });

    const cedulas = new Set<string>();
    for (const row of rows) {
      const raw = row?.[0];
      if (typeof raw !== 'string' && typeof raw !== 'number') continue;
      const digits = String(raw).replace(/\D/g, '');
      if (digits.length > 0 && digits.length <= 10) cedulas.add(digits);
    }

    return this.externalCrossService.cross([...cedulas]);
  }
}
