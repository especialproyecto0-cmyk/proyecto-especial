import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, Req, Res, ForbiddenException, UseInterceptors, UploadedFile, BadRequestException, Optional } from '@nestjs/common';
import type { Request, Response } from 'express';
import { LeadersService } from './leaders.service.js';
import { AffiliateRemovalsService } from '../affiliates/affiliate-removals.service.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RecordUpload } from '../movements/record-upload.interceptor.js';
import { parseExcelDate } from '../shared/parse-excel-date.util.js';
import { parseExcelSheet } from '../shared/parse-excel-sheet.util.js';
import { SharedJsonCache, sendShared } from '../shared/shared-json-cache.js';
import { DataVersions } from '../tenancy/data-versions.js';
import { chosenMunicipality, parseCityChoices } from '../shared/municipalities.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { DELETE_LEADER, MOVE_LEADER } from '../sensitive-log/sensitive-specs.js';
import { UploadFile } from '../shared/upload-file.js';

@Controller('leaders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LeadersController {
  // La lista completa, armada una vez para todos (ver shared-json-cache.ts):
  // Informes, Gráficas y Organización la piden junto con todo lo demás
  private readonly listCache = new SharedJsonCache();

  constructor(
    private readonly leadersService: LeadersService,
    @Optional() private readonly dataVersions?: DataVersions,
    @Optional() private readonly removals?: AffiliateRemovalsService,
  ) {}

  @Get()
  @Roles('admin', 'supervisor', 'viewer')
  async findAll(@Req() req: Request, @Res() res: Response) {
    await sendShared(req, res, this.listCache, this.dataVersions, () => this.leadersService.findAll());
  }

  @Get('by-coordinator/:coordinatorCedula')
  @Roles('admin', 'coordinator', 'supervisor', 'viewer')
  findByCoordinator(@Param('coordinatorCedula') coordinatorCedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'coordinator' && personCedula !== coordinatorCedula) {
      throw new ForbiddenException('No puedes ver los líderes de otro coordinador');
    }

    return this.leadersService.findByCoordinator(coordinatorCedula);
  }

  @Post()
  @Roles('admin')
  async create(@Req() req: any, @Body() data: any) {
    return this.leadersService.create(data, { adminName: await this.whoName(req) });
  }

  // Quien hace algo, con su nombre (queda si vuelve a meter a un afiliado eliminado; n.º 83)
  private whoName(req: any): Promise<string> {
    return this.removals?.whoName(req?.user) ?? Promise.resolve(String(req?.user?.username ?? 'Admin'));
  }

  // POST /leaders/bulk-upload   (form-data, campo "file", opcionales "sheetName" y "coordinatorCedula")
  @Post('bulk-upload')
  @Roles('admin')
  @RecordUpload('leaders')
  @UseInterceptors(UploadFile())
  async bulkUpload(
    @Req() req: any,
    @UploadedFile() file: Express.Multer.File,
    @Body('sheetName') sheetName?: string,
    // Si el frontend eligió un Coordinador de antemano, se aplica a TODAS las
    // filas, sin importar si el Excel trae o no columna COORDINA.
    @Body('coordinatorCedula') fixedCoordinatorCedula?: string,
    // Lo que se decidió antes de subir para las ciudades que no son de la lista (ver chosenMunicipality)
    @Body('cityChoices') cityChoices?: string,
  ) {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }

    const normalizedRows = await parseExcelSheet(file, sheetName);
    const cities = parseCityChoices(cityChoices);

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
      municipality: chosenMunicipality(row['CIUDAD'] ?? row['MUNICIPIO'] ? String(row['CIUDAD'] ?? row['MUNICIPIO']).trim() : undefined, cities),
      sex: row['SEXO'] ? String(row['SEXO']).trim() : undefined,
      birthDate: parseExcelDate(row['FECNAC'] ?? row['FECHA DE NACIMIENTO']),
      coordinatorCedula: fixedCoordinatorCedula || String(row['COORDINA'] ?? row['CC COORDINADOR'] ?? '').trim(),
    }));

    return this.leadersService.bulkCreate(rows, await this.whoName(req));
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
  @Sensitive(MOVE_LEADER)
  update(@Param('cedula') cedula: string, @Body() data: any) {
    return this.leadersService.update(cedula, data);
  }

  @Delete(':cedula')
  @Roles('admin', 'supervisor')
  @Sensitive(DELETE_LEADER)
  remove(@Param('cedula') cedula: string) {
    return this.leadersService.remove(cedula);
  }
}