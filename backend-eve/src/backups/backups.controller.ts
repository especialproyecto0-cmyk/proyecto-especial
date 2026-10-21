import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { BackupsService } from './backups.service.js';
import { backupFileName } from './backup-format.js';

const MAX_UPLOAD = 500 * 1024 * 1024;

// Respaldos: solo el Super Admin.
@Controller('platform/backups')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BackupsController {
  constructor(private readonly backups: BackupsService) {}

  @Get()
  @Roles('superadmin')
  list() {
    return this.backups.list();
  }

  // "Hacer respaldo ahora": todas las campañas.
  @Post()
  @Roles('superadmin')
  create(@Req() req: { user: { username: string } }) {
    return this.backups.create({ kind: 'manual', by: req.user.username });
  }

  // Subir un respaldo desde el computador (para restaurarlo).
  @Post('upload')
  @Roles('superadmin')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_UPLOAD },
    }),
  )
  upload(@UploadedFile() file: Express.Multer.File) {
    return this.backups.upload(file);
  }

  @Get(':id')
  @Roles('superadmin')
  inspect(@Param('id') id: string) {
    return this.backups.inspect(id);
  }

  // Borrar un respaldo (solo ese; no toca la base de datos).
  @Delete(':id')
  @Roles('superadmin')
  remove(@Param('id') id: string, @Req() req: { user: { username: string } }) {
    return this.backups.remove(id, req.user.username);
  }

  // Bajar el archivo. Queda anotado, para mostrar de cuándo es la copia que
  // tienes en el computador; ?for=excel es para armar el Excel de una
  // campaña en el navegador (eso no es una copia del respaldo).
  @Get(':id/download')
  @Roles('superadmin')
  async download(
    @Param('id') id: string,
    @Query('for') purpose: string | undefined,
    @Req() req: { user: { username: string } },
    @Res() res: Response,
  ) {
    const { meta, data } = await this.backups.read(id);
    if (purpose !== 'excel')
      await this.backups.recordDownload(meta, req.user.username);
    res.set({
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="${backupFileName(meta.id, meta.createdAt)}"`,
      'Content-Length': String(data.length),
    });
    res.end(data);
  }

  // POST /platform/backups/:id/restore  { campaignIds: [1, 3], includeShared: true, confirm: "RESTAURAR" }
  @Post(':id/restore')
  @Roles('superadmin')
  restore(
    @Param('id') id: string,
    @Body()
    body: { campaignIds?: unknown; includeShared?: unknown; confirm?: unknown },
    @Req() req: { user: { username: string } },
  ) {
    if (
      String(body.confirm ?? '')
        .trim()
        .toUpperCase() !== 'RESTAURAR'
    )
      throw new BadRequestException('Escribe RESTAURAR para confirmar');
    if (!Array.isArray(body.campaignIds))
      throw new BadRequestException('Elige qué campañas restaurar');
    return this.backups.restore(id, {
      campaignIds: body.campaignIds.map(Number),
      includeShared: body.includeShared === true,
      by: req.user.username,
    });
  }
}
