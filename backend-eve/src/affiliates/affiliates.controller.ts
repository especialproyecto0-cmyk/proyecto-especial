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

  // GET /affiliates/pending-review — para el panel de Admin
  @Get('pending-review')
  @Roles('admin')
  findPendingReview() {
    return this.affiliatesService.findPendingReview();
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
  async create(@Body() data: any) {
    const { affiliate } = await this.affiliatesService.create(data);
    return affiliate;
  }

  @Post('bulk-upload')
  @Roles('admin')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async bulkUpload(
    @UploadedFile() file: Express.Multer.File,
    @Body('leaderCedula') fixedLeaderCedula?: string,
    @Body('sheetName') sheetName?: string,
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
      cedula: String(row['CC AFILIADO'] ?? '').trim(),
      firstName: String(row['NOMBRES'] ?? '').trim(),
      lastName: String(row['APELLIDOS'] ?? '').trim(),
      phone: row['TELEFONO'] ? String(row['TELEFONO']).trim() : undefined,
      email: row['EMAIL'] ? String(row['EMAIL']).trim() : undefined,
      address: row['DIRECCION'] ? String(row['DIRECCION']).trim() : undefined,
      neighborhood: row['BARRIO'] ? String(row['BARRIO']).trim() : undefined,
      municipality: row['MUNICIPIO'] ? String(row['MUNICIPIO']).trim() : undefined,
      // Si vino un leaderCedula fijo (modo "elegir líder"), lo usamos para TODAS las filas,
      // sin importar si el Excel trae o no la columna CC LIDER
      leaderCedula: fixedLeaderCedula || String(row['CC LIDER'] ?? '').trim(),
    }));

    return this.affiliatesService.bulkCreate(rows);
  }

  // El Líder sube la foto: PATCH /affiliates/:cedula/upload-photo
  @Patch(':cedula/upload-photo')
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
  async uploadPhoto(@Param('cedula') cedula: string, @UploadedFile() file: Express.Multer.File, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'leader') {
      const affiliate = await this.affiliatesService.findOne(cedula);
      if (!affiliate || affiliate.leaderCedula !== personCedula) {
        throw new ForbiddenException('Este afiliado no pertenece a tu lista');
      }
    }

    const photoPath = `/uploads/photos/${file.filename}`;
    return this.affiliatesService.uploadPhoto(cedula, photoPath);
  }

  // El Admin aprueba o rechaza: PATCH /affiliates/:cedula/review   body: { "decision": "approved" }
  @Patch(':cedula/review')
  @Roles('admin')
  reviewPhoto(@Param('cedula') cedula: string, @Body('decision') decision: 'approved' | 'rejected') {
    return this.affiliatesService.reviewPhoto(cedula, decision);
  }
}