import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto } from './notebook.entities.js';
import {
  bestRole,
  cleanGroups,
  cleanGuest,
  cleanMarks,
  cleanMeetingInput,
  cleanMeetingPatch,
  colombiaDayRange,
  colombiaToday,
  daysFilter,
  detailOf,
  hasAnyGroup,
  isPersonKey,
  listSummary,
  MAX_ATTENDEES,
  MAX_PHOTOS,
  mergeCandidates,
  pageOf,
  PRIORITY,
  type Candidate,
  type ListGroups,
} from './notebook.rules.js';
import { canUseSearchIndex, likePattern, normText, numberedParams, personNameOrder, personSearchCondition, wordsCondition } from '../people/person-search.js';
import { NOT_YOURS, authorOf, byLabel, canChange, type NotebookActor } from './notebook-actor.js';
import { ROWS_PER_INSERT, inParts } from '../shared/in-parts.js';
import {
  deletePhoto,
  isMeetingPhotoKey,
  meetingPhotoKey,
  photoThumbUrl,
  photoUploadTicket,
  photoViewUrl,
  thumbKeyOf,
} from '../storage/photo-storage.js';

const nameOf = (first?: string | null, last?: string | null) => `${first ?? ''} ${last ?? ''}`.trim();

// Quién es cada cédula en la campaña, con lo que se muestra en la lista
const DESCRIBE_SQL = `
  SELECT p.cedula, p."firstName", p."lastName", p.phone,
         c."personCedula" IS NOT NULL AS "isCoordinator",
         l."personCedula" IS NOT NULL AS "isLeader",
         a."personCedula" IS NOT NULL AS "isAffiliate",
         (SELECT count(*)::int FROM leaders x WHERE x."coordinatorCedula" = p.cedula) AS leaders,
         (SELECT count(*)::int FROM affiliates y WHERE y."leaderCedula" = p.cedula) AS affiliates,
         l."coordinatorCedula" AS "leaderCoordinator",
         lc."firstName" AS "lcFirst", lc."lastName" AS "lcLast",
         ap."firstName" AS "alFirst", ap."lastName" AS "alLast",
         ac."firstName" AS "acFirst", ac."lastName" AS "acLast"
    FROM persons p
    LEFT JOIN coordinators c ON c."personCedula" = p.cedula
    LEFT JOIN leaders l ON l."personCedula" = p.cedula
    LEFT JOIN persons lc ON lc.cedula = l."coordinatorCedula"
    LEFT JOIN affiliates a ON a."personCedula" = p.cedula
    LEFT JOIN persons ap ON ap.cedula = a."leaderCedula"
    LEFT JOIN leaders al ON al."personCedula" = a."leaderCedula"
    LEFT JOIN persons ac ON ac.cedula = al."coordinatorCedula"`;

type Described = Record<string, any>;

function fromDescribed(r: Described, priority: number): Candidate {
  const role = bestRole({ coordinator: r.isCoordinator, leader: r.isLeader, affiliate: r.isAffiliate });
  const leaderName = nameOf(r.alFirst, r.alLast) || null;
  return {
    personCedula: r.cedula,
    name: nameOf(r.firstName, r.lastName) || r.cedula,
    phone: r.phone || null,
    role,
    detail: detailOf(role, { leaders: r.leaders, affiliates: r.affiliates, leaderName }),
    groupCedula: null,
    groupName: null,
    coordinatorName: role === 'leader' ? nameOf(r.lcFirst, r.lcLast) || null : role === 'affiliate' ? nameOf(r.acFirst, r.acLast) || null : null,
    priority,
  };
}

// Los botones de Reuniones ($2 = ahora, $3 = comienzo de hoy, $4 = comienzo de mañana, en Colombia)
const MEETING_WHEN: Record<string, string> = {
  upcoming: `m."startsAt" >= $2`,
  today: `m."startsAt" >= $3 AND m."startsAt" < $4`,
  past: `m."startsAt" < $3`,
  unfinished: `m."finishedAt" IS NULL AND m."startsAt" < $3`,
};

const ATTENDEE_COLUMNS =`a."personCedula" AS cedula, a.name, a.phone, a.role, a.detail, a."groupCedula", a."groupName", a."coordinatorName", a."arrivedAt", a."markedAt"`;

@Injectable()
export class MeetingsService {
  constructor(
    @InjectRepository(Meeting)
    private readonly meetingsRepository: Repository<Meeting>,
    @InjectRepository(MeetingAttendee)
    private readonly attendeesRepository: Repository<MeetingAttendee>,
    @InjectRepository(MeetingGuest)
    private readonly guestsRepository: Repository<MeetingGuest>,
    @InjectRepository(MeetingPhoto)
    private readonly photosRepository: Repository<MeetingPhoto>,
  ) {}

