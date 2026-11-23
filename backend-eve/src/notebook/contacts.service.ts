import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { MovementsService } from '../movements/movements.service.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { NotebookContact } from './notebook.entities.js';
import {
  cleanContact,
  cleanContactPatch,
  cleanReject,
  DECIDE_MAX,
  idList,
  REJECT_TEXT,
  SEND_MAX,
  sendProblem,
  stateOf,
  type ContactState,
} from './contacts.rules.js';
import { pageOf } from './notebook.rules.js';
import { NOT_YOURS, authorOf, byLabel, canChange, type NotebookActor } from './notebook-actor.js';
import { likePattern } from '../people/person-search.js';
import { findInParts, inParts } from '../shared/in-parts.js';
import { contactPhotoKey, deletePhoto, isContactPhotoKey, photoThumbUrl, photoUploadTicket, photoViewUrl, thumbKeyOf } from '../storage/photo-storage.js';
import { AffiliatesService } from '../affiliates/affiliates.service.js';
import { AffiliateRemovalsService, removalText } from '../affiliates/affiliate-removals.service.js';
import { cedulaValidationError } from '../shared/validate-cedula.util.js';
import { censusOnSql } from '../census/census-switch.js';

// Contactos de «Mi libreta» del Visor (ver ADR 0009). Lo del Visor va por su ownerUserId; lo del
// Admin («Del Visor») solo ve lo que el Visor le mandó (status 'pending'), nunca su libreta.

const name = (first?: string | null, last?: string | null) => `${first ?? ''} ${last ?? ''}`.trim();
// Lo que llega de la pantalla como texto (un número o un texto; lo demás, vacío)
const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

// Quién es esa cédula en la campaña (k = el contacto) y los nombres que se muestran
const CONTACT_FROM = `
  FROM notebook_contacts k
  LEFT JOIN coordinators co ON co."personCedula" = k.cedula
  LEFT JOIN leaders le ON le."personCedula" = k.cedula
  LEFT JOIN affiliates af ON af."personCedula" = k.cedula
  LEFT JOIN persons alp ON alp.cedula = af."leaderCedula"
  LEFT JOIN persons ldp ON ldp.cedula = k."leaderCedula"
  LEFT JOIN persons adp ON adp.cedula = k."addedLeaderCedula"
  LEFT JOIN meetings mt ON mt.id = k."meetingId"`;
const CONTACT_COLUMNS = `k.*, co."personCedula" IS NOT NULL AS "isCoordinator", le."personCedula" IS NOT NULL AS "isLeader",
  af."personCedula" IS NOT NULL AS "isAffiliate", af."leaderCedula" AS "affiliateLeader",
  nullif(trim(concat_ws(' ', alp."firstName", alp."lastName")), '') AS "affiliateLeaderName",
  nullif(trim(concat_ws(' ', ldp."firstName", ldp."lastName")), '') AS "leaderName",
  nullif(trim(concat_ws(' ', adp."firstName", adp."lastName")), '') AS "addedLeaderName",
  mt.name AS "meetingName"`;
const IN_EVE = `(co."personCedula" IS NOT NULL OR le."personCedula" IS NOT NULL OR af."personCedula" IS NOT NULL)`;

const STATE_SQL: Record<ContactState, string> = {
  all: 'TRUE',
  unsent: `k.status IS NULL AND NOT ${IN_EVE}`,
  pending: `k.status = 'pending'`,
  added: `k.status = 'added'`,
  rejected: `k.status = 'rejected'`,
  inEve: `k.status IS DISTINCT FROM 'pending' AND k.status IS DISTINCT FROM 'added' AND ${IN_EVE}`,
};

type Row = NotebookContact & Record<string, any>;

// «afiliado de Ana Pérez», «líder», «coordinador» (o null: no está en EVE)
export function inEveText(r: Record<string, any>): string | null {
  if (r.isCoordinator) return 'coordinador';
  if (r.isLeader) return 'líder';
  if (r.isAffiliate) return r.affiliateLeaderName ? `afiliado de ${r.affiliateLeaderName}` : 'afiliado';
  return null;
}

