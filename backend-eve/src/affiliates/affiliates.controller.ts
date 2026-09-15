import { Controller, Get, Post, Patch, Body, Param, UseInterceptors, UploadedFile, UseGuards, Req, ForbiddenException, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage, memoryStorage } from 'multer';
import { extname, join, dirname } from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import { AffiliatesService } from './affiliates.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

@Controller('affiliates')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AffiliatesController {
  constructor(private readonly affiliatesService: AffiliatesService) {}

  @Get()
  @Roles('admin', 'coordinator')
  findAll() {
    return this.affiliatesService.findAll();
  }

  @Get('by-leader/:leaderCedula')
  findByLeader(@Param('leaderCedula') leaderCedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'leader' && personCedula !== leaderCedula) {
      throw new ForbiddenException('No puedes ver los afiliados de otro líder');
    }

    return this.affiliatesService.findByLeader(leaderCedula);
  }

  @Post()
  @Roles('admin')
  create(@Body() data: any) {
    return this.affiliatesService.create(data);
  }

  // POST /affiliates/bulk-upload   (form-data, campo "file")
  @Post('bulk-upload')
  @Roles('admin')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async bulkUpload(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }

    const workbook = XLSX.read(file.buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheetName];
    const rawRows: any[] = XLSX.utils.sheet_to_json(sheet);

    const normalizedRows = rawRows.map((row) => {
      const clean: any = {};
      for (const key in row) {
        clean[key.trim()] = row[key];
      }
      return clean;
    });

    // Columnas del Excel de Afiliados: CC COORDINADOR, CC LIDER, CC AFILIADO, NOMBRES, APELLIDOS, TELEFONO, EMAIL
    // (CC COORDINADOR se ignora aquí: se deduce automáticamente a través del líder)
    const rows = normalizedRows.map((row) => ({
      cedula: String(row['CC AFILIADO'] ?? '').trim(),
      firstName: String(row['NOMBRES'] ?? '').trim(),
      lastName: String(row['APELLIDOS'] ?? '').trim(),
      phone: row['TELEFONO'] ? String(row['TELEFONO']).trim() : undefined,
      email: row['EMAIL'] ? String(row['EMAIL']).trim() : undefined,
      leaderCedula: String(row['CC LIDER'] ?? '').trim(),
    }));

    return this.affiliatesService.bulkCreate(rows);
  }

  @Patch(':cedula/verify')
  @Roles('leader', 'admin')
  @UseInterceptors(
    FileInterceptor('photo', {
      storage: diskStorage({
        destination: join(__dirname, '..', '..', 'uploads', 'photos'),
        filename: (req, file, callback) => {
          const suffix = Date.now();
          const cedula = req.params.cedula;
          callback(null, `affiliate-${cedula}-${suffix}${extname(file.originalname)}`);
        },
      }),
    }),
  )
  async verify(@Param('cedula') cedula: string, @UploadedFile() file: Express.Multer.File, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'leader') {
      const affiliate = await this.affiliatesService.findOne(cedula);
      if (!affiliate || affiliate.leaderCedula !== personCedula) {
        throw new ForbiddenException('Este afiliado no pertenece a tu lista');
      }
    }

    const photoPath = `/uploads/photos/${file.filename}`;
    return this.affiliatesService.verify(cedula, photoPath);
  }
}