  // ---- La lista de reuniones ----

  // Las reuniones con sus filtros, de a 30: cuántas hay en cada botón (Próximas,
  // Hoy, Pasadas, Sin terminar), el resumen de lo filtrado y los lugares más usados
  // by: quien mira (para «Creada por …» y si la puede cambiar)
  async list(ownerUserId: number, query: Record<string, unknown>, now = new Date(), by?: NotebookActor) {
    const { search, limit, offset } = pageOf(query);
    const { from: todayStart, to: tomorrowStart } = colombiaDayRange(colombiaToday(now));
    const params: unknown[] = [ownerUserId, now, todayStart, tomorrowStart];
    const parts = [`m."ownerUserId" = $1`, `$2::timestamptz IS NOT NULL AND $3::timestamptz IS NOT NULL AND $4::timestamptz IS NOT NULL`];
    // Palabra por palabra y sin tildes: en la reunión (nombre y lugar) o en una persona de la lista (ver person-search.ts)
    const add = numberedParams(params);
    const inMeeting = wordsCondition(normText('m.name', 'm.place'), search, add);
    const inList = wordsCondition(normText('a.name', 'a."personCedula"'), search, add);
    if (inMeeting && inList)
      parts.push(`(${inMeeting} OR EXISTS (SELECT 1 FROM meeting_attendees a WHERE a."meetingId" = m.id AND ${inList}))`);
    if (isPersonKey(query.coordinator)) {
      params.push(query.coordinator);
      const p = `$${params.length}`;
      parts.push(`EXISTS (SELECT 1 FROM meeting_attendees a WHERE a."meetingId" = m.id AND (a."personCedula" = ${p} OR a."groupCedula" = ${p}
        OR a."personCedula" IN (SELECT "personCedula" FROM leaders WHERE "coordinatorCedula" = ${p})))`);
    }
    if (query.attendance === 'low') parts.push(`m."startsAt" < $2 AND c.total > 0 AND c.here * 2 < c.total`);
    if (query.photos === 'with') parts.push(`c.photos > 0`);
    if (query.photos === 'without') parts.push(`c.photos = 0`);
    if (typeof query.place === 'string' && query.place.trim()) {
      params.push(query.place.trim().slice(0, 120));
      parts.push(`lower(m.place) = lower($${params.length})`);
    }
    const days = daysFilter({ from: query.from, to: query.to }, now);
    if (days.from) {
      params.push(days.from);
      parts.push(`m."startsAt" >= $${params.length}`);
    }
    if (days.to) {
      params.push(days.to);
      parts.push(`m."startsAt" < $${params.length}`);
    }
    const whenKey = typeof query.when === 'string' && query.when in MEETING_WHEN ? query.when : null;
    const base = parts.join(' AND ');
    const where = whenKey ? `${base} AND ${MEETING_WHEN[whenKey]}` : base;
    const from = `FROM meetings m CROSS JOIN LATERAL (
        SELECT (SELECT count(*)::int FROM meeting_attendees a WHERE a."meetingId" = m.id) AS total,
               (SELECT count(*)::int FROM meeting_attendees a WHERE a."meetingId" = m.id AND a."arrivedAt" IS NOT NULL) AS here,
               (SELECT count(*)::int FROM meeting_guests g WHERE g."meetingId" = m.id) AS guests,
               (SELECT count(*)::int FROM meeting_photos f WHERE f."meetingId" = m.id) AS photos) c`;
    const order = whenKey === 'upcoming' ? `m."startsAt", m.id` : `m."startsAt" DESC, m.id DESC`;
    const [rows, [counts], [summary], places] = await Promise.all([
      this.meetingsRepository.query(
        `SELECT m.id, m.name, m.place, m."startsAt", m."finishedAt", c.total, c.here, c.guests, c.photos, m."authorUserId", m."authorName"
           ${from} WHERE ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      this.meetingsRepository.query(
        `SELECT count(*)::int AS "all", ${Object.entries(MEETING_WHEN)
          .map(([key, sql]) => `count(*) FILTER (WHERE ${sql})::int AS "${key}"`)
          .join(', ')}
           ${from} WHERE ${base}`,
        params,
      ) as Promise<Array<Record<string, number>>>,
      this.meetingsRepository.query(
        `SELECT count(*)::int AS meetings, coalesce(sum(c.photos), 0)::int AS photos,
                round(avg(c.here * 100.0 / c.total) FILTER (WHERE c.total > 0 AND m."startsAt" < $2))::int AS "avgPct"
           ${from} WHERE ${where}`,
        params,
      ) as Promise<Array<{ meetings: number; photos: number; avgPct: number | null }>>,
      this.meetingsRepository.query(
        `SELECT place, count(*)::int AS meetings FROM meetings WHERE "ownerUserId" = $1 AND place <> ''
          GROUP BY place ORDER BY count(*) DESC, place LIMIT 12`,
        [ownerUserId],
      ) as Promise<Array<{ place: string; meetings: number }>>,
    ]);
    const view = (r: { authorUserId: number | null; authorName: string | null }) => ({ ...r, by: byLabel(by, r), canChange: canChange(by, r.authorUserId) });
    return { rows: (rows as Array<{ authorUserId: number | null; authorName: string | null }>).map(view), total: summary.meetings, counts, summary, places };
  }

  private async mine(ownerUserId: number, id: number): Promise<Meeting> {
    const meeting = await this.meetingsRepository.findOne({ where: { id, ownerUserId } });
    if (!meeting) throw new NotFoundException('Esa reunión ya no está');
    return meeting;
  }

  // Un auxiliar no puede cambiar ni borrar lo que no creó (ver notebook-actor.ts)
  private assertCan(by: NotebookActor | undefined, authorUserId: number | null) {
    if (!canChange(by, authorUserId)) throw new ForbiddenException(NOT_YOURS);
  }

  // La reunión con toda su lista (para pasar lista, también sin señal). canChange: si quien
  // mira puede cambiarla o borrarla (el auxiliar, solo las suyas)
  async detail(ownerUserId: number, id: number, by?: NotebookActor) {
    const meeting = await this.mine(ownerUserId, id);
    const [attendees, guests, photoRows] = await Promise.all([
      this.attendeesRepository.query(`SELECT ${ATTENDEE_COLUMNS} FROM meeting_attendees a WHERE a."meetingId" = $1 ORDER BY a.id`, [id]),
      this.guestsRepository.find({ where: { meetingId: id }, order: { id: 'ASC' } }),
      this.photosRepository.find({ where: { meetingId: id }, order: { id: 'ASC' } }),
    ]);
    const photos = await Promise.all(
      photoRows.map(async (p) => ({
        id: p.id,
        createdAt: p.createdAt,
        thumbUrl: await photoThumbUrl(p.photoPath, p.createdAt),
        url: await photoViewUrl(p.photoPath, p.createdAt),
        authorName: p.authorName,
        canRemove: canChange(by, meeting.authorUserId) || canChange(by, p.authorUserId),
      })),
    );
    return {
      meeting: {
        id: meeting.id,
        name: meeting.name,
        place: meeting.place,
        startsAt: meeting.startsAt,
        finishedAt: meeting.finishedAt,
        authorUserId: meeting.authorUserId,
        authorName: meeting.authorName,
        by: byLabel(by, meeting),
        canChange: canChange(by, meeting.authorUserId),
      },
      attendees,
      guests: guests.map((g) => ({ id: g.id, clientId: g.clientId, name: g.name, phone: g.phone, note: g.note, createdAt: g.createdAt })),
      photos,
    };
  }

  // ---- Armar la lista ----

  private async describe(cedulas: string[], extraWhere = ''): Promise<Described[]> {
    if (cedulas.length === 0) return [];
    return this.meetingsRepository.query(`${DESCRIBE_SQL} WHERE p.cedula = ANY($1) ${extraWhere}`, [cedulas]);
  }

  private async candidates(ownerUserId: number, groups: ListGroups): Promise<Candidate[]> {
    const out: Candidate[] = [];
    // «Líderes de…»: sus líderes (y el coordinador, si se pidió), en el grupo de ese coordinador
    if (groups.leadersOf.length > 0) {
      const coordinators = await this.describe(groups.leadersOf, `AND c."personCedula" IS NOT NULL`);
      const groupName = new Map(coordinators.map((c) => [c.cedula as string, nameOf(c.firstName, c.lastName) || (c.cedula as string)]));
      const leaders: Described[] = await this.meetingsRepository.query(
        `SELECT l."personCedula" AS cedula, p."firstName", p."lastName", p.phone, l."coordinatorCedula" AS "groupCedula",
                (SELECT count(*)::int FROM affiliates y WHERE y."leaderCedula" = l."personCedula") AS affiliates
           FROM leaders l LEFT JOIN persons p ON p.cedula = l."personCedula"
          WHERE l."coordinatorCedula" = ANY($1)`,
        [[...groupName.keys()]],
      );
      for (const l of leaders) {
        out.push({
          personCedula: l.cedula,
          name: nameOf(l.firstName, l.lastName) || l.cedula,
          phone: l.phone || null,
          role: 'leader',
          detail: detailOf('leader', { affiliates: l.affiliates }),
          groupCedula: l.groupCedula,
          groupName: groupName.get(l.groupCedula) ?? null,
          coordinatorName: groupName.get(l.groupCedula) ?? null,
          priority: PRIORITY.leadersOf,
        });
      }
      if (groups.withCoordinator) {
        for (const c of coordinators) {
          out.push({ ...fromDescribed(c, PRIORITY.leadersOf), role: 'coordinator', groupCedula: c.cedula, groupName: groupName.get(c.cedula) ?? null });
        }
      }
    }
    // Coordinadores solos (sin sus líderes)
    if (groups.allCoordinators || groups.coordinators.length > 0) {
      const rows: Described[] = groups.allCoordinators
        ? await this.meetingsRepository.query(`${DESCRIBE_SQL} WHERE c."personCedula" IS NOT NULL`)
        : await this.describe(groups.coordinators, `AND c."personCedula" IS NOT NULL`);
      for (const c of rows) out.push({ ...fromDescribed(c, PRIORITY.coordinators), role: 'coordinator' });
    }
    // «Copiar otra reunión»: la misma lista (con lo que decía ese día)
    if (groups.copyFrom) {
      await this.mine(ownerUserId, groups.copyFrom);
      const rows: Described[] = await this.attendeesRepository.query(`SELECT ${ATTENDEE_COLUMNS} FROM meeting_attendees a WHERE a."meetingId" = $1`, [
        groups.copyFrom,
      ]);
      for (const r of rows) {
        out.push({
          personCedula: r.cedula,
          name: r.name,
          phone: r.phone,
          role: r.role,
          detail: r.detail,
          groupCedula: r.groupCedula,
          groupName: r.groupName,
          coordinatorName: r.coordinatorName,
          priority: PRIORITY.copy,
        });
      }
    }
    // Personas sueltas: cualquiera con rol en la campaña
    if (groups.people.length > 0) {
      const rows = await this.describe(groups.people, `AND (c."personCedula" IS NOT NULL OR l."personCedula" IS NOT NULL OR a."personCedula" IS NOT NULL)`);
      for (const r of rows) out.push(fromDescribed(r, PRIORITY.people));
    }
    return mergeCandidates(out);
  }

  private async resolve(ownerUserId: number, groupsInput: unknown) {
    const groups = cleanGroups(groupsInput);
    if ('error' in groups) throw new BadRequestException(groups.error);
    const list = await this.candidates(ownerUserId, groups);
    if (list.length > MAX_ATTENDEES) {
      throw new BadRequestException(
        `La lista quedaría de ${list.length.toLocaleString('es-CO')} personas: el máximo es ${MAX_ATTENDEES.toLocaleString('es-CO')}. Escoge menos grupos.`,
      );
    }
    return { groups, list };
  }

  // «En la lista: 27 · 4 coordinadores, 22 líderes y 1 afiliado» (antes de crearla)
  async preview(ownerUserId: number, groupsInput: unknown) {
    const { list } = await this.resolve(ownerUserId, groupsInput);
    return listSummary(list);
  }

  async create(ownerUserId: number, body: Record<string, unknown>, now = new Date(), by?: NotebookActor) {
    const input = cleanMeetingInput(body, now);
    if ('error' in input) throw new BadRequestException(input.error);
    const { groups, list } = await this.resolve(ownerUserId, body.groups);
    const id = await this.meetingsRepository.manager.transaction(async (em) => {
      const meeting = await em.save(
        em.create(Meeting, { ownerUserId, ...input, finishedAt: null, groups: groups as unknown as Record<string, unknown>, ...authorOf(by) }),
      );
      for (const part of inParts(list, ROWS_PER_INSERT)) {
        await em.insert(
          MeetingAttendee,
          part.map(({ priority: _priority, ...c }) => ({ ...c, meetingId: meeting.id, arrivedAt: null, markedAt: null })),
        );
      }
      return meeting.id;
    });
    return this.detail(ownerUserId, id, by);
  }

  // ---- Agregar a la lista de una reunión que ya existe ----

  // Los que entrarían con esos grupos (sin los que ya están). Si el coordinador
  // de alguien ya tiene su grupo en esta reunión, entra en ese grupo.
  private async additions(ownerUserId: number, id: number, groupsInput: unknown) {
    const meeting = await this.mine(ownerUserId, id);
    const groups = cleanGroups(groupsInput);
    if ('error' in groups) throw new BadRequestException(groups.error);
    if (!hasAnyGroup(groups)) throw new BadRequestException('Escoge a quién agregar');
    if (groups.copyFrom === id) throw new BadRequestException('Esa es esta misma reunión: escoge otra para copiar');
    const list = await this.candidates(ownerUserId, groups);
    const cedulas = list.map((c) => c.personCedula);
    const [existing, [{ total }], present] = await Promise.all([
      cedulas.length
        ? (this.attendeesRepository.query(`SELECT "personCedula" AS cedula FROM meeting_attendees WHERE "meetingId" = $1 AND "personCedula" = ANY($2)`, [
            id,
            cedulas,
          ]) as Promise<Array<{ cedula: string }>>)
        : Promise.resolve([] as Array<{ cedula: string }>),
      this.attendeesRepository.query(`SELECT count(*)::int AS total FROM meeting_attendees WHERE "meetingId" = $1`, [id]) as Promise<Array<{ total: number }>>,
      this.attendeesRepository.query(
        `SELECT DISTINCT "groupCedula", "groupName" FROM meeting_attendees WHERE "meetingId" = $1 AND "groupCedula" IS NOT NULL`,
        [id],
      ) as Promise<Array<{ groupCedula: string; groupName: string | null }>>,
    ]);
    const already = new Set(existing.map((r) => r.cedula));
    const fresh = list.filter((c) => !already.has(c.personCedula));
    if (total + fresh.length > MAX_ATTENDEES) {
      throw new BadRequestException(
        `La lista quedaría de ${(total + fresh.length).toLocaleString('es-CO')} personas: el máximo es ${MAX_ATTENDEES.toLocaleString('es-CO')}. Escoge menos grupos.`,
      );
    }
    const groupNames = new Map(present.map((g) => [g.groupCedula, g.groupName]));
    const looseLeaders = fresh.filter((c) => c.groupCedula === null && c.role === 'leader').map((c) => c.personCedula);
    const coordinatorOf = new Map<string, string>();
    if (looseLeaders.length && groupNames.size) {
      const rows = (await this.attendeesRepository.query(
        `SELECT "personCedula" AS cedula, "coordinatorCedula" AS coordinator FROM leaders WHERE "personCedula" = ANY($1)`,
        [looseLeaders],
      )) as Array<{ cedula: string; coordinator: string | null }>;
      for (const r of rows) if (r.coordinator) coordinatorOf.set(r.cedula, r.coordinator);
    }
    for (const c of fresh) {
      if (c.groupCedula !== null) continue;
      const home = c.role === 'coordinator' ? c.personCedula : coordinatorOf.get(c.personCedula);
      if (home && groupNames.has(home)) {
        c.groupCedula = home;
        c.groupName = groupNames.get(home) ?? null;
      }
    }
    return { meeting, groups, fresh, already: list.length - fresh.length, total };
  }

  // «Se agregan 23: 1 coordinador y 22 líderes · 4 ya estaban»
  async addPreview(ownerUserId: number, id: number, groupsInput: unknown) {
    const { fresh, already, total } = await this.additions(ownerUserId, id, groupsInput);
    return { ...listSummary(fresh), already, after: total + fresh.length };
  }

  // Agrega los grupos sin tocar lo ya marcado; devuelve la reunión y a quiénes agregó
  async addGroups(ownerUserId: number, id: number, groupsInput: unknown, now = new Date()) {
    const { meeting, groups, fresh } = await this.additions(ownerUserId, id, groupsInput);
    await this.meetingsRepository.manager.transaction(async (em) => {
      for (const part of inParts(fresh, ROWS_PER_INSERT)) {
        await em
          .createQueryBuilder()
          .insert()
          .into(MeetingAttendee)
          .values(part.map(({ priority: _priority, ...c }) => ({ ...c, meetingId: id, arrivedAt: null, markedAt: null })))
          .orIgnore()
          .execute();
      }
      const before = (meeting.groups ?? {}) as Record<string, unknown>;
      const added = Array.isArray(before.added) ? (before.added as unknown[]) : [];
      await em.update(Meeting, { id, ownerUserId }, { groups: { ...before, added: [...added, { at: now.toISOString(), groups }] } });
    });
    const detail = await this.detail(ownerUserId, id);
    return { ...detail, added: fresh.map((c) => c.personCedula) };
  }

  // «Quitar este grupo»: los de ese grupo que no han llegado (los que llegaron se quedan)
  async removeGroup(ownerUserId: number, id: number, groupCedula: string, by?: NotebookActor) {
    if (!isPersonKey(groupCedula)) throw new BadRequestException('El grupo no es válido');
    this.assertCan(by, (await this.mine(ownerUserId, id)).authorUserId);
    const result = await this.attendeesRepository.delete({ meetingId: id, groupCedula, arrivedAt: IsNull() });
    return { removed: result.affected ?? 0 };
  }

  // Terminar (o seguir) la reunión lo puede hacer quien pasa lista; el nombre, el lugar y la
  // fecha, solo quien la creó o el Visor
  async update(ownerUserId: number, id: number, body: Record<string, unknown>, now = new Date(), by?: NotebookActor) {
    const patch = cleanMeetingPatch(body, now);
    if ('error' in patch) throw new BadRequestException(patch.error);
    const current = await this.mine(ownerUserId, id);
    const { finished, ...fields } = patch;
    if (Object.keys(fields).length > 0) this.assertCan(by, current.authorUserId);
    const changes: { name?: string; place?: string; startsAt?: Date; finishedAt?: Date | null } = { ...fields };
    if (finished !== undefined) changes.finishedAt = finished ? now : null;
    await this.meetingsRepository.update({ id, ownerUserId }, changes);
    const meeting = await this.mine(ownerUserId, id);
    return { id: meeting.id, name: meeting.name, place: meeting.place, startsAt: meeting.startsAt, finishedAt: meeting.finishedAt };
  }

  async remove(ownerUserId: number, id: number, by?: NotebookActor) {
    this.assertCan(by, (await this.mine(ownerUserId, id)).authorUserId);
    const photos = await this.photosRepository.find({ where: { meetingId: id } });
    await this.meetingsRepository.manager.transaction(async (em) => {
      await em.delete(MeetingAttendee, { meetingId: id });
      await em.delete(MeetingGuest, { meetingId: id });
      await em.delete(MeetingPhoto, { meetingId: id });
      await em.delete(Meeting, { id, ownerUserId });
    });
    await Promise.all(photos.map((p) => this.removePhotoFiles(p.photoPath)));
    return { removed: true };
  }

  // ---- Pasar lista ----

  // Las marcas del celular (también las guardadas sin señal). Si la persona
  // ya tenía una marca más nueva, esa se queda.
  async mark(ownerUserId: number, id: number, marksInput: unknown, now = new Date()) {
    const cleaned = cleanMarks(marksInput, now);
    if ('error' in cleaned) throw new BadRequestException(cleaned.error);
    await this.mine(ownerUserId, id);
    const { marks } = cleaned;
    const result: [unknown, number] = await this.attendeesRepository.query(
      `UPDATE meeting_attendees a
          SET "arrivedAt" = CASE WHEN m.here THEN COALESCE(a."arrivedAt", m.at) ELSE NULL END, "markedAt" = m.at
         FROM unnest($2::text[], $3::boolean[], $4::timestamptz[]) AS m(cedula, here, at)
        WHERE a."meetingId" = $1 AND a."personCedula" = m.cedula AND (a."markedAt" IS NULL OR a."markedAt" <= m.at)`,
      [id, marks.map((m) => m.personCedula), marks.map((m) => m.here), marks.map((m) => m.at.toISOString())],
    );
    const [counts] = (await this.attendeesRepository.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE "arrivedAt" IS NOT NULL)::int AS here FROM meeting_attendees WHERE "meetingId" = $1`,
      [id],
    )) as Array<{ total: number; here: number }>;
    return { saved: Array.isArray(result) ? (result[1] ?? 0) : 0, ...counts };
  }

  // «De EVE»: alguien que no estaba en la lista (llega marcado si here)
  async addPerson(ownerUserId: number, id: number, body: Record<string, unknown>, now = new Date()) {
    const cedula = body?.cedula;
    if (!isPersonKey(cedula)) throw new BadRequestException('La persona no es válida');
    await this.mine(ownerUserId, id);
    const [{ total }] = (await this.attendeesRepository.query(`SELECT count(*)::int AS total FROM meeting_attendees WHERE "meetingId" = $1`, [
      id,
    ])) as Array<{ total: number }>;
    if (total >= MAX_ATTENDEES) throw new BadRequestException(`La lista ya tiene el máximo de ${MAX_ATTENDEES.toLocaleString('es-CO')} personas`);
    const [row] = await this.describe([cedula], `AND (c."personCedula" IS NOT NULL OR l."personCedula" IS NOT NULL OR a."personCedula" IS NOT NULL)`);
    if (!row) throw new NotFoundException('No encontramos a esa persona en la campaña');
    const candidate = fromDescribed(row, PRIORITY.people);
    // Un líder cuyo coordinador trajo a sus líderes a esta reunión va en ese grupo
    if (candidate.role === 'leader' && row.leaderCoordinator) {
      const [group] = (await this.attendeesRepository.query(
        `SELECT "groupName" FROM meeting_attendees WHERE "meetingId" = $1 AND "groupCedula" = $2 LIMIT 1`,
        [id, row.leaderCoordinator],
      )) as Array<{ groupName: string | null }>;
      if (group) {
        candidate.groupCedula = row.leaderCoordinator;
        candidate.groupName = group.groupName;
      }
    }
    const here = body?.here === true;
    const { priority: _priority, ...fields } = candidate;
    await this.attendeesRepository
      .createQueryBuilder()
      .insert()
      .into(MeetingAttendee)
      .values({ ...fields, meetingId: id, arrivedAt: here ? now : null, markedAt: here ? now : null })
      .orIgnore()
      .execute();
    const [attendee] = await this.attendeesRepository.query(
      `SELECT ${ATTENDEE_COLUMNS} FROM meeting_attendees a WHERE a."meetingId" = $1 AND a."personCedula" = $2`,
      [id, cedula],
    );
    return attendee;
  }

  async removePerson(ownerUserId: number, id: number, cedula: string, by?: NotebookActor) {
    if (!isPersonKey(cedula)) throw new BadRequestException('La persona no es válida');
    this.assertCan(by, (await this.mine(ownerUserId, id)).authorUserId);
    await this.attendeesRepository.delete({ meetingId: id, personCedula: cedula });
    return { removed: true };
  }

  // ---- Los que no están en EVE ----

  async addGuest(ownerUserId: number, id: number, body: Record<string, unknown>) {
    const input = cleanGuest(body);
    if ('error' in input) throw new BadRequestException(input.error);
    await this.mine(ownerUserId, id);
    const [{ total }] = (await this.guestsRepository.query(`SELECT count(*)::int AS total FROM meeting_guests WHERE "meetingId" = $1`, [
      id,
    ])) as Array<{ total: number }>;
    if (total >= MAX_ATTENDEES) throw new BadRequestException('Esta reunión ya tiene el máximo de personas de fuera de la campaña');
    await this.guestsRepository.createQueryBuilder().insert().into(MeetingGuest).values({ ...input, meetingId: id }).orIgnore().execute();
    const guest = await this.guestsRepository.findOneOrFail({ where: { meetingId: id, clientId: input.clientId } });
    return { id: guest.id, clientId: guest.clientId, name: guest.name, phone: guest.phone, note: guest.note, createdAt: guest.createdAt };
  }

  async removeGuest(ownerUserId: number, id: number, guestId: number, by?: NotebookActor) {
    this.assertCan(by, (await this.mine(ownerUserId, id)).authorUserId);
    const res = await this.guestsRepository.delete({ id: guestId, meetingId: id });
    // gone: si estaba en esa reunión (solo entonces se quita su contacto; ver notebook.controller)
    return { removed: true, gone: (res?.affected ?? 0) > 0 };
  }

  // ---- Fotos ----

  async photoTicket(ownerUserId: number, id: number) {
    await this.mine(ownerUserId, id);
    await this.roomForPhoto(id);
    return photoUploadTicket(meetingPhotoKey(id));
  }

  private async roomForPhoto(id: number) {
    const count = await this.photosRepository.count({ where: { meetingId: id } });
    if (count >= MAX_PHOTOS) throw new BadRequestException(`Cada reunión guarda hasta ${MAX_PHOTOS} fotos`);
  }

  async savePhoto(ownerUserId: number, id: number, photoPath: unknown, by?: NotebookActor) {
    await this.mine(ownerUserId, id);
    if (!isMeetingPhotoKey(photoPath, id)) throw new BadRequestException('Foto inválida');
    // Cada foto se guarda una sola vez: la de otra persona (el Visor u otro auxiliar) no se vuelve a guardar como
    // propia; si no, al borrar esa copia se borraba el archivo de la otra (hallazgo n.º 112). Las pantallas siempre
    // usan la llave de un permiso nuevo, así que ningún guardado de verdad repite una.
    if ((await this.photosRepository.count({ where: { photoPath } })) > 0) throw new BadRequestException('Esa foto ya está guardada en la reunión');
    await this.roomForPhoto(id);
    const saved = await this.photosRepository.save(this.photosRepository.create({ meetingId: id, photoPath, ...authorOf(by) }));
    return {
      id: saved.id,
      createdAt: saved.createdAt,
      thumbUrl: await photoThumbUrl(saved.photoPath, saved.createdAt),
      url: await photoViewUrl(saved.photoPath, saved.createdAt),
      authorName: saved.authorName,
      canRemove: true,
    };
  }

  // Un auxiliar borra las fotos que subió él o las de sus reuniones
  async removePhoto(ownerUserId: number, id: number, photoId: number, by?: NotebookActor) {
    const meeting = await this.mine(ownerUserId, id);
    const photo = await this.photosRepository.findOne({ where: { id: photoId, meetingId: id } });
    if (!photo) return { removed: true };
    if (!canChange(by, meeting.authorUserId)) this.assertCan(by, photo.authorUserId);
    await this.photosRepository.delete({ id: photoId });
    // El archivo se borra solo si ninguna otra foto lo usa (por las repetidas que hayan quedado de antes)
    if ((await this.photosRepository.count({ where: { photoPath: photo.photoPath } })) === 0) await this.removePhotoFiles(photo.photoPath);
    return { removed: true };
  }

  private async removePhotoFiles(key: string) {
    // Si Amazon no responde, la foto queda huérfana pero la reunión ya no la usa
    await Promise.all([deletePhoto(key), deletePhoto(thumbKeyOf(key))]).catch(() => undefined);
  }

  // ---- La ficha corta (el Auxiliar del Visor no ve la ficha completa de la campaña) ----

  // Quién es, de quién, su celular, y cuántas reuniones de la libreta tuvo y a cuántas fue
  async card(ownerUserId: number, cedula: string) {
    const [row] = await this.describe([cedula], `AND (c."personCedula" IS NOT NULL OR l."personCedula" IS NOT NULL OR a."personCedula" IS NOT NULL)`);
    if (!row) throw new NotFoundException('No encontramos a esa persona en la campaña');
    const c = fromDescribed(row, 0);
    const [meetings] = (await this.attendeesRepository.query(
      `SELECT count(*)::int AS invited, (count(*) FILTER (WHERE a."arrivedAt" IS NOT NULL))::int AS went
         FROM meeting_attendees a JOIN meetings m ON m.id = a."meetingId" WHERE m."ownerUserId" = $1 AND a."personCedula" = $2`,
      [ownerUserId, cedula],
    )) as Array<{ invited: number; went: number }>;
    return { cedula: c.personCedula, name: c.name, role: c.role, detail: c.detail, phone: row.phone ?? null, meetings };
  }

  // ---- Buscar a quién traer ----

  // kind=coordinator: coordinadores con cuántos líderes tienen (sin buscar: los
  // primeros por nombre). kind=leader: líderes con cuántos afiliados tienen y su
  // coordinador (para «¿Con qué líder quedan?» de Contactos). kind=person:
  // cualquiera con rol en la campaña.
  async pick(query: Record<string, unknown>) {
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
    const kind = query.kind === 'coordinator' || query.kind === 'leader' ? query.kind : 'person';
    const params: unknown[] = [];
    // Palabra por palabra, con el índice (ver person-search.ts)
    const match = personSearchCondition('p', q, numberedParams(params)) ?? '';
    if (kind === 'coordinator') {
      const [rows, [{ total }]] = await Promise.all([
        this.meetingsRepository.query(
          `${DESCRIBE_SQL} WHERE c."personCedula" IS NOT NULL ${match ? `AND ${match}` : ''} ORDER BY ${personNameOrder('p')} LIMIT 50`,
          params,
        ) as Promise<Described[]>,
        this.meetingsRepository.query(`SELECT count(*)::int AS total FROM coordinators`) as Promise<Array<{ total: number }>>,
      ]);
      return { total, rows: rows.map((r) => ({ cedula: r.cedula, name: nameOf(r.firstName, r.lastName) || r.cedula, leaders: r.leaders })) };
    }
    if (kind === 'leader') {
      const [rows, [{ total }]] = await Promise.all([
        this.meetingsRepository.query(
          `SELECT p.cedula, p."firstName", p."lastName", cp."firstName" AS "cFirst", cp."lastName" AS "cLast",
                  (SELECT count(*)::int FROM affiliates y WHERE y."leaderCedula" = p.cedula) AS affiliates
             FROM leaders l
             JOIN persons p ON p.cedula = l."personCedula"
             LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
            ${match ? `WHERE ${match}` : ''} ORDER BY ${personNameOrder('p')} LIMIT 50`,
          params,
        ) as Promise<Described[]>,
        this.meetingsRepository.query(`SELECT count(*)::int AS total FROM leaders`) as Promise<Array<{ total: number }>>,
      ]);
      return {
        total,
        rows: rows.map((r) => ({
          cedula: r.cedula,
          name: nameOf(r.firstName, r.lastName) || r.cedula,
          affiliates: r.affiliates,
          coordinatorName: nameOf(r.cFirst, r.cLast) || null,
        })),
      };
    }
    if (!q) return { total: 0, rows: [] };
    const rows: Described[] = await this.meetingsRepository.query(
      `${DESCRIBE_SQL} WHERE (c."personCedula" IS NOT NULL OR l."personCedula" IS NOT NULL OR a."personCedula" IS NOT NULL) AND ${match}
        ORDER BY ${personNameOrder('p')} LIMIT 25`,
      params,
    );
    return {
      total: rows.length,
      rows: rows.map((r) => {
        const c = fromDescribed(r, 0);
        return { cedula: c.personCedula, name: c.name, role: c.role, detail: c.detail, coordinatorName: c.coordinatorName };
      }),
    };
  }
}