@Injectable()
export class ContactsService {
  constructor(
    @InjectRepository(NotebookContact)
    private readonly repo: Repository<NotebookContact>,
    @Optional() private readonly affiliates?: AffiliatesService,
    @Optional() private readonly removals?: AffiliateRemovalsService,
    // «Movimientos» de la campaña (ver ADR 0010)
    @Optional() private readonly movements?: MovementsService,
  ) {}

  // ---- Lo del Visor ----

  // Los de fuera de sus reuniones que todavía no están en Contactos (una sola vez cada uno)
  async syncGuests(ownerUserId: number) {
    await this.repo.query(
      `INSERT INTO notebook_contacts ("ownerUserId", "clientId", "firstName", "lastName", phone, place, note, "meetingId", "guestId", "createdAt", "authorUserId", "authorName")
       SELECT m."ownerUserId", 'g-' || g."clientId", upper(g.name), '', g.phone, left(m.name, 160), g.note, m.id, g.id, g."createdAt", m."authorUserId", m."authorName"
         FROM meeting_guests g JOIN meetings m ON m.id = g."meetingId"
        WHERE m."ownerUserId" = $1
       ON CONFLICT ("ownerUserId", "clientId") DO NOTHING`,
      [ownerUserId],
    );
  }

  // by: quien mira (el auxiliar ve todos los de la libreta, pero cambia solo los suyos).
  // ?by=mine: «Los míos» (los que agregó quien mira)
  async list(ownerUserId: number, query: Record<string, unknown>, by?: NotebookActor) {
    const { search, limit, offset } = pageOf(query);
    if (offset === 0) await this.syncGuests(ownerUserId);
    const state = stateOf(query.state);
    const meetingId = Number.parseInt(text(query.meeting), 10);
    const params: unknown[] = [ownerUserId];
    // «Los míos»: los que agregó quien mira. Su id es un número del servidor (no algo que alguien escribe) y va
    // en el texto, así la lista y los conteos usan los mismos parámetros
    const mineSql = by?.aux && Number.isInteger(by.userId) ? `k."authorUserId" = ${by.userId}` : `k."authorUserId" IS NULL`;
    let where = `k."ownerUserId" = $1`;
    if (query.by === 'mine') where += ` AND ${mineSql}`;
    if (Number.isInteger(meetingId) && meetingId > 0) {
      params.push(meetingId);
      where += ` AND k."meetingId" = $${params.length}`;
    }
    if (search) {
      params.push(likePattern(search));
      const p = `$${params.length}`;
      where += ` AND (k."firstName" ILIKE ${p} OR k."lastName" ILIKE ${p} OR (k."firstName" || ' ' || k."lastName") ILIKE ${p}
                 OR k.phone ILIKE ${p} OR k.cedula ILIKE ${p} OR k.note ILIKE ${p} OR k.place ILIKE ${p})`;
    }
    const [rows, [counts]] = await Promise.all([
      this.repo.query(
        `SELECT ${CONTACT_COLUMNS} ${CONTACT_FROM} WHERE ${where} AND ${STATE_SQL[state]}
          ORDER BY k."createdAt" DESC, k.id DESC LIMIT ${limit} OFFSET ${offset}`,
        params,
      ) as Promise<Row[]>,
      this.repo.query(
        `SELECT count(*)::int AS "all",
                (count(*) FILTER (WHERE ${STATE_SQL.unsent}))::int AS unsent,
                (count(*) FILTER (WHERE ${STATE_SQL.pending}))::int AS pending,
                (count(*) FILTER (WHERE ${STATE_SQL.added}))::int AS added,
                (count(*) FILTER (WHERE ${STATE_SQL.rejected}))::int AS rejected,
                (count(*) FILTER (WHERE ${STATE_SQL.inEve}))::int AS "inEve",
                (count(*) FILTER (WHERE ${mineSql}))::int AS mine,
                (count(*) FILTER (WHERE k."authorUserId" IS NOT NULL))::int AS "byAux"
           ${CONTACT_FROM} WHERE ${where}`,
        params,
      ) as Promise<Array<Record<ContactState, number>>>,
    ]);
    return { rows: await Promise.all(rows.map((r) => this.view(r, by))), total: counts[state], counts };
  }

