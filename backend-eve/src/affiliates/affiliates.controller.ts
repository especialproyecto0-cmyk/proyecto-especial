import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseInterceptors, UploadedFile, UseGuards, Req, Res, ForbiddenException, BadRequestException, Optional } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AffiliatesService } from './affiliates.service.js';
import { AffiliateRemovalsService, cleanReason } from './affiliate-removals.service.js';
import { type ReviewDecision } from './affiliates.service.js';
import { affiliateUploadKey, isAffiliateUploadKey, photoThumbUrl, photoUploadTicket, photoViewUrl } from '../storage/photo-storage.js';
import { parseAffiliatePageQuery } from './affiliate-page.js';
import { JwtAuthGuard } from '../auth/jwt auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RecordUpload } from '../movements/record-upload.interceptor.js';
import { BackupBefore } from '../backups/backup-before.interceptor.js';
import { RequireSecurityCode } from '../tenancy/security-code.guard.js';
import { parseExcelDate } from '../shared/parse-excel-date.util.js';
import { parseExcelSheet } from '../shared/parse-excel-sheet.util.js';
import { DataVersions } from '../tenancy/data-versions.js';
import { SharedJsonCache, sendShared } from '../shared/shared-json-cache.js';
import { isReportSet, parseReportScope, REPORT_SETS, type ReportSet } from './affiliate-report-data.js';
import { TurnLeft } from '../shared/turns.js';

import { chosenMunicipality, parseCityChoices } from '../shared/municipalities.js';
import { Sensitive } from '../sensitive-log/sensitive.decorator.js';
import { DELETE_AFFILIATE, MOVE_AFFILIATE } from '../sensitive-log/sensitive-specs.js';
import { UploadFile } from '../shared/upload-file.js';

// Informes y Gráficas aceptan lo armado hasta hace 2 minutos; hasta 15 minutos
// se sirve enseguida y se arma lo nuevo por detrás (ver SharedJsonCache).
// Exportar pide ?fresh=1.
const REPORT_MAX_STALE_MS = 120_000;
const REPORT_REFRESH_MS = 15 * 60_000;

// Una foto ya aprobada en Revisión de Fotos no la cambia el Líder (en su
// pantalla tampoco sale el botón): con el permiso de subida podría
// reemplazarla en Amazon sin que nadie la vuelva a revisar.
function assertLeaderCanChangePhoto(affiliate: { photoStatus: string }) {
  if (affiliate.photoStatus === 'approved') {
    throw new ForbiddenException('Esta foto ya fue aprobada — no se puede cambiar');
  }
}

