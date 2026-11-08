import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Meeting, MeetingAttendee, MeetingGuest, MeetingPhoto } from './notebook.entities.js';
import {
  bestRole,
  cleanGroups,
  cleanGuest,
  cleanMarks,
  cleanMeetingInput,
  cleanMeetingPatch,
  detailOf,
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
import { MEETING_COUNTS_SQL } from './notebook.service.js';
import { canUseSearchIndex, likePattern, personNameOrder, personSearchCondition } from '../people/person-search.js';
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

const ATTENDEE_COLUMNS = `a."personCedula" AS cedula, a.name, a.phone, a.role, a.detail, a."groupCedula", a."groupName", a."coordinatorName", a."arrivedAt", a."markedAt"`;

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

  async list(ownerUserId: number, query: Record<string, unknown>) {
    const { search, limit, offset } = pageOf(query);
    const params: unknown[] = [ownerUserId];
    let where = `m."ownerUserId" = $1`;
    if (search) {
      params.push(likePattern(search));
      where += ` AND (m.name ILIKE $2 OR m.place ILIKE $2 OR EXISTS (
        SELECT 1 FROM meeting_attendees a WHERE a."meetingId" = m.id AND (a.name ILIKE $2 OR a."personCedula" ILIKE $2)))`;
    }
    const [rows, [{ total }]] = await Promise.all([
      this.meetingsRepository.query(
        `SELECT m.id, m.name, m.place, m."startsAt", m."finishedAt", ${MEETING_COUNTS_SQL}
           FROM meetings m WHERE ${where} ORDER BY m."startsAt" DESC, m.id DESC LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      this.meetingsRepository.query(`SELECT count(*)::int AS total FROM meetings m WHERE ${where}`, params) as Promise<Array<{ total: number }>>,
    ]);
    return { rows, total };
  }

  private async mine(ownerUserId: number, id: number): Promise<Meeting> {
    const meeting = await this.meetingsRepository.findOne({ where: { id, ownerUserId } });
    if (!meeting) throw new NotFoundException('Esa reunión ya no está');
    return meeting;
  }

  // La reunión con toda su lista (para pasar lista, también sin señal)
  async detail(ownerUserId: number, id: number) {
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
      })),
    );
    return {
      meeting: { id: meeting.id, name: meeting.name, place: meeting.place, startsAt: meeting.startsAt, finishedAt: meeting.finishedAt },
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

  async create(ownerUserId: number, body: Record<string, unknown>, now = new Date()) {
    const input = cleanMeetingInput(body, now);
    if ('error' in input) throw new BadRequestException(input.error);
    const { groups, list } = await this.resolve(ownerUserId, body.groups);
    const id = await this.meetingsRepository.manager.transaction(async (em) => {
      const meeting = await em.save(em.create(Meeting, { ownerUserId, ...input, finishedAt: null, groups: groups as unknown as Record<string, unknown> }));
      for (const part of inParts(list, ROWS_PER_INSERT)) {
        await em.insert(
          MeetingAttendee,
          part.map(({ priority: _priority, ...c }) => ({ ...c, meetingId: meeting.id, arrivedAt: null, markedAt: null })),
        );
      }
      return meeting.id;
    });
    return this.detail(ownerUserId, id);
  }

  async update(ownerUserId: number, id: number, body: Record<string, unknown>, now = new Date()) {
    const patch = cleanMeetingPatch(body, now);
    if ('error' in patch) throw new BadRequestException(patch.error);
    await this.mine(ownerUserId, id);
    const { finished, ...fields } = patch;
    const changes: { name?: string; place?: string; startsAt?: Date; finishedAt?: Date | null } = { ...fields };
    if (finished !== undefined) changes.finishedAt = finished ? now : null;
    await this.meetingsRepository.update({ id, ownerUserId }, changes);
    const meeting = await this.mine(ownerUserId, id);
    return { id: meeting.id, name: meeting.name, place: meeting.place, startsAt: meeting.startsAt, finishedAt: meeting.finishedAt };
  }

  async remove(ownerUserId: number, id: number) {
    await this.mine(ownerUserId, id);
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

  async removePerson(ownerUserId: number, id: number, cedula: string) {
    if (!isPersonKey(cedula)) throw new BadRequestException('La persona no es válida');
    await this.mine(ownerUserId, id);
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
    if (total >= MAX_ATTENDEES) throw new BadRequestException('Esta reunión ya tiene el máximo de personas de fuera de EVE');
    await this.guestsRepository.createQueryBuilder().insert().into(MeetingGuest).values({ ...input, meetingId: id }).orIgnore().execute();
    const guest = await this.guestsRepository.findOneOrFail({ where: { meetingId: id, clientId: input.clientId } });
    return { id: guest.id, clientId: guest.clientId, name: guest.name, phone: guest.phone, note: guest.note, createdAt: guest.createdAt };
  }

  async removeGuest(ownerUserId: number, id: number, guestId: number) {
    await this.mine(ownerUserId, id);
    await this.guestsRepository.delete({ id: guestId, meetingId: id });
    return { removed: true };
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

  async savePhoto(ownerUserId: number, id: number, photoPath: unknown) {
    await this.mine(ownerUserId, id);
    if (!isMeetingPhotoKey(photoPath, id)) throw new BadRequestException('Foto inválida');
    await this.roomForPhoto(id);
    const saved = await this.photosRepository.save(this.photosRepository.create({ meetingId: id, photoPath }));
    return {
      id: saved.id,
      createdAt: saved.createdAt,
      thumbUrl: await photoThumbUrl(saved.photoPath, saved.createdAt),
      url: await photoViewUrl(saved.photoPath, saved.createdAt),
    };
  }

  async removePhoto(ownerUserId: number, id: number, photoId: number) {
    await this.mine(ownerUserId, id);
    const photo = await this.photosRepository.findOne({ where: { id: photoId, meetingId: id } });
    if (!photo) return { removed: true };
    await this.photosRepository.delete({ id: photoId });
    await this.removePhotoFiles(photo.photoPath);
    return { removed: true };
  }

  private async removePhotoFiles(key: string) {
    // Si Amazon no responde, la foto queda huérfana pero la reunión ya no la usa
    await Promise.all([deletePhoto(key), deletePhoto(thumbKeyOf(key))]).catch(() => undefined);
  }

  // ---- Buscar a quién traer ----

  // kind=coordinator: coordinadores con cuántos líderes tienen (sin buscar: los
  // primeros por nombre). kind=person: cualquiera con rol en la campaña.
  async pick(query: Record<string, unknown>) {
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
    const kind = query.kind === 'coordinator' ? 'coordinator' : 'person';
    const params: unknown[] = [];
    let match = '';
    if (q) {
      params.push(likePattern(q));
      match = canUseSearchIndex(q)
        ? personSearchCondition('p', '$1')
        : `(p.cedula ILIKE $1 OR p."firstName" ILIKE $1 OR p."lastName" ILIKE $1 OR (p."firstName" || ' ' || p."lastName") ILIKE $1)`;
    }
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