  private async view(r: Row, by?: NotebookActor) {
    const inEve = inEveText(r);
    return {
      id: r.id,
      clientId: r.clientId,
      firstName: r.firstName,
      lastName: r.lastName,
      name: name(r.firstName, r.lastName),
      phone: r.phone,
      cedula: r.cedula,
      place: r.place,
      note: r.note,
      meetingId: r.meetingId,
      meetingName: r.meetingName ?? null,
      createdAt: r.createdAt,
      thumbUrl: r.photoPath ? await photoThumbUrl(r.photoPath, r.updatedAt) : null,
      photoUrl: r.photoPath ? await photoViewUrl(r.photoPath, r.updatedAt) : null,
      inEve,
      status: r.status,
      leaderCedula: r.leaderCedula,
      leaderName: r.leaderName ?? null,
      sentAt: r.sentAt,
      decidedAt: r.decidedAt,
      rejectReason: r.rejectReason,
      rejectText: r.rejectReason ? (REJECT_TEXT[r.rejectReason] ?? r.rejectReason) : null,
      rejectNote: r.rejectNote,
      addedLeaderName: r.addedLeaderName ?? null,
      // Lo que falta para mandarlo (null: se puede)
      sendProblem: sendProblem({ status: r.status, cedula: r.cedula, firstName: r.firstName, lastName: r.lastName, inEve }),
      // Quién lo agregó y quién lo mandó, si fue un auxiliar del Visor; si quien mira lo puede cambiar
      authorUserId: r.authorUserId ?? null,
      authorName: r.authorName ?? null,
      sentByName: r.sentByName ?? null,
      by: byLabel(by, r),
      canChange: canChange(by, r.authorUserId ?? null),
    };
  }

  // Un auxiliar cambia y borra solo los contactos que agregó él
  private assertCan(by: NotebookActor | undefined, row: { authorUserId: number | null }) {
    if (!canChange(by, row.authorUserId)) throw new ForbiddenException(NOT_YOURS);
  }

  private async mine(ownerUserId: number, id: number): Promise<NotebookContact> {
    const row = await this.repo.findOne({ where: { id, ownerUserId } });
    if (!row) throw new NotFoundException('Ese contacto ya no está');
    return row;
  }

  private async one(ownerUserId: number, id: number, by?: NotebookActor) {
    const [row] = (await this.repo.query(`SELECT ${CONTACT_COLUMNS} ${CONTACT_FROM} WHERE k.id = $1 AND k."ownerUserId" = $2`, [id, ownerUserId])) as Row[];
    if (!row) throw new NotFoundException('Ese contacto ya no está');
    return this.view(row, by);
  }

  async create(ownerUserId: number, body: Record<string, unknown>, by?: NotebookActor) {
    const input = cleanContact(body);
    if ('error' in input) throw new BadRequestException(input.error);
    await this.repo
      .createQueryBuilder()
      .insert()
      .into(NotebookContact)
      .values({ ...input, ownerUserId, ...authorOf(by) })
      .orIgnore()
      .execute();
    const row = await this.repo.findOneOrFail({ where: { ownerUserId, clientId: input.clientId } });
    return this.one(ownerUserId, row.id, by);
  }

  async update(ownerUserId: number, id: number, body: Record<string, unknown>, by?: NotebookActor) {
    const row = await this.mine(ownerUserId, id);
    this.assertCan(by, row);
    if (row.status === 'pending') throw new BadRequestException('Está esperando al admin: retíralo para cambiarlo');
    const patch = cleanContactPatch(body);
    if ('error' in patch) throw new BadRequestException(patch.error);
    if (Object.keys(patch).length) await this.repo.update({ id, ownerUserId }, patch);
    return this.one(ownerUserId, id, by);
  }