@Controller('affiliates')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AffiliatesController {
  // Los datos de Informes, armados una vez para todos (ver shared-json-cache.ts)
  private readonly reportCache = new SharedJsonCache(Date.now, REPORT_MAX_STALE_MS, REPORT_REFRESH_MS);
  // La de antes, para una pantalla vieja todavía abierta (no pide ?v=2)
  private readonly legacyReportCache = new SharedJsonCache(Date.now, REPORT_MAX_STALE_MS, REPORT_REFRESH_MS);
  // Una por cada grupo de columnas (ver REPORT_SETS)
  private readonly reportSetCaches = Object.fromEntries(
    Object.keys(REPORT_SETS).map((set) => [set, new SharedJsonCache(Date.now, REPORT_MAX_STALE_MS, REPORT_REFRESH_MS)]),
  ) as Record<ReportSet, SharedJsonCache>;

  constructor(
    private readonly affiliatesService: AffiliatesService,
    @Optional() private readonly dataVersions?: DataVersions,
    @Optional() private readonly removals?: AffiliateRemovalsService,
  ) {}

  private whoName(req: any): Promise<string> {
    return this.removals?.whoName(req?.user) ?? Promise.resolve(String(req?.user?.username ?? 'Admin'));
  }

  // Toda la campaña: solo el personal. El Coordinador no — ve lo suyo en
  // /leaders/by-coordinator y /affiliates/progress/by-coordinator.
  @Get()
  @Roles('admin', 'supervisor', 'viewer')
  findAll() {
    return this.affiliatesService.findAll();
  }

  // GET /affiliates/page?search=&leaderCedula=&photoStatus=&sort=&dir=&limit=&offset=
  // Organización › Afiliados por páginas (ver affiliate-page.ts).
  @Get('page')
  @Roles('admin', 'supervisor', 'viewer')
  findPage(@Query() query: Record<string, unknown>) {
    return this.affiliatesService.findPage(parseAffiliatePageQuery(query));
  }

  // GET /affiliates/report-data — afiliados en tabla compacta para Informes y
  // Gráficas (ver affiliate-report-data.ts). Mismos roles que GET /affiliates
  // en esas pantallas. Puede venir de hasta hace 2 minutos (en plena jornada
  // los datos cambian cada segundo); con ?fresh=1 (Exportar), al día.
  @Get('report-data')
  @Roles('admin', 'supervisor', 'viewer')
  async reportData(@Req() req: Request, @Res() res: Response) {
    const fresh = req.query?.fresh === '1';
    const compact = req.query?.v === '2';
    // ?set=resumen: solo las columnas de los informes que cuentan (punto 58, ver REPORT_SETS)
    const set = compact && isReportSet(req.query?.set) ? req.query.set : null;
    // ?coordinators=1,2 o ?status=not_found: los listados, solo lo que van a ver (punto 68)
    const scope = compact ? parseReportScope(req.query as Record<string, unknown>) : null;
    // Todos los coordinadores de la campaña: lo de toda la campaña, armado una vez para todos (hallazgo n.º 24)
    const everyone = !!scope?.coordinators && !scope.status && (await this.affiliatesService.coversAllCoordinators(scope.coordinators));
    if (scope && !everyone) {
      // Si se va antes de que se arme (cerró la pantalla o la conexión), no se arma (hallazgo n.º 65). Puede que ya se
      // haya ido antes de llegar aquí (con muchos a la vez, revisar la sesión toma su rato): eso también cuenta
      const left = new AbortController();
      if (req.socket?.destroyed) left.abort();
      else
        res.once('close', () => {
          if (!res.writableFinished) left.abort();
        });
      try {
        res.json(await this.affiliatesService.reportScopedData(scope, set, left.signal));
      } catch (err) {
        if (!(err instanceof TurnLeft)) throw err;
        if (!res.headersSent) res.destroy();
      }
      return;
    }
    if (set) {
      await sendShared(req, res, this.reportSetCaches[set], this.dataVersions, () => this.affiliatesService.reportSetData(set), !fresh);
      return;
    }
    const cache = compact ? this.reportCache : this.legacyReportCache;
    await sendShared(req, res, cache, this.dataVersions, () => this.affiliatesService.reportData(compact), !fresh);
  }

  // GET /affiliates/counts-by-leader — cuántos afiliados tiene cada líder, por
  // estado de censo y de foto (tablas de Líderes y Coordinadores).
  @Get('counts-by-leader')
  @Roles('admin', 'supervisor', 'viewer')
  countsByLeader() {
    return this.affiliatesService.countsByLeader();
  }

  // GET /affiliates/for-review — para Revisión de Fotos (Admin Y Revisor). A
  // diferencia de GET /affiliates (que trae la Persona completa de cada Líder/
  // Coordinador — teléfono, dirección, email...), un Revisor solo necesita
  // nombres para agrupar y comparar la foto. Dárselo por el endpoint general
  // le regalaría el directorio completo de contactos de toda la organización,
  // que el rol Revisor no debería poder ver (ver PhotoReviewPanel.jsx).
  @Get('for-review')
  @Roles('admin', 'reviewer')
  findAllForReview() {
    return this.affiliatesService.findAllForReview();
  }

  // GET /affiliates/review-summary — avance de fotos por líder (solo nombres),
  // para pintar Revisión de Fotos sin bajar a todos los afiliados.
  @Get('review-summary')
  @Roles('admin', 'reviewer')
  reviewSummary() {
    return this.affiliatesService.reviewSummary();
  }

  // GET /affiliates/for-review/by-leader/:leaderCedula — las fotos de UN líder,
  // al desplegarlo en Revisión de Fotos.
  @Get('for-review/by-leader/:leaderCedula')
  @Roles('admin', 'reviewer')
  findForReviewByLeader(@Param('leaderCedula') leaderCedula: string) {
    return this.affiliatesService.findForReviewByLeader(leaderCedula);
  }

  // GET /affiliates/pending-review — para el panel de Admin
  @Get('pending-review')
  @Roles('admin')
  findPendingReview() {
    return this.affiliatesService.findPendingReview();
  }

  // GET /affiliates/by-leader/:leaderCedula — los afiliados de un líder, con
  // teléfono y dirección. Antes no tenía @Roles: cualquier usuario con sesión
  // (Revisor, Pedagogo, Llamador...) podía pedir los de cualquier líder, y un
  // Coordinador los de líderes ajenos. Ahora: el Líder solo los suyos, el
  // Coordinador solo los de SUS líderes, y Admin/Supervisor/Visor todos.
  @Get('by-leader/:leaderCedula')
  @Roles('admin', 'coordinator', 'leader', 'supervisor', 'viewer')
  async findByLeader(@Param('leaderCedula') leaderCedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'leader' && personCedula !== leaderCedula) {
      throw new ForbiddenException('No puedes ver los afiliados de otro líder');
    }
    if (role === 'coordinator' && !(await this.affiliatesService.leaderBelongsToCoordinator(leaderCedula, personCedula))) {
      throw new ForbiddenException('No puedes ver los afiliados de un líder que no es tuyo');
    }

    // «Ocultar a los Líderes…» solo cuenta en los paneles del Líder y del Coordinador;
    // «Los líderes solo ven nombre y cédula», solo en el del Líder
    return this.affiliatesService.findByLeader(leaderCedula, role === 'leader' || role === 'coordinator', role === 'leader');
  }

  // GET /affiliates/progress/by-coordinator/:coordinatorCedula — avance de fotos
  // de cada líder del coordinador, en una sola petición (panel del Coordinador).
  @Get('progress/by-coordinator/:coordinatorCedula')
  @Roles('admin', 'coordinator', 'supervisor', 'viewer')
  progressForCoordinator(@Param('coordinatorCedula') coordinatorCedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;
    if (role === 'coordinator' && personCedula !== coordinatorCedula) {
      throw new ForbiddenException('No puedes ver el avance de otro coordinador');
    }
    return this.affiliatesService.progressForCoordinator(coordinatorCedula);
  }

  // GET /affiliates/claims/by-leader/:leaderCedula — "Cruzado ingresado" / "Cruzado no ingresado" de UN líder.
  // Trae de quién es cada cédula cruzada (líder, coordinador y afiliado de otros): solo para quien ve toda la
  // campaña. El coordinador y el líder ya no (hallazgo n.º 100): con digitar una cédula ajena se enteraban de
  // quién la tenía, también el coordinador que es su propio líder con «Ver como». Ninguna pantalla de campo la usa.
  @Get('claims/by-leader/:leaderCedula')
  @Roles('admin', 'supervisor', 'viewer')
  findClaimsForLeader(@Param('leaderCedula') leaderCedula: string) {
    return this.affiliatesService.findClaimsForLeader(leaderCedula);
  }

  // GET /affiliates/claims/by-coordinator/:coordinatorCedula — lo mismo, sumado sobre todos sus líderes (Informes
  // del Admin, el Supervisor y el Visor: CoordinatorFullReport.jsx). Tampoco para el coordinador (hallazgo n.º 100).
  @Get('claims/by-coordinator/:coordinatorCedula')
  @Roles('admin', 'supervisor', 'viewer')
  findClaimsForCoordinator(@Param('coordinatorCedula') coordinatorCedula: string) {
    return this.affiliatesService.findClaimsForCoordinator(coordinatorCedula);
  }

  // GET /affiliates/claims — TODOS los cruces del sistema, para Informes
  @Get('claims')
  @Roles('admin', 'supervisor', 'viewer')
  findAllClaims() {
    return this.affiliatesService.findAllClaims();
  }

  @Post()
  @Roles('admin')
  async create(@Body() data: any, @Req() req: any) {
    return this.affiliatesService.create(data, { adminName: await this.whoName(req) });
  }

  @Post('bulk-upload')
  @Roles('admin')
  @RecordUpload('affiliates')
  @UseInterceptors(UploadFile())
  async bulkUpload(
    @UploadedFile() file: Express.Multer.File,
    @Body('leaderCedula') fixedLeaderCedula?: string,
    @Body('sheetName') sheetName?: string,
    // Lo que se decidió antes de subir para las ciudades que no son de la lista (ver chosenMunicipality)
    @Body('cityChoices') cityChoices?: string,
    @Req() req?: any,
  ) {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo');
    }

    const normalizedRows = await parseExcelSheet(file, sheetName);
    const cities = parseCityChoices(cityChoices);

    // Mismos nombres de columna que Elector (CEDULA, LIDER, TELCELU, TELFIJO,
    // CIUDAD, FECNAC, SEXO...) — ver el mismo comentario en coordinators.controller.ts.
    // COORDINA puede venir en el Excel (Elector lo trae) pero no hace falta usarlo:
    // el líder ya define su propio coordinador.
    const rows = normalizedRows.map((row) => ({
      cedula: String(row['CEDULA'] ?? row['CC AFILIADO'] ?? '').trim(),
      firstName: String(row['NOMBRES'] ?? '').trim(),
      lastName: String(row['APELLIDOS'] ?? '').trim(),
      phone: row['TELCELU'] ?? row['TELEFONO'] ? String(row['TELCELU'] ?? row['TELEFONO']).trim() : undefined,
      phone2: row['TELFIJO'] ? String(row['TELFIJO']).trim() : undefined,
      email: row['EMAIL'] ? String(row['EMAIL']).trim() : undefined,
      address: row['DIRECCION'] ? String(row['DIRECCION']).trim() : undefined,
      neighborhood: row['BARRIO'] ? String(row['BARRIO']).trim() : undefined,
      municipality: chosenMunicipality(row['CIUDAD'] ?? row['MUNICIPIO'] ? String(row['CIUDAD'] ?? row['MUNICIPIO']).trim() : undefined, cities),
      sex: row['SEXO'] ? String(row['SEXO']).trim() : undefined,
      birthDate: parseExcelDate(row['FECNAC']),
      // Si vino un leaderCedula fijo (modo "elegir líder"), lo usamos para TODAS las filas,
      // sin importar si el Excel trae o no la columna LIDER
      leaderCedula: fixedLeaderCedula || String(row['LIDER'] ?? row['CC LIDER'] ?? '').trim(),
    }));

    return this.affiliatesService.bulkCreate(rows, await this.whoName(req));
  }

  // GET /affiliates/:cedula/upload-signature — permiso temporal y firmado para
  // que el Líder suba la foto (y su miniatura) DIRECTO a Amazon desde su
  // navegador, sin que el archivo pase por este backend. Solo el propio Líder
  // dueño del afiliado (o el Admin) puede pedirlo. Se sube a un camino nuevo por
  // permiso (affiliateUploadKey); al registrarla, el servidor la pasa a
  // c<campaña>/afiliados/<cédula>.jpg: así se reconecta sola por cédula si el
  // afiliado se borra y se vuelve a subir, y un permiso viejo (de antes de pasar
  // el afiliado a otro líder) no llega a la foto vigente (hallazgo n.º 104).
  @Get(':cedula/upload-signature')
  @Roles('leader', 'admin')
  async getUploadSignature(@Param('cedula') cedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'leader') {
      const affiliate = await this.affiliatesService.findOne(cedula);
      if (!affiliate || affiliate.leaderCedula !== personCedula) {
        throw new ForbiddenException('Este afiliado no pertenece a tu lista');
      }
      assertLeaderCanChangePhoto(affiliate);
    }

    return photoUploadTicket(affiliateUploadKey(cedula));
  }

  // El Líder ya subió la foto directo a Amazon (con el permiso de arriba) y
  // ahora avisa que quedó lista:
  // PATCH /affiliates/:cedula/upload-photo   body: { "photoUrl": "c1/afiliados/subidas/<cédula>/<marca>.jpg" }
  @Patch(':cedula/upload-photo')
  @Roles('leader', 'admin')
  async uploadPhoto(@Param('cedula') cedula: string, @Body('photoUrl') photoUrl: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    if (role === 'leader') {
      const affiliate = await this.affiliatesService.findOne(cedula);
      if (!affiliate || affiliate.leaderCedula !== personCedula) {
        throw new ForbiddenException('Este afiliado no pertenece a tu lista');
      }
      assertLeaderCanChangePhoto(affiliate);
    }

    // Solo una subida de esta cédula (la del permiso): la foto vigente la escribe el servidor
    if (!isAffiliateUploadKey(photoUrl, cedula)) {
      throw new BadRequestException('Foto inválida');
    }

    return this.affiliatesService.uploadPhoto(cedula, photoUrl, role === 'leader');
  }

  // El Líder quita la foto de un afiliado suyo, si todavía no está validada:
  // DELETE /affiliates/:cedula/photo
  @Delete(':cedula/photo')
  @Roles('leader')
  async removePhoto(@Param('cedula') cedula: string, @Req() req: any) {
    const affiliate = await this.affiliatesService.findOne(cedula);
    if (!affiliate || affiliate.leaderCedula !== req.user.personCedula) {
      throw new ForbiddenException('Este afiliado no pertenece a tu lista');
    }
    assertLeaderCanChangePhoto(affiliate);
    return this.affiliatesService.removePhoto(cedula);
  }

  // GET /affiliates/:cedula/photo-url — genera una URL firmada y temporal para
  // VER la foto (distinto del permiso de subir). La foto es privada en Amazon:
  // nadie puede verla con la dirección a secas — hace falta pasar siempre por
  // aquí, con sesión iniciada y el rol correcto.
  @Get(':cedula/photo-url')
  @Roles('leader', 'admin')
  async getPhotoUrl(@Param('cedula') cedula: string, @Req() req: any) {
    const { role, personCedula } = req.user;

    const affiliate = await this.affiliatesService.findOne(cedula);
    // Primero que sea suyo: a un líder, de un afiliado ajeno no se le dice si tiene foto o no (hallazgo n.º 38)
    if (role === 'leader' && affiliate?.leaderCedula !== personCedula) {
      throw new ForbiddenException('Este afiliado no pertenece a tu lista');
    }
    if (!affiliate || !affiliate.photoPath) {
      throw new BadRequestException('Este afiliado no tiene foto');
    }

    const url = await photoViewUrl(affiliate.photoPath, affiliate.uploadedAt);
    if (!url) {
      throw new BadRequestException('Este afiliado no tiene foto');
    }
    // La miniatura para la tarjeta; la grande se abre al tocarla
    return { url, thumbUrl: await photoThumbUrl(affiliate.photoPath, affiliate.uploadedAt) };
  }

  // POST /affiliates/photo-urls   body: { cedulas: ["123", "456", ...] }
  // Trae MUCHAS URLs firmadas de un solo golpe, en vez de una petición por foto —
  // esto es lo que hace que Revisión de Fotos cargue rápido aunque haya cientos
  // de fotos en pantalla.
  @Post('photo-urls')
  @Roles('admin', 'leader', 'reviewer')
  async getPhotoUrls(@Body('cedulas') cedulas: string[], @Req() req: any) {
    const { role, personCedula } = req.user;

    if (!cedulas || cedulas.length === 0) {
      return { urls: {} };
    }

    const affiliates = await this.affiliatesService.findManyByCedulas(cedulas);
    const urls: Record<string, string> = {};

    for (const affiliate of affiliates) {
      if (!affiliate.photoPath) continue;
      // Un Líder solo puede pedir las URLs de SUS propios afiliados
      if (role === 'leader' && affiliate.leaderCedula !== personCedula) continue;

      const url = await photoViewUrl(affiliate.photoPath, affiliate.uploadedAt);
      if (url) urls[affiliate.personCedula] = url;
    }

    return { urls };
  }

  // El Admin o un Revisor aprueban o rechazan: PATCH /affiliates/:cedula/review   body: { "decision": "approved" }
  // También para cambiar una decisión ya tomada, o devolverla a "por validar" (decision: "uploaded").
  @Patch(':cedula/review')
  @Roles('admin', 'reviewer')
  reviewPhoto(@Param('cedula') cedula: string, @Body('decision') decision: ReviewDecision, @Req() req: any) {
    return this.affiliatesService.reviewPhoto(cedula, decision, req.user.personCedula);
  }

  // GET /affiliates/photo-reviews/preview-delete-all — cuántas decisiones de
  // Revisión de Fotos se borrarían, para mostrarlo ANTES de confirmar (ver
  // Configuración). Van ANTES de las rutas :cedula de abajo — si no, "photo-reviews"
  // se leería como si fuera una cédula.
  @Get('photo-reviews/preview-delete-all')
  @Roles('admin')
  previewDeleteAllPhotoReviews() {
    return this.affiliatesService.previewDeleteAllPhotoReviews();
  }

  // DELETE /affiliates/photo-reviews — borra DE VERDAD el historial de
  // decisiones (a diferencia de "Borrar TODO", que las conserva a propósito)
  @Delete('photo-reviews')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar el historial de revisión de fotos')
  deleteAllPhotoReviews() {
    return this.affiliatesService.deleteAllPhotoReviews();
  }

  // Mismo borrado definitivo, acotado a un Líder o a un Coordinador puntual
  @Get('photo-reviews/by-leader/:leaderCedula/preview-delete')
  @Roles('admin')
  previewDeletePhotoReviewsForLeader(@Param('leaderCedula') leaderCedula: string) {
    return this.affiliatesService.previewDeletePhotoReviewsForLeader(leaderCedula);
  }

  @Delete('photo-reviews/by-leader/:leaderCedula')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar el historial de revisión de fotos de un líder')
  deletePhotoReviewsForLeader(@Param('leaderCedula') leaderCedula: string) {
    return this.affiliatesService.deletePhotoReviewsForLeader(leaderCedula);
  }

  @Get('photo-reviews/by-coordinator/:coordinatorCedula/preview-delete')
  @Roles('admin')
  previewDeletePhotoReviewsForCoordinator(@Param('coordinatorCedula') coordinatorCedula: string) {
    return this.affiliatesService.previewDeletePhotoReviewsForCoordinator(coordinatorCedula);
  }

  @Delete('photo-reviews/by-coordinator/:coordinatorCedula')
  @Roles('admin')
  @RequireSecurityCode()
  @BackupBefore('Borrar el historial de revisión de fotos de un coordinador')
  deletePhotoReviewsForCoordinator(@Param('coordinatorCedula') coordinatorCedula: string) {
    return this.affiliatesService.deletePhotoReviewsForCoordinator(coordinatorCedula);
  }

  // Editar datos y/o transferir a otro líder (mismo endpoint: leaderCedula es opcional)
  @Patch(':cedula')
  @Roles('admin', 'supervisor')
  @Sensitive(MOVE_AFFILIATE)
  update(@Param('cedula') cedula: string, @Body() data: any) {
    return this.affiliatesService.update(cedula, data);
  }

  // body (opcional): { reason, note } — el porqué queda en el rastro de eliminados
  @Delete(':cedula')
  @Roles('admin', 'supervisor')
  @Sensitive(DELETE_AFFILIATE)
  async remove(@Param('cedula') cedula: string, @Body() body: { reason?: unknown; note?: unknown } = {}, @Req() req?: any) {
    const { reason, reasonNote } = cleanReason(body?.reason, body?.note);
    return this.affiliatesService.remove(cedula, { byName: await this.whoName(req), reason, reasonNote, source: 'ficha' });
  }
}