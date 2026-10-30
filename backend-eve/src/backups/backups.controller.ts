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
import { PersonRestoreService } from './person-restore.service.js';
import { backupFileName } from './backup-format.js';

const MAX_UPLOAD = 500 * 1024 * 1024;

// Respaldos: solo el Super Admin.
@Controller('platform/backups')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BackupsController {
  constructor(
    private readonly backups: BackupsService,
    private readonly people: PersonRestoreService,
  ) {}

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

  // Restaurar personas (no toda la campaña). ¿Está esta cédula en este respaldo?
  // GET /platform/backups/:id/person?campaign=2&cedula=1045000000
  @Get(':id/person')
  @Roles('superadmin')
  findPerson(
    @Param('id') id: string,
    @Query('campaign') campaign: string,
    @Query('cedula') cedula: string,
  ) {
    return this.people.find(id, campaign, cedula);
  }

  // Ver qué se haría, sin guardar nada
  // POST /platform/backups/:id/people/preview  { campaignId, cedulas, choice: { data, fields?, place, moveBack, below, account } }
  @Post(':id/people/preview')
  @Roles('superadmin')
  previewPeople(
    @Param('id') id: string,
    @Body() body: { campaignId?: unknown; cedulas?: unknown; choice?: unknown },
  ) {
    return this.people.preview(id, body.campaignId, body.cedulas, body.choice);
  }

  // POST /platform/backups/:id/people/restore  (lo mismo que preview)
  @Post(':id/people/restore')
  @Roles('superadmin')
  restorePeople(
    @Param('id') id: string,
    @Body() body: { campaignId?: unknown; cedulas?: unknown; choice?: unknown },
    @Req() req: { user: { username: string } },
  ) {
    return this.people.restore(
      id,
      body.campaignId,
      body.cedulas,
      body.choice,
      req.user.username,
    );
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