  async remove(ownerUserId: number, id: number, by?: NotebookActor) {
    const row = await this.repo.findOne({ where: { id, ownerUserId } });
    if (!row) return { removed: true };
    this.assertCan(by, row);
    await this.repo.delete({ id, ownerUserId });
    if (row.photoPath) await this.removePhotoFiles(row.photoPath);
    return { removed: true };
  }

  // Quitaron a alguien de fuera de una reunión: si no se ha mandado, sale también de Contactos
  async guestRemoved(ownerUserId: number, guestId: number) {
    await this.repo.query(`DELETE FROM notebook_contacts WHERE "ownerUserId" = $1 AND "guestId" = $2 AND status IS NULL`, [ownerUserId, guestId]);
  }

  // Si la cédula ya tiene un rol en EVE (al escribirla en el contacto)
  async check(cedulaInput: unknown) {
    const cedula = text(cedulaInput).replace(/[\s.]/g, '');
    if (cedulaValidationError(cedula)) return { cedula, inEve: null };
    const [row] = (await this.repo.query(
      `SELECT co."personCedula" IS NOT NULL AS "isCoordinator", le."personCedula" IS NOT NULL AS "isLeader",
              af."personCedula" IS NOT NULL AS "isAffiliate",
              nullif(trim(concat_ws(' ', alp."firstName", alp."lastName")), '') AS "affiliateLeaderName"
         FROM (SELECT $1::text AS cedula) k
         LEFT JOIN coordinators co ON co."personCedula" = k.cedula
         LEFT JOIN leaders le ON le."personCedula" = k.cedula
         LEFT JOIN affiliates af ON af."personCedula" = k.cedula
         LEFT JOIN persons alp ON alp.cedula = af."leaderCedula"`,
      [cedula],
    )) as Array<Record<string, any>>;
    return { cedula, inEve: row ? inEveText(row) : null };
  }

  // ---- Foto ----

  async photoTicket(ownerUserId: number, id: number, by?: NotebookActor) {
    this.assertCan(by, await this.mine(ownerUserId, id));
    return photoUploadTicket(contactPhotoKey(id));
  }

  async savePhoto(ownerUserId: number, id: number, photoPath: unknown, by?: NotebookActor) {
    const row = await this.mine(ownerUserId, id);
    this.assertCan(by, row);
    if (!isContactPhotoKey(photoPath, id)) throw new BadRequestException('Foto inválida');
    await this.repo.update({ id, ownerUserId }, { photoPath });
    if (row.photoPath && row.photoPath !== photoPath) await this.removePhotoFiles(row.photoPath);
    return this.one(ownerUserId, id, by);
  }

  async removePhoto(ownerUserId: number, id: number, by?: NotebookActor) {
    const row = await this.mine(ownerUserId, id);
    this.assertCan(by, row);
    if (!row.photoPath) return this.one(ownerUserId, id, by);
    await this.repo.update({ id, ownerUserId }, { photoPath: null });
    await this.removePhotoFiles(row.photoPath);
    return this.one(ownerUserId, id, by);
  }

  private async removePhotoFiles(key: string) {
    // Si Amazon no responde, la foto queda huérfana pero el contacto ya no la usa
    await Promise.all([deletePhoto(key), deletePhoto(thumbKeyOf(key))]).catch(() => undefined);
  }

  // ---- «Pasar a afiliado», uno o varios a la vez ----

  private async assertLeader(leaderInput: unknown): Promise<string> {
    const leaderCedula = text(leaderInput).trim();
    if (!leaderCedula) throw new BadRequestException('Escoge con qué líder quedan');
    const [row] = (await this.repo.query(`SELECT 1 FROM leaders WHERE "personCedula" = $1`, [leaderCedula])) as unknown[];
    if (!row) throw new BadRequestException('Ese líder ya no está en la campaña');
    return leaderCedula;
  }

