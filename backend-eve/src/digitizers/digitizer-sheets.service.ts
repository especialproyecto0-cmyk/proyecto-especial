import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AffiliatesService } from '../affiliates/affiliates.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import type { Campaign } from '../tenancy/campaign.entity.js';
import { normalizeUpper, normalizeUpperRequired } from '../shared/normalize.util.js';
import { cleanAddress, cleanPhone } from '../shared/address-format.js';
import { DigitizerSheet } from './digitizer-sheet.entity.js';
import { DigitizerDraft } from './digitizer-draft.entity.js';
import { cleanExcelColumns, colombiaDay, digitizerMode, savedColumns, type DigitizerMode } from './digitizer-sheets.rules.js';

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
const draftColumns = (data: Partial<DraftData>) => ({
  firstName: normalizeUpperRequired(String(data.firstName ?? '')),
  lastName: normalizeUpperRequired(String(data.lastName ?? '')),
  phone: cleanPhone(data.phone) ?? null,
  phone2: cleanPhone(data.phone2) ?? null,
  email: data.email ? String(data.email).trim() : null,
  address: cleanAddress(data.address) ?? null,
  neighborhood: normalizeUpper(data.neighborhood) ?? null,
  municipality: normalizeUpper(data.municipality) ?? null,
  birthDate: data.birthDate ? String(data.birthDate).slice(0, 10) : null,
  sex: normalizeUpper(data.sex) ?? null,
});

const fullName = (first?: string | null, last?: string | null) => (first ? `${first} ${last ?? ''}`.trim() : '');
const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === '23505';

// Estado de una fila: pendiente (y cómo entraría hoy) o lo que pasó al integrarla
export type RowState = 'new' | 'existing' | 'cross' | 'integrated' | 'integrated-existing' | 'not-integrated' | 'uploaded' | 'discarded';

