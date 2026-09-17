import { Controller, Get, Post, Patch, Body, Param, UseInterceptors, UploadedFile, UseGuards, Req, ForbiddenException, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import * as XLSX from 'xlsx';
import { AffiliatesService } from './affiliates.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

// Lee una variable de entorno y falla con un mensaje claro si no existe —
// así, si el .env está mal armado, te enteras al arrancar el backend, con un
// error que dice exactamente qué falta, en vez de un error raro más adelante.
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Falta la variable de entorno ${name} — revisa tu archivo .env`);
  }
  return value;
}

const CLOUDINARY_CLOUD_NAME = requireEnv('CLOUDINARY_CLOUD_NAME');
const CLOUDINARY_API_KEY = requireEnv('CLOUDINARY_API_KEY');
const CLOUDINARY_API_SECRET = requireEnv('CLOUDINARY_API_SECRET');

cloudinary.config({
  cloud_name: CLOUDINARY_CLOUD_NAME,
  api_key: CLOUDINARY_API_KEY,
  api_secret: CLOUDINARY_API_SECRET,
});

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

  // GET /affiliates/:cedula/upload-signature — genera un permiso temporal y firmado
  // para que el Líder suba la foto DIRECTO a Cloudinary desde su navegador, sin que
  // el archivo pase por este backend. Solo el propio Líder dueño del afiliado (o el
  // Admin) puede pedir este permiso — nadie más puede usarlo para subir nada.
  @Get(':cedula/upload-signature')
  @Roles('leader', 'admin')
  async getUploadSignature(@Param('cedula') cedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'leader') {
      const affiliate = await this.affiliatesService.findOne(cedula);
      if (!affiliate || affiliate.leaderCedula !== personCedula) {
        throw new ForbiddenException('Este afiliado no pertenece a tu lista');
      }
    }

    const timestamp = Math.round(Date.now() / 1000);
    const folder = 'eve-afiliados';

    // Cloudinary exige firmar EXACTAMENTE los mismos parámetros que se van a mandar
    // en la subida — si el navegador manda un parámetro que no está aquí, Cloudinary
    // rechaza la subida (por diseño, así nadie puede alterar la petición después de firmada)
    const signature = cloudinary.utils.api_sign_request(
      { timestamp, folder },
      CLOUDINARY_API_SECRET,
    );

    return {
      signature,
      timestamp,
      folder,
      apiKey: CLOUDINARY_API_KEY,
      cloudName: CLOUDINARY_CLOUD_NAME,
    };
  }

  // El Líder ya subió la foto directo a Cloudinary (usando el permiso firmado de
  // arriba) y ahora solo nos avisa la URL final para guardarla:
  // PATCH /affiliates/:cedula/upload-photo   body: { "photoUrl": "https://res.cloudinary.com/..." }
  @Patch(':cedula/upload-photo')
  @Roles('leader', 'admin')
  async uploadPhoto(@Param('cedula') cedula: string, @Body('photoUrl') photoUrl: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'leader') {
      const affiliate = await this.affiliatesService.findOne(cedula);
      if (!affiliate || affiliate.leaderCedula !== personCedula) {
        throw new ForbiddenException('Este afiliado no pertenece a tu lista');
      }
    }

    if (!photoUrl) {
      throw new BadRequestException('Falta la URL de la foto');
    }

    return this.affiliatesService.uploadPhoto(cedula, photoUrl);
  }

  // El Admin aprueba o rechaza: PATCH /affiliates/:cedula/review   body: { "decision": "approved" }
  @Patch(':cedula/review')
  @Roles('admin')
  reviewPhoto(@Param('cedula') cedula: string, @Body('decision') decision: 'approved' | 'rejected') {
    return this.affiliatesService.reviewPhoto(cedula, decision);
  }
}