  // El auxiliar también manda (los suyos y los del Visor): el Admin ve quién lo mandó
  async send(ownerUserId: number, body: Record<string, unknown>, now = new Date(), by?: NotebookActor) {
    const list = idList(body?.ids, SEND_MAX);
    if ('error' in list) throw new BadRequestException(list.error);
    const leaderCedula = await this.assertLeader(body?.leaderCedula);
    const rows = await findInParts(
      list.ids,
      (part) => this.repo.query(`SELECT ${CONTACT_COLUMNS} ${CONTACT_FROM} WHERE k."ownerUserId" = $1 AND k.id = ANY($2)`, [ownerUserId, part]) as Promise<Row[]>,
    );
    const skipped: Array<{ id: number; name: string; reason: string }> = [];
    const ok: number[] = [];
    // La misma cédula dos veces en lo marcado: va solo la primera
    const seen = new Set<string>();
    for (const r of rows) {
      const problem = sendProblem({ status: r.status, cedula: r.cedula, firstName: r.firstName, lastName: r.lastName, inEve: inEveText(r) });
      if (problem) skipped.push({ id: r.id, name: name(r.firstName, r.lastName), reason: problem });
      else if (seen.has(r.cedula as string)) skipped.push({ id: r.id, name: name(r.firstName, r.lastName), reason: 'la cédula está repetida en lo que marcaste' });
      else {
        seen.add(r.cedula as string);
        ok.push(r.id);
      }
    }
    for (const part of inParts(ok, 1000)) {
      await this.repo.update(
        { id: In(part), ownerUserId },
        {
          status: 'pending',
          leaderCedula,
          sentAt: now,
          sentByUserId: by?.aux ? by.userId : null,
          sentByName: by?.aux ? by.name.slice(0, 160) : null,
          decidedAt: null,
          decidedByName: null,
          rejectReason: null,
          rejectNote: null,
          addedLeaderCedula: null,
        },
      );
    }
    const missing = list.ids.length - rows.length;
    return { sent: ok.length, skipped, missing };
  }

  // Retirar lo que todavía espera al Admin (el auxiliar, solo lo que mandó él)
  async withdraw(ownerUserId: number, body: Record<string, unknown>, by?: NotebookActor) {
    const list = idList(body?.ids, SEND_MAX);
    if ('error' in list) throw new BadRequestException(list.error);
    let withdrawn = 0;
    for (const part of inParts(list.ids, 1000)) {
      const where = { id: In(part), ownerUserId, status: 'pending' as const, ...(by?.aux ? { sentByUserId: by.userId } : {}) };
      withdrawn += (await this.repo.update(where, { status: null, sentAt: null, leaderCedula: null, sentByUserId: null, sentByName: null })).affected ?? 0;
    }
    return { withdrawn };
  }

  // ---- Lo del Admin («Del Visor») ----

  pendingCount(): Promise<number> {
    return this.repo.count({ where: { status: 'pending' } });
  }