@Injectable()
export class DigitizerSheetsService {
  constructor(
    @InjectRepository(DigitizerSheet) private readonly sheetsRepository: Repository<DigitizerSheet>,
    @InjectRepository(DigitizerDraft) private readonly draftsRepository: Repository<DigitizerDraft>,
    private readonly affiliatesService: AffiliatesService,
    private readonly tenancy: TenancyService,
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

  async setMode(input: unknown) {
    const c = this.campaign();
    if (input !== 'direct' && input !== 'sheets') throw new BadRequestException('Ese modo no existe');
    if (input === 'sheets' && !c.digitizerSheetsEnabled) throw new ForbiddenException('El modo planilla no está habilitado para tu campaña');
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

  // Super Admin: habilitarlo (o no) para una campaña. Apagarlo no borra
  // nada: lo pendiente lo sigue viendo el Admin para integrarlo o descartarlo.
  async setEnabled(campaignId: number, enabled: unknown) {
    if (!this.tenancy.findCampaign(campaignId)) throw new NotFoundException('Esa campaña no existe');
    if (typeof enabled !== 'boolean') throw new BadRequestException('Falta decir si se prende o se apaga');
    await this.tenancy.updateCampaign(campaignId, { digitizerSheetsEnabled: enabled });
    return { sheetsEnabled: enabled };
  }

  // ================= Al digitar =================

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
  async saveDraft(user: { username: string; name: string }, leaderCedula: string, data: DraftData, now = new Date()) {
    const day = colombiaDay(now);
    const { sheet, created } = await this.openSheet(user, leaderCedula, day);
    try {
      return await this.draftsRepository.save(
        this.draftsRepository.create({
          sheetId: sheet.id,
          personCedula: data.cedula,
          leaderCedula,
          enteredBy: user.username,
          pending: true,
          ...draftColumns(data),
        }),
      );
    } catch (err) {
      if (created) await this.sheetsRepository.delete({ id: sheet.id });
      if (isUniqueViolation(err)) throw new ConflictException('Otro digitador la acaba de digitar en su planilla');
      throw err;
    }
  }

  private async openSheet(user: { username: string; name: string }, leaderCedula: string, day: string) {
    const where = { enteredBy: user.username, leaderCedula, day };
    for (let attempt = 0; ; attempt++) {
      const open = await this.sheetsRepository.findOne({ where: { ...where, status: 'open' }, order: { seq: 'DESC' } });
      if (open) return { sheet: open, created: false };
      const last = await this.sheetsRepository.findOne({ where, order: { seq: 'DESC' } });
      try {
        const sheet = await this.sheetsRepository.save(
          this.sheetsRepository.create({ ...where, enteredByName: user.name, seq: (last?.seq ?? 0) + 1, status: 'open' }),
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

  // Borrar uno suyo pendiente (ej. una cédula mal escrita). Si la planilla
  // queda vacía, se va también.
  async removeDraft(username: string, id: number) {
    const draft = await this.myPendingDraft(username, id);
    await this.draftsRepository.delete({ id });
    const left = await this.draftsRepository.count({ where: { sheetId: draft.sheetId } });
    if (left === 0) await this.sheetsRepository.delete({ id: draft.sheetId, status: 'open' });
    return { ok: true };
  }

  async hasSheets(username: string): Promise<boolean> {
    return (await this.sheetsRepository.count({ where: { enteredBy: username } })) > 0;
  }

  // "Mi trabajo": sus planillas, de la más nueva a la más vieja
  async mySheets(username: string) {
    return this.listSheets({ enteredBy: username });
  }

  async mySheetRows(username: string, sheetId: number) {
    const sheet = await this.sheetsRepository.findOneBy({ id: sheetId });
    if (!sheet || sheet.enteredBy !== username) throw new NotFoundException('No se encontró esa planilla');
    const rows = await this.rows([sheetId]);
    // El teléfono del líder solo le llega si el Admin lo puso en el Excel
    if (this.settings().columns.includes('Teléfono del líder')) return rows;
    return rows.map((r) => ({ ...r, leaderPhone: null }));
  }

  // ================= El Admin =================

  // Las planillas (todas o las de un digitador), con cuántos trae cada una y,
  // si siguen pendientes, cómo entrarían hoy: nuevos, ya estaban, cruces.
  // status: 'open' (por revisar) o 'closed' (integradas y descartadas, las últimas 300)
  async listSheets(filter: { status?: string; enteredBy?: string } = {}) {
    const params: unknown[] = [];
    const where: string[] = [];
    if (filter.enteredBy) {
      params.push(filter.enteredBy);
      where.push(`s."enteredBy" = $${params.length}`);
    }
    if (filter.status === 'open') where.push(`s.status = 'open'`);
    if (filter.status === 'closed') where.push(`s.status <> 'open'`);
    const rows: Array<Record<string, any>> = await this.sheetsRepository.query(
      `SELECT s.id, s."enteredBy", s."enteredByName", s."leaderCedula", s.day, s.seq, s.status, s."createdAt", s."closedAt", s."closedBy",
              lp."firstName" AS "leaderFirst", lp."lastName" AS "leaderLast",
              l."coordinatorCedula", cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast",
              count(d.id)::int AS total,
              (count(d.id) FILTER (WHERE d.pending AND a."personCedula" IS NULL))::int AS "new",
              (count(d.id) FILTER (WHERE d.pending AND a."leaderCedula" = d."leaderCedula"))::int AS existing,
              (count(d.id) FILTER (WHERE d.pending AND a."leaderCedula" <> d."leaderCedula"))::int AS "cross",
              (count(d.id) FILTER (WHERE d.result = 'new'))::int AS "integratedNew",
              (count(d.id) FILTER (WHERE d.result = 'existing'))::int AS "integratedExisting",
              (count(d.id) FILTER (WHERE d.result IN ('cross', 'error')))::int AS "notIntegrated",
              (count(d.id) FILTER (WHERE a."leaderCedula" = d."leaderCedula"))::int AS "inBase",
              min(d."createdAt") AS "firstAt", max(d."createdAt") AS "lastAt"
         FROM digitizer_sheets s
         LEFT JOIN digitizer_drafts d ON d."sheetId" = s.id
         LEFT JOIN affiliates a ON a."personCedula" = d."personCedula"
         LEFT JOIN leaders l ON l."personCedula" = s."leaderCedula"
         LEFT JOIN persons lp ON lp.cedula = s."leaderCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        GROUP BY s.id, lp."firstName", lp."lastName", l."coordinatorCedula", cp."firstName", cp."lastName"
        ORDER BY s.day DESC, max(d."createdAt") DESC NULLS LAST, s.id DESC
        ${filter.status === 'closed' ? 'LIMIT 300' : ''}`,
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
      counts:
        r.status === 'open'
          ? { new: r.new, existing: r.existing, cross: r.cross }
          : { integrated: r.integratedNew, existing: r.integratedExisting, notIntegrated: r.notIntegrated, inBase: r.inBase },
    }));
  }

  async adminSheetRows(idsInput: unknown) {
    const ids = [...new Set((Array.isArray(idsInput) ? idsInput : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (ids.length === 0) throw new BadRequestException('No hay planillas marcadas');
    return this.rows(ids);
  }

  // Las filas de unas planillas, con todo lo que puede salir en el Excel
  private async rows(sheetIds: number[]) {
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
      ...this.rowState(r),
    }));
  }

  private rowState(r: Record<string, any>): { state: RowState; stateDetail: string | null } {
    if (r.pending) {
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
  async integrate(sheetId: number, adminUsername: string, now = new Date()) {
    const sheet = await this.openSheetById(sheetId);
    const drafts = await this.draftsRepository.find({ where: { sheetId, pending: true }, order: { createdAt: 'ASC', id: 'ASC' } });
    const entry = { keepExistingPerson: true, enteredBy: { username: sheet.enteredBy, name: sheet.enteredByName ?? sheet.enteredBy } };
    const counts = { new: 0, existing: 0, cross: 0, error: 0 };
    for (const d of drafts) {
      // Se toma la fila antes de integrarla: si dos integran a la vez, cada una entra una sola vez
      const claimed = await this.draftsRepository.update({ id: d.id, pending: true }, { pending: false });
      if (!claimed.affected) continue;
      let result: 'new' | 'existing' | 'cross' | 'error';
      let message: string | null = null;
      try {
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
          entry,
        );
        result = isNew ? 'new' : 'existing';
      } catch (err) {
        // Ya era de otro líder: AffiliatesService lo deja en el reporte de Cruces y avisa con "Cruzado no ingresado…"
        message = (err as { response?: { message?: string }; message?: string })?.response?.message ?? (err as Error)?.message ?? 'No se pudo';
        result = String(message).startsWith('Cruzado') ? 'cross' : 'error';
      }
      counts[result] += 1;
      await this.draftsRepository.update({ id: d.id }, { result, resultMessage: message });
    }
    await this.sheetsRepository.update({ id: sheetId }, { status: 'integrated', closedAt: now, closedBy: adminUsername });
    return { sheetId, ...counts };
  }

  // Descartar: no entra nada. Las filas quedan (para el Excel y el historial).
  async discard(sheetId: number, adminUsername: string, now = new Date()) {
    return this.closeWithoutBase(sheetId, 'discarded', adminUsername, now);
  }

  // «Ya la subí por Excel»: el Admin la pasó a su Excel maestro y la subió por
  // carga masiva. Se cierra igual, sin tocar la base: integrarla después solo
  // daría "ya estaba" (sin «Digitado por») o cruces de más si corrigió el líder.
  async markUploaded(sheetId: number, adminUsername: string, now = new Date()) {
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
}
