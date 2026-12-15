import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { MovementsService } from '../movements/movements.service.js';
import { AffiliateRemovalsService, removalText, type RemovalInfo } from '../affiliates/affiliate-removals.service.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { AffiliatesService } from '../affiliates/affiliates.service.js';
import { personRoles } from '../shared/person-roles.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { SecurityCodeService } from '../tenancy/security-code.service.js';
import type { Campaign } from '../tenancy/campaign.entity.js';
import { normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';
import { municipalityValue } from '../shared/municipalities.js';
import { cleanAddress, cleanPhone } from '../shared/address-format.js';
import { DigitizerSheet } from './digitizer-sheet.entity.js';
import { DigitizerDraft } from './digitizer-draft.entity.js';
import {
  cedulaSearch,
  cleanExcelColumns,
  colombiaDay,
  digitizerMode,
  foldSearch,
  savedColumns,
  type DigitizerMode,
  type SheetFilter,
} from './digitizer-sheets.rules.js';
import { neighborhoodValue } from '../neighborhoods/neighborhood-registry.js';
import { recordActivity } from './coordinator-activity.js';
import { copyPhoto, deletePhoto, draftSavedKey, draftUploadKey, photoUploadTicket } from '../storage/photo-storage.js';
import { likePattern, searchWords } from '../people/person-search.js';

// Modo planilla. Con él, los afiliados que digitan los Digitadores no entran
// directo a la base: quedan en planillas (una por digitador, líder y día) que
// el Admin revisa. Él decide: bajar el Excel (con las columnas de su carga
// masiva) y subirlo a su manera, o integrarlas desde EVE con un botón. Los
// líderes y coordinadores que digiten siguen entrando directo (son la
// estructura: sin el líder en la base no se le pueden digitar afiliados).
//
// - El Super Admin lo habilita por campaña; el Admin escoge el modo y las
//   columnas del Excel (las mismas para todos sus digitadores).
// - Una cédula pendiente no se repite en otra planilla pendiente: así dos
//   digitadores con la misma planilla en papel no la digitan dos veces.
// - Integrar usa lo mismo que el digitador en modo directo
//   (AffiliatesService.create): no pisa datos de quien ya estaba, deja el
//   "Digitado por" y un cruce queda en el reporte de Cruces.
// Ver DigitizersService para el digitador (lo que ve y cómo guarda).

export interface DraftData {
  cedula: string;
  firstName: string;
  lastName: string;
  phone?: string;
  phone2?: string;
  email?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string;
  birthDate?: string;
  sex?: string;
}

// Lo que se guarda de una persona en la planilla: igual de limpio que en la base
export const draftColumns = (data: Partial<DraftData>) => ({
  firstName: normalizeUpperRequired(String(data.firstName ?? '')),
  lastName: normalizeUpperRequired(String(data.lastName ?? '')),
  phone: cleanPhone(data.phone) ?? null,
  phone2: cleanPhone(data.phone2) ?? null,
  email: data.email ? String(data.email).trim() : null,
  address: cleanAddress(data.address) ?? null,
  neighborhood: neighborhoodValue(data.neighborhood) ?? null,
  municipality: municipalityValue(data.municipality) ?? null,
  birthDate: data.birthDate ? String(data.birthDate).slice(0, 10) : null,
  sex: normalizeUpper(data.sex) ?? null,
});

const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');

// Las planillas con su líder y su coordinador (para filtrar y buscar por nombre)
const SHEETS_FROM = `
  FROM digitizer_sheets s
  LEFT JOIN leaders l ON l."personCedula" = s."leaderCedula"
  LEFT JOIN persons lp ON lp.cedula = s."leaderCedula"
  LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"`;

// Los filtros de la lista; status 'all': las de todos los estados ("Mi trabajo")
type ListFilter = Omit<Partial<SheetFilter>, 'status'> & { status?: 'open' | 'closed' | 'all' };

// Texto sin tildes ni mayúsculas (como foldSearch), en SQL
const FOLD = (expr: string) => `translate(lower(${expr}), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')`;
const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === '23505';

// Estado de una fila: pendiente (y cómo entraría hoy) o lo que pasó al integrarla
// ('to-verify': de un coordinador, todavía sin verificar)
export type RowState = 'new' | 'existing' | 'cross' | 'to-verify' | 'integrated' | 'integrated-existing' | 'not-integrated' | 'uploaded' | 'discarded';

// Lo de un coordinador que entra al integrar: lo que el verificador dejó pasar
const VERIFIED = ['ok', 'unlisted'];
// Al integrar, los que ya se habían eliminado como afiliados no entran, salvo que el Admin los marque (punto 77).
// Quien digitó ve solo esto, sin el porqué (ADR 0008: quien digita no ve la marca).
export const LEFT_OUT = 'left-out';
export const LEFT_OUT_TEXT = 'Lo dejó por fuera el Admin';
// Hasta cuántos se muestran en la ventana de integrar (el resto se cuenta)
export const REMOVED_TO_INTEGRATE_MAX = 500;

// La foto de registro como foto de la persona, solo si no tenía ($1 cédula,
// $2 la foto, $3 cuándo se tomó, $4 quién, $5 la cédula del coordinador)
export const REGISTRY_PHOTO_SQL = `UPDATE persons SET "photoPath" = $2, "photoAt" = $3, "photoByName" = $4, "photoByRole" = $6, "photoByCedula" = $5
  WHERE cedula = $1 AND "photoPath" IS NULL`;

@Injectable()
export class DigitizerSheetsService {
  constructor(
    @InjectRepository(DigitizerSheet) private readonly sheetsRepository: Repository<DigitizerSheet>,
    @InjectRepository(DigitizerDraft) private readonly draftsRepository: Repository<DigitizerDraft>,
    private readonly affiliatesService: AffiliatesService,
    private readonly tenancy: TenancyService,
    // El rastro de los eliminados: en la revisión del Admin, «Eliminado antes» con el porqué
    @Optional() private readonly removals?: AffiliateRemovalsService,
    // «Movimientos» de la campaña (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
    // El código de seguridad (pasar a «Directo a la base»), con el contador de intentos de siempre
    @Optional() private readonly securityCodes?: SecurityCodeService,
  ) {}

  // ================= Configuración =================

  private campaign(): Campaign {
    const id = this.tenancy.currentCampaignId();
    const campaign = id === undefined ? undefined : this.tenancy.findCampaign(id);
    if (!campaign) throw new NotFoundException('No se encontró la campaña');
    return campaign;
  }

  mode(): DigitizerMode {
    return digitizerMode(this.campaign());
  }

  // Lo que ven el Admin (Cargas › Digitadores) y el digitador
  settings() {
    const c = this.campaign();
    return {
      enabled: !!c.digitizerSheetsEnabled,
      mode: digitizerMode(c),
      columns: savedColumns(c.digitizerExcelColumns),
    };
  }

  // Pasar de «En planilla» a «Directo a la base» pide el código de seguridad de la campaña (punto 77): lo
  // digitado entraría sin que nadie lo revise. Volver a planilla no lo pide.
  async setMode(input: unknown, specialCode?: unknown) {
    const c = this.campaign();
    if (input !== 'direct' && input !== 'sheets') throw new BadRequestException('Ese modo no existe');
    if (input === 'sheets' && !c.digitizerSheetsEnabled) throw new ForbiddenException('El modo planilla no está habilitado para tu campaña');
    if (input === 'direct' && digitizerMode(c) === 'sheets') {
      if (!this.securityCodes) throw new ForbiddenException('No se puede revisar el código de seguridad');
      await this.securityCodes.assert(specialCode);
    }
    await this.tenancy.updateCampaign(c.id, { digitizerMode: input });
    return this.settings();
  }

  async setColumns(input: unknown) {
    const c = this.campaign();
    const clean = cleanExcelColumns(input);
    if ('error' in clean) throw new BadRequestException(clean.error);
    await this.tenancy.updateCampaign(c.id, { digitizerExcelColumns: clean.columns });
    return this.settings();
  }

  // Super Admin: habilitarlo (o no) para una campaña. Al prenderlo, la campaña queda «En planilla» de una
  // (punto 77); para pasar a directo, el Admin necesita el código de seguridad. Apagarlo no borra
  // nada: lo pendiente lo sigue viendo el Admin para integrarlo o descartarlo.
  async setEnabled(campaignId: number, enabled: unknown) {
    if (!this.tenancy.findCampaign(campaignId)) throw new NotFoundException('Esa campaña no existe');
    if (typeof enabled !== 'boolean') throw new BadRequestException('Falta decir si se prende o se apaga');
    await this.tenancy.updateCampaign(campaignId, enabled ? { digitizerSheetsEnabled: true, digitizerMode: 'sheets' } : { digitizerSheetsEnabled: false });
    return { sheetsEnabled: enabled, mode: enabled ? 'sheets' : 'direct' };
  }

  // ================= Al digitar =================

  // pendingFor de varias cédulas a la vez (la revisión del Excel sin internet)
  async pendingForMany(cedulas: string[]): Promise<Map<string, { leaderCedula: string; leaderName: string; enteredBy: string; by: string }>> {
    if (cedulas.length === 0) return new Map();
    const rows: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT DISTINCT ON (d."personCedula") d."personCedula", d."leaderCedula", d."enteredBy", s."enteredByName", lp."firstName", lp."lastName"
         FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
        WHERE d.pending AND d."personCedula" = ANY($1)`,
      [cedulas],
    );
    return new Map(
      rows.map((row) => [
        row.personCedula as string,
        { leaderCedula: row.leaderCedula, leaderName: fullName(row.firstName, row.lastName), enteredBy: row.enteredBy, by: row.enteredByName ?? row.enteredBy },
      ]),
    );
  }

  // Si esa cédula ya está en una planilla pendiente: de quién y con qué líder
  async pendingFor(cedula: string): Promise<{ leaderCedula: string; leaderName: string; enteredBy: string; by: string } | null> {
    const [row] = await this.draftsRepository.query(
      `SELECT d."leaderCedula", d."enteredBy", s."enteredByName", lp."firstName", lp."lastName"
         FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
        WHERE d.pending AND d."personCedula" = $1
        LIMIT 1`,
      [cedula],
    );
    if (!row) return null;
    return {
      leaderCedula: row.leaderCedula,
      leaderName: fullName(row.firstName, row.lastName),
      enteredBy: row.enteredBy,
      by: row.enteredByName ?? row.enteredBy,
    };
  }

  // Guarda un afiliado en la planilla de hoy de ese digitador con ese líder
  // (la abre si no hay). Las revisiones (cédula, de quién es…) ya se hicieron.
  // fromCoordinator: lo digita un coordinador (su cédula): queda por verificar.
  async saveDraft(user: { username: string; name: string }, leaderCedula: string, data: DraftData, now = new Date(), fromCoordinator: string | null = null) {
    const day = colombiaDay(now);
    const { sheet, created } = await this.openSheet(user, leaderCedula, day, fromCoordinator);
    try {
      return await this.draftsRepository.save(
        this.draftsRepository.create({
          sheetId: sheet.id,
          personCedula: data.cedula,
          leaderCedula,
          enteredBy: user.username,
          pending: true,
          verifyStatus: fromCoordinator ? 'pending' : null,
          ...draftColumns(data),
        }),
      );
    } catch (err) {
      if (created) await this.sheetsRepository.delete({ id: sheet.id });
      if (isUniqueViolation(err)) throw new ConflictException('Otro digitador la acaba de digitar en su planilla');
      throw err;
    }
  }

  private async openSheet(user: { username: string; name: string }, leaderCedula: string, day: string, fromCoordinator: string | null) {
    const where = { enteredBy: user.username, leaderCedula, day };
    for (let attempt = 0; ; attempt++) {
      const open = await this.sheetsRepository.findOne({ where: { ...where, status: 'open' }, order: { seq: 'DESC' } });
      if (open) return { sheet: open, created: false };
      const last = await this.sheetsRepository.findOne({ where, order: { seq: 'DESC' } });
      try {
        const sheet = await this.sheetsRepository.save(
          this.sheetsRepository.create({ ...where, enteredByName: user.name, seq: (last?.seq ?? 0) + 1, status: 'open', fromCoordinator }),
        );
        return { sheet, created: true };
      } catch (err) {
        // Dos guardados a la vez abrieron la misma: se usa la que quedó
        if (!isUniqueViolation(err) || attempt > 0) throw err;
      }
    }
  }

  // ================= El digitador =================

  // En su planilla de un líder: lo pendiente (lo suyo completo, lo de otros
  // solo el nombre) y cuántos suyos de ese líder ya se integraron.
  async leaderDrafts(username: string, leaderCedula: string) {
    const rows: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT d.*, s."enteredByName", s.day, s.seq
         FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
        WHERE d.pending AND d."leaderCedula" = $1
        ORDER BY d."createdAt" DESC, d.id DESC`,
      [leaderCedula],
    );
    // Lo suyo de este líder que ya se revisó: integrado, o cerrado porque el Admin lo subió por Excel
    const [{ integrated }] = await this.draftsRepository.query(
      `SELECT count(*)::int AS integrated FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId"
        WHERE d."leaderCedula" = $1 AND d."enteredBy" = $2 AND NOT d.pending AND s.status IN ('integrated', 'uploaded')`,
      [leaderCedula, username],
    );
    // Sus planillas abiertas de este líder (normalmente solo la de hoy), para bajar su Excel ahí mismo
    const open = await this.sheetsRepository.find({ where: { enteredBy: username, leaderCedula, status: 'open' }, order: { day: 'DESC', seq: 'DESC' } });
    return {
      integrated,
      openSheets: open.map((s) => ({ id: s.id, day: s.day, seq: s.seq, total: rows.filter((r) => r.sheetId === s.id).length })),
      drafts: rows.map((r) => {
        const mine = r.enteredBy === username;
        const base = { id: r.id, name: fullName(r.firstName, r.lastName), mine, by: mine ? null : (r.enteredByName ?? r.enteredBy), registeredAt: r.createdAt };
        if (!mine) return base;
        return {
          ...base,
          cedula: r.personCedula,
          firstName: r.firstName,
          lastName: r.lastName,
          phone: r.phone,
          phone2: r.phone2,
          email: r.email,
          address: r.address,
          neighborhood: r.neighborhood,
          municipality: r.municipality,
          birthDate: r.birthDate,
          sex: r.sex,
        };
      }),
    };
  }

  private async myPendingDraft(username: string, id: number): Promise<DigitizerDraft> {
    const draft = await this.draftsRepository.findOneBy({ id });
    if (!draft || draft.enteredBy !== username) throw new NotFoundException('No se encontró ese afiliado en tus planillas');
    if (!draft.pending) throw new ForbiddenException('Esa planilla ya se revisó: si hay que corregir algo, lo corrige el admin');
    return draft;
  }

  // Corregir lo suyo mientras la planilla no se haya revisado (la cédula no se cambia)
  async correctDraft(username: string, id: number, input: Partial<DraftData>) {
    const draft = await this.myPendingDraft(username, id);
    const merged = { ...draft, ...Object.fromEntries(Object.entries(input).filter(([k]) => k !== 'cedula')) } as Partial<DraftData>;
    const clean = draftColumns(merged);
    if (!clean.firstName || !clean.lastName) throw new BadRequestException('Faltan los nombres o los apellidos');
    await this.draftsRepository.update({ id }, clean);
    return { ok: true };
  }

  // La foto del registro (opcional), mientras su planilla no se haya
  // revisado: permiso para subirla directo a Amazon y después guardarla. Al
  // integrar la planilla queda como foto de la persona si no tenía. Se sube a un
  // camino que ningún registro usa (draftUploadKey) y al guardarla el servidor la
  // copia a una llave propia (draftSavedKey): un permiso pedido antes de que el
  // Admin integre no cambia la foto de la persona (hallazgo n.º 103).
  async draftPhotoTicket(username: string, id: number) {
    await this.myPendingDraft(username, id);
    return photoUploadTicket(draftUploadKey(id));
  }

  async saveDraftPhoto(username: string, id: number, pathInput: unknown, now = new Date()) {
    const draft = await this.myPendingDraft(username, id);
    if (pathInput !== draftUploadKey(id)) throw new BadRequestException('Foto inválida');
    const saved = draftSavedKey(id);
    if (!(await copyPhoto(pathInput, saved))) throw new BadRequestException('La foto no llegó. Tómala otra vez.');
    await deletePhoto(pathInput).catch(() => undefined);
    // Solo si la planilla sigue sin integrar (el Admin pudo integrarla mientras tanto)
    const done = await this.draftsRepository.update({ id, pending: true }, { photoPath: saved, photoAt: now });
    if (!done.affected) {
      await deletePhoto(saved).catch(() => undefined);
      throw new ForbiddenException('Esa planilla ya se revisó: si hay que corregir algo, lo corrige el admin');
    }
    if (draft.photoPath && draft.photoPath !== saved) await deletePhoto(draft.photoPath).catch(() => undefined);
    return { saved: true };
  }

  // La cédula de la persona de una cuenta (quién puso la foto)
  private async personCedulaOf(username: string): Promise<string | null> {
    const rows: Array<{ personCedula: string | null }> = await this.draftsRepository.query(`SELECT "personCedula" FROM users WHERE username = $1`, [username]);
    return rows[0]?.personCedula ?? null;
  }

  // Borrar uno suyo pendiente (ej. una cédula mal escrita). Si la planilla
  // queda vacía, se va también (y su foto, si tenía).
  async removeDraft(username: string, id: number) {
    const draft = await this.myPendingDraft(username, id);
    await this.draftsRepository.delete({ id });
    if (draft.photoPath) await deletePhoto(draft.photoPath).catch(() => undefined);
    const left = await this.draftsRepository.count({ where: { sheetId: draft.sheetId } });
    if (left === 0) await this.sheetsRepository.delete({ id: draft.sheetId, status: 'open' });
    return { ok: true };
  }

  async hasSheets(username: string): Promise<boolean> {
    return (await this.sheetsRepository.count({ where: { enteredBy: username } })) > 0;
  }

  // "Mi trabajo": sus planillas desde un día (de la más nueva a la más vieja)
  // y cuántas tiene de antes, para «Ver días anteriores»
  async mySheets(username: string, from?: string) {
    // Sin «ya se había eliminado»: eso lo ve el Admin al revisar, no quien digita
    const sheets = await this.listSheets({ status: 'all', order: 'new', enteredBy: username, from }, { removed: false });
    const older = from ? await this.sheetsRepository.count({ where: { enteredBy: username, day: LessThan(from) } }) : 0;
    return { sheets, older };
  }

  async mySheetRows(username: string, sheetId: number) {
    const sheet = await this.sheetsRepository.findOneBy({ id: sheetId });
    if (!sheet || sheet.enteredBy !== username) throw new NotFoundException('No se encontró esa planilla');
    const rows = await this.rows([sheetId], { removed: false });
    // El teléfono del líder solo le llega si el Admin lo puso en el Excel
    if (this.settings().columns.includes('Teléfono del líder')) return rows;
    return rows.map((r) => ({ ...r, leaderPhone: null }));
  }

  // ================= El Admin =================

  // Las condiciones de los filtros (ver parseSheetFilter). ignoreClosed: sin
  // el filtro de integradas / subidas / descartadas (para contar cada una).
  private sheetConditions(f: ListFilter, params: unknown[], ignoreClosed = false): string[] {
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const where: string[] = [];
    if (f.status === 'open') where.push(`s.status = 'open'`);
    if (f.status === 'closed') where.push(f.closed && !ignoreClosed ? `s.status = ${add(f.closed)}` : `s.status <> 'open'`);
    if (f.day) where.push(`s.day = ${add(f.day)}`);
    if (f.from) where.push(`s.day >= ${add(f.from)}`);
    if (f.to) where.push(`s.day <= ${add(f.to)}`);
    if (f.enteredBy) where.push(`s."enteredBy" = ${add(f.enteredBy)}`);
    if (f.source === 'coordinators') where.push(`s."fromCoordinator" IS NOT NULL`);
    if (f.source === 'digitizers') where.push(`s."fromCoordinator" IS NULL`);
    if (f.q) {
      const names = FOLD(`concat_ws(' ', lp."firstName", lp."lastName", cp."firstName", cp."lastName", s."enteredByName")`);
      // Palabra por palabra (ver person-search.ts)
      const conds = [`(${searchWords(f.q).map((w) => `${names} LIKE ${add(likePattern(w))}`).join(' AND ') || 'true'})`];
      // Una cédula: la del líder, o la de un afiliado que está en la planilla
      const cedula = cedulaSearch(f.q);
      if (cedula) {
        const c = add(cedula);
        conds.push(`s."leaderCedula" = ${c}`, `EXISTS (SELECT 1 FROM digitizer_drafts dq WHERE dq."sheetId" = s.id AND dq."personCedula" = ${c})`);
      }
      where.push(`(${conds.join(' OR ')})`);
    }
    return where;
  }

  // Las planillas (con filtros: ver parseSheetFilter), con cuántos trae cada
  // una y, si siguen pendientes, cómo entrarían hoy: nuevos, ya estaban,
  // cruces. La pantalla las pide por día (al abrir cada día).
  // removed: contar lo que ya se había eliminado como afiliado (solo para el Admin; quien digita no lo ve)
  async listSheets(filter: ListFilter, { removed = true }: { removed?: boolean } = {}) {
    const params: unknown[] = [];
    const where = this.sheetConditions(filter, params);
    const dir = filter.order === 'old' ? 'ASC' : 'DESC';
    const rows: Array<Record<string, any>> = await this.sheetsRepository.query(
      `SELECT s.id, s."enteredBy", s."enteredByName", s."leaderCedula", s.day, s.seq, s.status, s."createdAt", s."closedAt", s."closedBy", s."fromCoordinator",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
              l."coordinatorCedula", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              count(d.id)::int AS total,
              (count(d.id) FILTER (WHERE d.pending AND coalesce(d."verifyStatus", '') NOT IN ('pending', 'returned') AND a."personCedula" IS NULL))::int AS "new",
              (count(d.id) FILTER (WHERE d.pending AND coalesce(d."verifyStatus", '') NOT IN ('pending', 'returned') AND a."leaderCedula" = d."leaderCedula"))::int AS existing,
              (count(d.id) FILTER (WHERE d.pending AND coalesce(d."verifyStatus", '') NOT IN ('pending', 'returned') AND a."leaderCedula" <> d."leaderCedula"))::int AS "cross",
              (count(d.id) FILTER (WHERE d.pending AND d."verifyStatus" IN ('pending', 'returned')))::int AS "toVerify",
              (count(d.id) FILTER (WHERE d.pending AND d."verifyStatus" = 'ok'))::int AS "verifiedOk",
              (count(d.id) FILTER (WHERE d.pending AND d."verifyStatus" = 'unlisted'))::int AS "verifiedUnlisted",
              (count(d.id) FILTER (WHERE d."verifyStatus" = 'rejected'))::int AS rejected,
              (count(d.id) FILTER (WHERE d.result = 'new'))::int AS "integratedNew",
              (count(d.id) FILTER (WHERE d.result = 'existing'))::int AS "integratedExisting",
              (count(d.id) FILTER (WHERE d.result IN ('cross', 'error', 'rejected', 'left-out')))::int AS "notIntegrated",
              (count(d.id) FILTER (WHERE a."leaderCedula" = d."leaderCedula"))::int AS "inBase",
              -- Lo que falta integrar y ya se había eliminado como afiliado (ver affiliate_removals)
              ${
                removed
                  ? `(count(d.id) FILTER (WHERE d.pending AND EXISTS (
                SELECT 1 FROM affiliate_removals r WHERE r."personCedula" = d."personCedula" AND r."returnedAt" IS NULL)))::int`
                  : '0'
              } AS "removedBefore",
              min(d."createdAt") AS "firstAt", max(d."createdAt") AS "lastAt"
         ${SHEETS_FROM}
         LEFT JOIN digitizer_drafts d ON d."sheetId" = s.id
         LEFT JOIN affiliates a ON a."personCedula" = d."personCedula"
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        GROUP BY s.id, lp."firstName", lp."lastName", l."coordinatorCedula", cp."firstName", cp."lastName"
        ORDER BY s.day ${dir}, max(d."createdAt") ${dir} NULLS LAST, s.id ${dir}
        LIMIT 2000`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      enteredBy: r.enteredBy,
      enteredByName: r.enteredByName ?? r.enteredBy,
      leaderCedula: r.leaderCedula,
      leaderName: fullName(r.leaderFirst, r.leaderLast),
      coordinatorCedula: r.coordinatorCedula ?? null,
      coordinatorName: fullName(r.coordFirst, r.coordLast),
      day: r.day,
      seq: r.seq,
      status: r.status,
      createdAt: r.createdAt,
      closedAt: r.closedAt,
      closedBy: r.closedBy,
      firstAt: r.firstAt,
      lastAt: r.lastAt,
      total: r.total,
      fromCoordinator: r.fromCoordinator ?? null,
      counts:
        r.status === 'open'
          ? { new: r.new, existing: r.existing, cross: r.cross }
          : { integrated: r.integratedNew, existing: r.integratedExisting, notIntegrated: r.notIntegrated, inBase: r.inBase },
      // Lo que falta integrar y ya se había eliminado como afiliado («2 ya se habían eliminado»)
      removedBefore: r.removedBefore ?? 0,
      // De un coordinador: cómo va la verificación (los integrados también, si ya se integró una parte)
      verify: r.fromCoordinator
        ? { toVerify: r.toVerify, ok: r.verifiedOk, unlisted: r.verifiedUnlisted, rejected: r.rejected, integrated: r.integratedNew + r.integratedExisting }
        : null,
    }));
  }

  // El resumen por día (con los filtros), sin traer las planillas: cuántas,
  // cuántos afiliados y digitadores, y cómo entrarían (o entraron). Además,
  // cuántas hay en cada pestaña y en cada estado de «Revisadas», el día más
  // viejo que sigue sin revisar y los digitadores que tienen planillas.
  async sheetDays(filter: SheetFilter) {
    const params: unknown[] = [];
    const where = this.sheetConditions(filter, params);
    const dir = filter.order === 'old' ? 'ASC' : 'DESC';
    const days: Array<Record<string, any>> = await this.sheetsRepository.query(
      `SELECT s.day, count(DISTINCT s.id)::int AS sheets, count(d.id)::int AS total,
              count(DISTINCT s."enteredBy")::int AS digitizers, min(s."enteredByName") AS "oneDigitizer",
              (count(d.id) FILTER (WHERE d.pending AND coalesce(d."verifyStatus", '') NOT IN ('pending', 'returned') AND a."personCedula" IS NULL))::int AS "new",
              (count(d.id) FILTER (WHERE d.pending AND coalesce(d."verifyStatus", '') NOT IN ('pending', 'returned') AND a."leaderCedula" = d."leaderCedula"))::int AS existing,
              (count(d.id) FILTER (WHERE d.pending AND coalesce(d."verifyStatus", '') NOT IN ('pending', 'returned') AND a."leaderCedula" <> d."leaderCedula"))::int AS "cross",
              (count(d.id) FILTER (WHERE d.pending AND d."verifyStatus" IN ('pending', 'returned')))::int AS "toVerify",
              (count(d.id) FILTER (WHERE d.result = 'new'))::int AS integrated,
              (count(d.id) FILTER (WHERE d.result IN ('cross', 'error', 'rejected', 'left-out')))::int AS "notIntegrated"
         ${SHEETS_FROM}
         LEFT JOIN digitizer_drafts d ON d."sheetId" = s.id
         LEFT JOIN affiliates a ON a."personCedula" = d."personCedula"
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        GROUP BY s.day
        ORDER BY s.day ${dir}`,
      params,
    );

    const statusParams: unknown[] = [];
    const statusWhere = this.sheetConditions({ ...filter, status: 'closed' }, statusParams, true);
    // Las pestañas, el día más viejo y la gente: de los digitadores o de los coordinadores, según se vea
    const source =
      filter.source === 'coordinators' ? `"fromCoordinator" IS NOT NULL` : filter.source === 'digitizers' ? `"fromCoordinator" IS NULL` : 'true';
    const [statuses, [tabs], [oldest], people] = await Promise.all([
      this.sheetsRepository.query(`SELECT s.status, count(*)::int AS n ${SHEETS_FROM} WHERE ${statusWhere.join(' AND ')} GROUP BY s.status`, statusParams),
      this.sheetsRepository.query(
        `SELECT (count(*) FILTER (WHERE status = 'open'))::int AS open, (count(*) FILTER (WHERE status <> 'open'))::int AS closed FROM digitizer_sheets WHERE ${source}`,
      ),
      this.sheetsRepository.query(`SELECT min(day) AS day FROM digitizer_sheets WHERE status = 'open' AND ${source}`),
      // Para escoger el digitador: todos los que tienen planillas (también los que ya se quitaron)
      this.sheetsRepository.query(
        `SELECT "enteredBy" AS username, max("enteredByName") AS name FROM digitizer_sheets WHERE ${source} GROUP BY "enteredBy" ORDER BY 2, 1`,
      ),
    ]);
    const statusCounts = { integrated: 0, uploaded: 0, discarded: 0 } as Record<string, number>;
    for (const r of statuses as Array<{ status: string; n: number }>) statusCounts[r.status] = r.n;
    return {
      days: days.map((r) => ({
        day: r.day,
        sheets: r.sheets,
        total: r.total,
        digitizers: r.digitizers,
        oneDigitizer: r.digitizers === 1 ? r.oneDigitizer : null,
        counts:
          filter.status === 'open'
            ? { new: r.new, existing: r.existing, cross: r.cross, toVerify: r.toVerify }
            : { integrated: r.integrated, notIntegrated: r.notIntegrated },
      })),
      tabs,
      statusCounts,
      oldestOpenDay: oldest?.day ?? null,
      people: (people as Array<{ username: string; name: string | null }>).map((p) => ({ username: p.username, name: p.name ?? p.username })),
    };
  }

  // Lo que tiene sin revisar cada digitador (para avisar antes de quitarlo)
  async openByDigitizer(): Promise<Map<string, { sheets: number; affiliates: number }>> {
    const rows: Array<{ enteredBy: string; sheets: number; affiliates: number }> = await this.sheetsRepository.query(
      `SELECT s."enteredBy", count(DISTINCT s.id)::int AS sheets, count(d.id)::int AS affiliates
         FROM digitizer_sheets s LEFT JOIN digitizer_drafts d ON d."sheetId" = s.id AND d.pending
        WHERE s.status = 'open'
        GROUP BY s."enteredBy"`,
    );
    return new Map(rows.map((r) => [r.enteredBy, { sheets: r.sheets, affiliates: r.affiliates }]));
  }

  async adminSheetRows(idsInput: unknown) {
    const ids = [...new Set((Array.isArray(idsInput) ? idsInput : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (ids.length === 0) throw new BadRequestException('No hay planillas marcadas');
    return this.rows(ids);
  }

  // La ventana «Integrar»: lo que entraría de esas planillas y ya se había eliminado como afiliado (punto 77),
  // con cuándo, dónde y por qué, quién lo digitó y, en las de coordinadores, quién lo aprobó (mine: el mismo
  // Admin, que ya lo decidió). Solo el Admin. Hasta REMOVED_TO_INTEGRATE_MAX filas; total dice cuántos son.
  async removedToIntegrate(idsInput: unknown, adminUsername: string) {
    const ids = cleanIds(idsInput);
    if (ids.length === 0) throw new BadRequestException('No hay planillas marcadas');
    const where = `d."sheetId" = ANY($1) AND d.pending AND s.status = 'open'
          AND (s."fromCoordinator" IS NULL OR d."verifyStatus" IN ('ok', 'unlisted'))
          AND EXISTS (SELECT 1 FROM affiliate_removals r WHERE r."personCedula" = d."personCedula" AND r."returnedAt" IS NULL)`;
    const [rows, [{ total }]] = await Promise.all([
      this.draftsRepository.query(
        `SELECT d.id, d."sheetId", d."personCedula", d."firstName", d."lastName", d."leaderCedula", d."createdAt", d."verifiedBy", d."verifiedByName",
                s."fromCoordinator", s."enteredByName", s."enteredBy",
                lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
                fp."firstName" AS "coordFirst", fp."lastName" AS "coordLast",
                a."leaderCedula" AS "ownerCedula"
           FROM digitizer_drafts d
           JOIN digitizer_sheets s ON s.id = d."sheetId"
           LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
           LEFT JOIN persons fp ON fp.cedula = s."fromCoordinator"
           LEFT JOIN affiliates a ON a."personCedula" = d."personCedula"
          WHERE ${where}
          ORDER BY d."sheetId", d."createdAt", d.id
          LIMIT ${REMOVED_TO_INTEGRATE_MAX}`,
        [ids],
      ) as Promise<Array<Record<string, any>>>,
      this.draftsRepository.query(`SELECT count(*)::int AS total FROM digitizer_drafts d JOIN digitizer_sheets s ON s.id = d."sheetId" WHERE ${where}`, [
        ids,
      ]) as Promise<Array<{ total: number }>>,
    ]);
    const removed = (await this.removals?.openFor(rows.map((r) => r.personCedula))) ?? new Map<string, RemovalInfo>();
    return {
      total,
      rows: rows.map((r) => ({
        id: r.id,
        sheetId: r.sheetId,
        cedula: r.personCedula,
        name: fullName(r.firstName, r.lastName),
        leaderName: fullName(r.leaderFirst, r.leaderLast),
        typedByName: r.fromCoordinator ? fullName(r.coordFirst, r.coordLast) || r.fromCoordinator : (r.enteredByName ?? r.enteredBy),
        fromCoordinator: !!r.fromCoordinator,
        typedAt: r.createdAt,
        verifiedByName: r.verifiedByName ?? null,
        // Lo aprobó el mismo Admin al verificar: entra sin volver a preguntar
        mine: !!r.fromCoordinator && !!r.verifiedBy && r.verifiedBy === adminUsername,
        // Si entrara hoy: nuevo, ya estaba (con ese líder) o cruce (con otro: no entra igual)
        state: !r.ownerCedula ? 'new' : r.ownerCedula === r.leaderCedula ? 'existing' : 'cross',
        removal: removed.has(r.personCedula) ? removalText(removed.get(r.personCedula)!) : 'Ya se había eliminado como afiliado',
      })),
    };
  }

  // Las filas de unas planillas, con todo lo que puede salir en el Excel
  private async rows(sheetIds: number[], { removed: withRemoved = true }: { removed?: boolean } = {}) {
    const rows: Array<Record<string, any>> = await this.draftsRepository.query(
      `SELECT d.*, s."enteredByName", s.day, s.seq, s.status AS "sheetStatus",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast", lp.phone AS "leaderPhone",
              l."coordinatorCedula", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast", g.name AS "groupName",
              a."leaderCedula" AS "ownerCedula", op."firstName" AS "ownerFirst", op."lastName" AS "ownerLast"
         FROM digitizer_drafts d
         JOIN digitizer_sheets s ON s.id = d."sheetId"
         LEFT JOIN leaders l ON l."personCedula" = d."leaderCedula"
         LEFT JOIN persons lp ON lp.cedula = d."leaderCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
         LEFT JOIN coordinators c ON c."personCedula" = l."coordinatorCedula"
         LEFT JOIN groups g ON g.code = c."groupCode"
         LEFT JOIN affiliates a ON a."personCedula" = d."personCedula"
         LEFT JOIN persons op ON op.cedula = a."leaderCedula"
        WHERE d."sheetId" = ANY($1)
        ORDER BY s.day, s.id, d."createdAt", d.id`,
      [sheetIds],
    );
    // Lo que falta integrar y ya se había eliminado como afiliado (el digitador no lo ve; el Admin, sí)
    // y lo que el Admin dejó por fuera por eso (punto 77): el porqué solo lo ve él
    const removed = withRemoved
      ? ((await this.removals?.openFor(rows.filter((r) => r.pending || r.result === LEFT_OUT).map((r) => r.personCedula))) ??
        new Map<string, RemovalInfo>())
      : new Map<string, RemovalInfo>();
    return rows.map((r) => ({
      id: r.id,
      sheetId: r.sheetId,
      day: r.day,
      seq: r.seq,
      cedula: r.personCedula,
      firstName: r.firstName,
      lastName: r.lastName,
      phone: r.phone,
      phone2: r.phone2,
      email: r.email,
      address: r.address,
      neighborhood: r.neighborhood,
      municipality: r.municipality,
      birthDate: r.birthDate,
      sex: r.sex,
      leaderCedula: r.leaderCedula,
      leaderName: fullName(r.leaderFirst, r.leaderLast),
      leaderPhone: r.leaderPhone ?? null,
      coordinatorCedula: r.coordinatorCedula ?? null,
      coordinatorName: fullName(r.coordFirst, r.coordLast),
      groupName: r.groupName ?? null,
      enteredBy: r.enteredBy,
      enteredByName: r.enteredByName ?? r.enteredBy,
      createdAt: r.createdAt,
      // De un coordinador: lo que decidió el verificador
      verifyStatus: r.verifyStatus ?? null,
      verifiedByName: r.verifiedByName ?? null,
      verifiedAt: r.verifiedAt ?? null,
      typedName: r.typedFirstName || r.typedLastName ? fullName(r.typedFirstName ?? r.firstName, r.typedLastName ?? r.lastName) : null,
      removedBefore: r.pending && removed.has(r.personCedula) ? removalText(removed.get(r.personCedula)!) : null,
      ...this.rowState(r),
      ...(withRemoved && r.result === LEFT_OUT
        ? { stateDetail: `Lo dejaste por fuera: ${removed.has(r.personCedula) ? removalText(removed.get(r.personCedula)!) : 'ya se había eliminado como afiliado'}` }
        : {}),
    }));
  }

  private rowState(r: Record<string, any>): { state: RowState; stateDetail: string | null } {
    if (r.pending) {
      if (r.verifyStatus === 'pending') return { state: 'to-verify', stateDetail: null };
      // Devuelto para corregir: todavía no está verificado
      if (r.verifyStatus === 'returned') return { state: 'to-verify', stateDetail: 'devuelto al coordinador para corregir' };
      if (!r.ownerCedula) return { state: 'new', stateDetail: null };
      if (r.ownerCedula === r.leaderCedula) return { state: 'existing', stateDetail: null };
      return { state: 'cross', stateDetail: fullName(r.ownerFirst, r.ownerLast) || r.ownerCedula };
    }
    if (r.result === 'new') return { state: 'integrated', stateDetail: null };
    if (r.result === 'existing') return { state: 'integrated-existing', stateDetail: null };
    if (r.result === 'cross') return { state: 'not-integrated', stateDetail: `cruce con ${fullName(r.ownerFirst, r.ownerLast) || r.ownerCedula || 'otro líder'}` };
    if (r.result) return { state: 'not-integrated', stateDetail: r.resultMessage ?? null };
    if (r.sheetStatus === 'uploaded') return { state: 'uploaded', stateDetail: null };
    return { state: 'discarded', stateDetail: null };
  }

  // Integrar una planilla: cada afiliado entra como si lo hubiera digitado en
  // modo directo (mismas reglas, con su "Digitado por"). Una a la vez: así
  // una tarde entera de planillas no se queda colgada en una sola petición.
  //
  // La de un coordinador: entra solo lo que el verificador dejó pasar (✓ y
  // ⚠); lo que falta por verificar se queda y la planilla sigue abierta.
  //
  // Los que ya se habían eliminado como afiliados (con su rastro abierto) se quedan por fuera: «No entró»,
  // salvo los de letIn (los que el Admin marcó «Que entre igual», por el id de la fila) y, en la de un
  // coordinador, los que aprobó el mismo Admin al verificar (ya lo decidió). Se mira en el momento de
  // integrar: lo que se eliminó mientras tanto también se queda afuera. El rastro sigue abierto: si lo
  // vuelven a digitar, el aviso vuelve a salir.
  async integrate(sheetId: number, adminUsername: string, now = new Date(), letInInput: unknown = []) {
    const sheet = await this.openSheetById(sheetId);
    const letIn = new Set(cleanIds(letInInput));
    const verified = sheet.fromCoordinator ? { verifyStatus: In(VERIFIED) } : {};
    const drafts = await this.draftsRepository.find({ where: { sheetId, pending: true, ...verified }, order: { createdAt: 'ASC', id: 'ASC' } });
    if (sheet.fromCoordinator && drafts.length === 0 && (await this.draftsRepository.countBy({ sheetId, pending: true })) > 0) {
      throw new ConflictException('Todavía no hay nada verificado en esta planilla');
    }
    const enteredBy = { username: sheet.enteredBy, name: sheet.enteredByName ?? sheet.enteredBy };
    const counts = { new: 0, existing: 0, cross: 0, error: 0, leftOut: 0 };
    const removedBefore = (await this.removals?.openFor(drafts.map((d) => d.personCedula))) ?? new Map<string, RemovalInfo>();
    let digitizerCedula: string | null | undefined;
    for (const d of drafts) {
      // Se toma la fila antes de integrarla: si dos integran a la vez, cada una entra una sola vez
      const claimed = await this.draftsRepository.update({ id: d.id, pending: true, ...verified }, { pending: false });
      if (!claimed.affected) continue;
      const decidedByMe = !!sheet.fromCoordinator && !!d.verifiedBy && d.verifiedBy === adminUsername;
      if (removedBefore.has(d.personCedula) && !letIn.has(d.id) && !decidedByMe) {
        counts.leftOut += 1;
        await this.draftsRepository.update({ id: d.id }, { result: LEFT_OUT, resultMessage: LEFT_OUT_TEXT });
        continue;
      }
      let result: 'new' | 'existing' | 'cross' | 'error';
      let message: string | null = null;
      try {
        // Los datos de quien ya tiene un rol no cambian; sin rol, queda con lo digitado (ver personRoles)
        const roles = await personRoles(this.draftsRepository.manager, d.personCedula);
        const { isNew } = await this.affiliatesService.create(
          {
            cedula: d.personCedula,
            firstName: d.firstName,
            lastName: d.lastName,
            phone: d.phone ?? undefined,
            phone2: d.phone2 ?? undefined,
            email: d.email ?? undefined,
            address: d.address ?? undefined,
            neighborhood: d.neighborhood ?? undefined,
            municipality: d.municipality ?? undefined,
            birthDate: d.birthDate ?? undefined,
            sex: d.sex ?? undefined,
            leaderCedula: d.leaderCedula,
          },
          // El Admin integra: ya vio la marca «ya se había eliminado» (y lo dejó entrar)
          { keepExistingPerson: !!roles?.length, enteredBy, seenByAdmin: true, via: 'planilla', returnHow: sheet.fromCoordinator ? 'coordinador' : 'planilla' },
        );
        result = isNew ? 'new' : 'existing';
      } catch (err) {
        // Ya era de otro líder: AffiliatesService lo deja en el reporte de Cruces y avisa con "Cruzado no ingresado…"
        message = (err as { response?: { message?: string }; message?: string })?.response?.message ?? (err as Error)?.message ?? 'No se pudo';
        result = String(message).startsWith('Cruzado') ? 'cross' : 'error';
      }
      counts[result] += 1;
      await this.draftsRepository.update({ id: d.id }, { result, resultMessage: message });
      // La foto que tomó el coordinador (o el digitador) al digitarlo queda
      // como foto de la persona, si no tenía (ver PersonPhotoService). Si eso
      // falla, igual entra.
      if ((result === 'new' || result === 'existing') && d.photoPath) {
        const by = sheet.fromCoordinator ?? (digitizerCedula ??= await this.personCedulaOf(sheet.enteredBy));
        await this.draftsRepository
          .query(REGISTRY_PHOTO_SQL, [d.personCedula, d.photoPath, d.photoAt ?? d.createdAt, enteredBy.name, by, sheet.fromCoordinator ? 'coordinator' : 'digitador'])
          .catch(() => undefined);
      }
    }
    const waiting = sheet.fromCoordinator ? await this.draftsRepository.countBy({ sheetId, pending: true }) : 0;
    if (waiting === 0) await this.sheetsRepository.update({ id: sheetId }, { status: 'integrated', closedAt: now, closedBy: adminUsername });
    // El calendario de actividad del coordinador: lo que quedó en la base
    if (sheet.fromCoordinator && counts.new + counts.existing > 0) {
      await recordActivity(
        this.draftsRepository,
        [{ coordinator: sheet.fromCoordinator, username: adminUsername, role: 'admin', at: now, counts: { integrated: counts.new + counts.existing } }],
        now,
      );
    }
    if (drafts.length > 0)
      await this.movements?.record(this.tenancy.currentCampaignId(), {
        kind: 'integracion',
        title: `Integró la planilla que digitó ${enteredBy.name}`,
        counts: { affiliatesIn: counts.new, existing: counts.existing, crosses: counts.cross, leftOut: counts.leftOut, errors: counts.error, pending: waiting },
      });
    return { sheetId, ...counts, waiting };
  }

  // La de un coordinador queda sin nada por verificar ni por integrar (p. ej.
  // todo lo que quedaba no entró): se cierra sola, no hay nada que integrar.
  async closeIfDone(sheetId: number, by: string, now = new Date()) {
    if ((await this.draftsRepository.countBy({ sheetId, pending: true })) > 0) return;
    if ((await this.draftsRepository.countBy({ sheetId })) === 0) return;
    await this.sheetsRepository.update({ id: sheetId, status: 'open' }, { status: 'integrated', closedAt: now, closedBy: by });
  }

  // Descartar: no entra nada. Las filas quedan (para el Excel y el historial).
  async discard(sheetId: number, adminUsername: string, now = new Date()) {
    return this.closeWithoutBase(sheetId, 'discarded', adminUsername, now);
  }

  // «Ya la subí por Excel»: el Admin la pasó a su Excel maestro y la subió por
  // carga masiva. Se cierra igual, sin tocar la base: integrarla después solo
  // daría "ya estaba" (sin «Digitado por») o cruces de más si corrigió el líder.
  async markUploaded(sheetId: number, adminUsername: string, now = new Date()) {
    const sheet = await this.openSheetById(sheetId);
    if (sheet.fromCoordinator) throw new ConflictException('La planilla de un coordinador se integra después de verificarla, no se sube por Excel');
    return this.closeWithoutBase(sheetId, 'uploaded', adminUsername, now);
  }

  private async closeWithoutBase(sheetId: number, status: 'discarded' | 'uploaded', adminUsername: string, now: Date) {
    await this.openSheetById(sheetId);
    await this.draftsRepository.update({ sheetId, pending: true }, { pending: false });
    await this.sheetsRepository.update({ id: sheetId }, { status, closedAt: now, closedBy: adminUsername });
    return { sheetId };
  }

  private async openSheetById(sheetId: number): Promise<DigitizerSheet> {
    const sheet = await this.sheetsRepository.findOneBy({ id: sheetId });
    if (!sheet) throw new NotFoundException('No se encontró esa planilla');
    if (sheet.status === 'integrated') throw new ConflictException('Esa planilla ya se integró');
    if (sheet.status === 'discarded') throw new ConflictException('Esa planilla ya se descartó');
    if (sheet.status === 'uploaded') throw new ConflictException('Esa planilla ya se cerró como subida por Excel');
    return sheet;
  }

  // Cuántas planillas hay por revisar (para el aviso de Cargas)
  async openCount(): Promise<number> {
    return this.sheetsRepository.count({ where: { status: 'open' } });
  }

  async coordinatorSheetsCount(): Promise<number> {
    return this.sheetsRepository.count({ where: { fromCoordinator: Not(IsNull()) } });
  }
}

// Una lista de ids que llega de la pantalla: enteros positivos, sin repetidos y con tope
export function cleanIds(input: unknown, max = 5000): number[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new BadRequestException('La lista no es válida');
  if (input.length > max) throw new BadRequestException('La lista es demasiado larga');
  return [...new Set(input.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}