  async pending(query: Record<string, unknown>) {
    const { search, limit, offset } = pageOf(query);
    const params: unknown[] = [];
    let where = `k.status = 'pending'`;
    const visor = Number.parseInt(text(query.visor), 10);
    if (Number.isInteger(visor) && visor > 0) {
      params.push(visor);
      where += ` AND k."ownerUserId" = $${params.length}`;
    }
    if (search) {
      params.push(likePattern(search));
      const p = `$${params.length}`;
      where += ` AND (k."firstName" ILIKE ${p} OR k."lastName" ILIKE ${p} OR (k."firstName" || ' ' || k."lastName") ILIKE ${p} OR k.cedula ILIKE ${p} OR k.phone ILIKE ${p})`;
    }
    const [rows, [{ total }], visors] = await Promise.all([
      this.repo.query(
        `SELECT ${CONTACT_COLUMNS}, u.username AS "visorUsername", nullif(trim(concat_ws(' ', up."firstName", up."lastName")), '') AS "visorName",
                (SELECT count(*)::int FROM notebook_contacts d WHERE d.status = 'pending' AND d.cedula = k.cedula) AS "sameCedula"
           ${CONTACT_FROM}
           LEFT JOIN users u ON u.id = k."ownerUserId"
           LEFT JOIN persons up ON up.cedula = u."personCedula"
          WHERE ${where}
          ORDER BY k."sentAt" ASC, k.id ASC LIMIT ${limit} OFFSET ${offset}`,
        params,
      ) as Promise<Row[]>,
      this.repo.query(`SELECT count(*)::int AS total ${CONTACT_FROM} WHERE ${where}`, params) as Promise<Array<{ total: number }>>,
      this.repo.query(
        `SELECT k."ownerUserId" AS id, u.username, nullif(trim(concat_ws(' ', up."firstName", up."lastName")), '') AS name, count(*)::int AS pending
           FROM notebook_contacts k LEFT JOIN users u ON u.id = k."ownerUserId" LEFT JOIN persons up ON up.cedula = u."personCedula"
          WHERE k.status = 'pending' GROUP BY k."ownerUserId", u.username, up."firstName", up."lastName" ORDER BY 3`,
      ) as Promise<Array<{ id: number; username: string; name: string | null; pending: number }>>,
    ]);
    const cedulas = rows.map((r) => r.cedula).filter((c): c is string => Boolean(c));
    const [census, removed] = await Promise.all([this.censusOf(cedulas), this.removals?.openFor(cedulas) ?? Promise.resolve(new Map())]);
    return {
      total,
      visors,
      rows: await Promise.all(
        rows.map(async (r) => {
          const inEve = inEveText(r);
          const vote = census?.get(r.cedula as string);
          const removal = removed.get(r.cedula as string);
          return {
            id: r.id,
            name: name(r.firstName, r.lastName),
            firstName: r.firstName,
            lastName: r.lastName,
            cedula: r.cedula,
            phone: r.phone,
            place: r.place,
            note: r.note,
            thumbUrl: r.photoPath ? await photoThumbUrl(r.photoPath, r.updatedAt) : null,
            photoUrl: r.photoPath ? await photoViewUrl(r.photoPath, r.updatedAt) : null,
            sentAt: r.sentAt,
            visorName: r.visorName ?? r.visorUsername ?? 'Visor',
            // Si lo mandó un auxiliar del Visor: «La mandó Ana Rojas, auxiliar de Carlos Pérez»
            sentByName: r.sentByName ?? null,
            leaderCedula: r.leaderCedula,
            leaderName: r.leaderName ?? null,
            // La revisión: lo que el Admin mira antes de agregar
            inEve,
            census: census ? (vote ? { found: true, mesa: vote.mesa } : { found: false, mesa: null }) : null,
            removedBefore: removal ? removalText(removal) : null,
            repeated: Number(r.sameCedula) > 1,
          };
        }),
      ),
    };
  }

  // Si sale en el censo (null: esta base no tiene censo cargado, o el Super Admin le quitó el
  // censo a la campaña, punto 67: no se dice nada)
  private async censusOf(cedulas: string[]): Promise<Map<string, { mesa: string | null }> | null> {
    const campaignId = tenantStorage.getStore()?.campaignId ?? null;
    const [{ loaded }] = (await this.repo
      .query(`SELECT EXISTS (SELECT 1 FROM census_records) AND (${censusOnSql('$1::int')}) AS loaded`, [campaignId])
      .catch(() => [{ loaded: false }])) as Array<{ loaded: boolean }>;
    if (!loaded) return null;
    if (cedulas.length === 0) return new Map();
    const rows = (await this.repo.query(`SELECT cedula, mesa FROM census_records WHERE cedula = ANY($1)`, [cedulas])) as Array<{ cedula: string; mesa: string | null }>;
    return new Map(rows.map((r) => [r.cedula, { mesa: r.mesa }]));
  }

  // «Agregar» (uno o varios): cada uno entra como afiliado del líder que dice (el del Visor, o el que
  // cambió el Admin), con las reglas de siempre. «Digitado por <Visor> (Visor)».
  async add(body: Record<string, unknown>, adminName: string, now = new Date()) {
    if (!this.affiliates) throw new BadRequestException('No disponible');
    const items = Array.isArray(body?.items) ? (body.items as Array<Record<string, unknown>>) : [];
    const list = idList(
      items.map((i) => i?.id),
      DECIDE_MAX,
    );
    if ('error' in list) throw new BadRequestException(list.error);
    const leaderOf = new Map(items.map((i) => [Number(i?.id), typeof i?.leaderCedula === 'string' ? i.leaderCedula.trim() : '']));
    const rows = (await this.repo.query(
      `SELECT k.*, u.username AS "visorUsername", nullif(trim(concat_ws(' ', up."firstName", up."lastName")), '') AS "visorName"
         FROM notebook_contacts k LEFT JOIN users u ON u.id = k."ownerUserId" LEFT JOIN persons up ON up.cedula = u."personCedula"
        WHERE k.id = ANY($1) AND k.status = 'pending'`,
      [list.ids],
    )) as Row[];
    const results: Array<{ id: number; name: string; ok: boolean; message: string | null }> = [];
    // Para «Movimientos»: cuántos entraron y de qué Visor (solo números y su nombre)
    const tally = { affiliatesIn: 0, existing: 0, crosses: 0, errors: 0 };
    const visors = new Set<string>();
    for (const r of rows) {
      const leaderCedula = leaderOf.get(r.id) || r.leaderCedula || '';
      const who = name(r.firstName, r.lastName);
      const visorName = r.visorName ?? r.visorUsername ?? 'Visor';
      try {
        await this.assertLeader(leaderCedula);
        const { isNew } = await this.affiliates.create(
          { cedula: r.cedula as string, firstName: r.firstName, lastName: r.lastName, phone: r.phone ?? undefined, leaderCedula },
          {
            enteredBy: { username: r.visorUsername ?? 'visor', name: r.sentByName ? `${r.sentByName} (auxiliar de ${visorName})` : `${visorName} (Visor)` },
            seenByAdmin: true,
            via: 'visor',
          },
        );
        tally[isNew ? 'affiliatesIn' : 'existing']++;
        visors.add(visorName);
        await this.repo.update(
          { id: r.id },
          { status: 'added', addedLeaderCedula: leaderCedula, decidedAt: now, decidedByName: adminName.slice(0, 160), rejectReason: null, rejectNote: null },
        );
        results.push({ id: r.id, name: who, ok: true, message: null });
      } catch (err) {
        const message = String((err as { response?: { message?: string } })?.response?.message ?? (err as Error)?.message ?? 'No se pudo');
        // Ya era de otro líder: queda en Cruces y el Visor ve por qué no entró
        if (message.startsWith('Cruzado')) {
          await this.repo.update({ id: r.id }, { status: 'rejected', rejectReason: 'cruce', rejectNote: message.slice(0, 300), decidedAt: now, decidedByName: adminName.slice(0, 160) });
        }
        tally[message.startsWith('Cruzado') ? 'crosses' : 'errors']++;
        visors.add(visorName);
        results.push({ id: r.id, name: who, ok: false, message });
      }
    }
    if (rows.length > 0)
      await this.movements?.record(tenantStorage.getStore()?.campaignId, {
        kind: 'integracion',
        title: `Agregó contactos del Visor (${[...visors].slice(0, 3).join(', ')}${visors.size > 3 ? ` y ${visors.size - 3} más` : ''})`,
        counts: tally,
      });
    return { added: results.filter((r) => r.ok).length, results, missing: list.ids.length - rows.length };
  }

  // «No agregar» (uno o varios), con el motivo: el contacto sigue en la libreta del Visor
  async reject(body: Record<string, unknown>, adminName: string, now = new Date()) {
    const list = idList(body?.ids, DECIDE_MAX);
    if ('error' in list) throw new BadRequestException(list.error);
    const why = cleanReject(body);
    if ('error' in why) throw new BadRequestException(why.error);
    const { affected } = await this.repo.update(
      { id: In(list.ids), status: 'pending' },
      { status: 'rejected', rejectReason: why.reason, rejectNote: why.note, decidedAt: now, decidedByName: adminName.slice(0, 160) },
    );
    return { rejected: affected ?? 0 };
  }
}
