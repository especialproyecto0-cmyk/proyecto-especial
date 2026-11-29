import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotebookNote, Meeting } from './notebook.entities.js';
import {
  FACES_MAX,
  cleanNoteInput,
  cleanNotePatch,
  colombiaDayRange,
  colombiaToday,
  daysFilter,
  isPersonKey,
  pageOf,
} from './notebook.rules.js';
import { likePattern, normText, numberedParams, wordsCondition } from '../people/person-search.js';
import { authorOf, notesWhere, ownerOfNotes, type NotebookActor, type NotesOf } from './notebook-actor.js';
import { photoThumbUrl, photoViewUrl } from '../storage/photo-storage.js';

// El rol de hoy de la persona de una nota (la nota guarda el nombre de ese día)
export const NOTE_ROLE_SQL = (alias: string) => `CASE
    WHEN ${alias}."personCedula" IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM coordinators c WHERE c."personCedula" = ${alias}."personCedula") THEN 'coordinator'
    WHEN EXISTS (SELECT 1 FROM leaders l WHERE l."personCedula" = ${alias}."personCedula") THEN 'leader'
    WHEN EXISTS (SELECT 1 FROM affiliates a WHERE a."personCedula" = ${alias}."personCedula") THEN 'affiliate'
    ELSE 'other' END`;

const NOTE_COLUMNS = `n.id, n."personCedula", n."personName", n.text, n."remindOn"::text AS "remindOn", n."remindDone", n."createdAt", n."updatedAt", ${NOTE_ROLE_SQL('n')} AS role, n."authorUserId", n."authorName"`;

export interface NoteRow {
  id: number;
  personCedula: string | null;
  personName: string | null;
  text: string;
  remindOn: string | null;
  remindDone: boolean;
  createdAt: Date;
  updatedAt: Date;
  role: string | null;
  // Si la escribió un Auxiliar del Visor (ver notebook-actor.ts)
  authorUserId: number | null;
  authorName: string | null;
}

// Los conteos de cada reunión (para la lista y «Para hoy»)
export const MEETING_COUNTS_SQL = `
  (SELECT count(*)::int FROM meeting_attendees a WHERE a."meetingId" = m.id) AS total,
  (SELECT count(*)::int FROM meeting_attendees a WHERE a."meetingId" = m.id AND a."arrivedAt" IS NOT NULL) AS here,
  (SELECT count(*)::int FROM meeting_guests g WHERE g."meetingId" = m.id) AS guests,
  (SELECT count(*)::int FROM meeting_photos f WHERE f."meetingId" = m.id) AS photos`;

// Los botones de recordatorio de Notas ($2 = hoy en Colombia, 'AAAA-MM-DD')
const NOTE_STATES: Record<string, string> = {
  pending: `n."remindOn" IS NOT NULL AND NOT n."remindDone"`,
  overdue: `n."remindOn" < $2::date AND NOT n."remindDone"`,
  done: `n."remindOn" IS NOT NULL AND n."remindDone"`,
  none: `n."remindOn" IS NULL`,
};

// «Sobre quién»: el rol de hoy de la persona de la nota; «sueltas», sin persona
const NOTE_ROLES: Record<string, string> = {
  coordinator: `${NOTE_ROLE_SQL('n')} = 'coordinator'`,
  leader: `${NOTE_ROLE_SQL('n')} = 'leader'`,
  affiliate: `${NOTE_ROLE_SQL('n')} = 'affiliate'`,
  loose: `n."personCedula" IS NULL`,
};

// La gente de un coordinador: él, sus líderes y los afiliados de ellos
export const PEOPLE_OF_COORDINATOR_SQL = (column: string, param: string) => `(${column} = ${param}
    OR ${column} IN (SELECT "personCedula" FROM leaders WHERE "coordinatorCedula" = ${param})
    OR ${column} IN (SELECT y."personCedula" FROM affiliates y JOIN leaders l ON l."personCedula" = y."leaderCedula" WHERE l."coordinatorCedula" = ${param}))`;

// Los filtros de Notas: buscar, gente de un coordinador, cuándo se anotó (lo de
// siempre, en base) y aparte el recordatorio y el rol, para poder contar cada botón.
function noteFilters(scope: NotesOf, query: Record<string, unknown>, now: Date) {
  const { search } = pageOf(query);
  const params: unknown[] = [ownerOfNotes(scope), colombiaToday(now)];
  const parts = [notesWhere(scope, 'n.', params), `$2::date IS NOT NULL`];
  // Las del Visor («mine») o las de un auxiliar (su id): para «Mías · De Ana»
  if (query.by === 'mine') parts.push(`n."authorUserId" IS NULL`);
  else if (typeof query.by === 'string' && /^\d{1,9}$/.test(query.by)) {
    params.push(Number(query.by));
    parts.push(`n."authorUserId" = $${params.length}`);
  }
  // Palabra por palabra y sin tildes (ver person-search.ts)
  const words = wordsCondition(normText('n.text', 'n."personName"', 'n."personCedula"'), search, numberedParams(params));
  if (words) parts.push(words);
  if (isPersonKey(query.coordinator)) {
    params.push(query.coordinator);
    parts.push(PEOPLE_OF_COORDINATOR_SQL('n."personCedula"', `$${params.length}`));
  }
  const days = daysFilter({ when: query.when, from: query.from, to: query.to }, now);
  if (days.from) {
    params.push(days.from);
    parts.push(`n."createdAt" >= $${params.length}`);
  }
  if (days.to) {
    params.push(days.to);
    parts.push(`n."createdAt" < $${params.length}`);
  }
  const stateKey = typeof query.state === 'string' && query.state in NOTE_STATES ? query.state : null;
  const roleKey = typeof query.role === 'string' && query.role in NOTE_ROLES ? query.role : null;
  return { params, base: parts.join(' AND '), state: stateKey ? NOTE_STATES[stateKey] : '', role: roleKey ? NOTE_ROLES[roleKey] : '', stateKey };
}

interface PersonMeetingRow {
  id: number;
  name: string;
  place: string;
  startsAt: Date;
  arrivedAt: Date | null;
  photos: number;
}

// Cómo le fue a la persona en una reunión: fue, no llegó (ya pasó el día) o próxima (hoy o más adelante)
export function meetingState(m: { arrivedAt: Date | null; startsAt: Date }, todayStart: Date): 'went' | 'missed' | 'next' {
  if (m.arrivedAt) return 'went';
  return new Date(m.startsAt).getTime() < todayStart.getTime() ? 'missed' : 'next';
}

// Los filtros de «Ver las N reuniones» ($3 = el comienzo de hoy en Colombia)
const PERSON_MEETING_FILTERS: Record<string, string> = {
  all: '',
  went: `AND a."arrivedAt" IS NOT NULL`,
  missed: `AND a."arrivedAt" IS NULL AND m."startsAt" < $3`,
  next: `AND a."arrivedAt" IS NULL AND m."startsAt" >= $3`,
};

// Los de «Sus líderes en tus reuniones»: nunca han ido · faltan mucho (fueron a menos de la mitad)
const LEADER_FILTERS: Record<string, string> = {
  all: 'TRUE',
  top: 's.went > 0',
  never: 's.went = 0',
  low: 's.invited > 0 AND s.went > 0 AND s.went * 2 < s.invited',
};

// La nota a cambiar o borrar: de la libreta, y si es un auxiliar, escrita por él
const noteKey = (scope: NotesOf, id: number) =>
  typeof scope === 'number' ? { id, ownerUserId: scope } : { id, ownerUserId: scope.owner, authorUserId: scope.author };

@Injectable()
export class NotebookService {
  constructor(
    @InjectRepository(NotebookNote)
    private readonly notesRepository: Repository<NotebookNote>,
    @InjectRepository(Meeting)
    private readonly meetingsRepository: Repository<Meeting>,
  ) {}

  // ---- Notas ----

  // Las notas con sus filtros (ver noteFilters), de a 30, y cuántas hay en cada
  // botón de recordatorio y de «sobre quién» (con los demás filtros puestos)
  async notes(scope: NotesOf, query: Record<string, unknown>, now = new Date()) {
    const { limit, offset } = pageOf(query);
    const f = noteFilters(scope, query, now);
    const where = [f.base, f.state, f.role].filter(Boolean).join(' AND ');
    const order = query.order === 'remind' ? `n."remindOn" NULLS LAST, n."createdAt" DESC, n.id DESC` : `n."createdAt" DESC, n.id DESC`;
    const [rows, { counts, roles }] = await Promise.all([
      this.notesRepository.query(
        `SELECT ${NOTE_COLUMNS} FROM notebook_notes n WHERE ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
        f.params,
      ) as Promise<NoteRow[]>,
      this.noteCounts(f),
    ]);
    const total = f.stateKey ? (counts[f.stateKey] ?? 0) : counts.all;
    return { rows, total, counts, roles, authors: typeof scope === 'number' ? await this.noteAuthors(scope) : [] };
  }

  // Quién escribió las notas de la libreta: el Visor y cada auxiliar, con cuántas (para «Mías · De Ana»)
  private async noteAuthors(ownerUserId: number): Promise<Array<{ userId: number | null; name: string | null; notes: number }>> {
    const rows: Array<{ userId: number | null; name: string | null; notes: number }> = await this.notesRepository.query(
      `SELECT n."authorUserId" AS "userId", max(n."authorName") AS name, count(*)::int AS notes
         FROM notebook_notes n WHERE n."ownerUserId" = $1 GROUP BY n."authorUserId" ORDER BY n."authorUserId" NULLS FIRST`,
      [ownerUserId],
    );
    return rows.some((r) => r.userId !== null) ? rows : [];
  }

  // Cuántas hay en cada botón de recordatorio (con el rol puesto) y de «sobre quién» (con el recordatorio puesto)
  private async noteCounts(f: ReturnType<typeof noteFilters>) {
    const [[counts], [roles]] = await Promise.all([
      this.notesRepository.query(
        `SELECT count(*)::int AS "all", ${Object.entries(NOTE_STATES)
          .map(([key, sql]) => `count(*) FILTER (WHERE ${sql})::int AS "${key}"`)
          .join(', ')}
           FROM notebook_notes n WHERE ${[f.base, f.role].filter(Boolean).join(' AND ')}`,
        f.params,
      ) as Promise<Array<Record<string, number>>>,
      this.notesRepository.query(
        `SELECT ${Object.entries(NOTE_ROLES)
          .map(([key, sql]) => `count(*) FILTER (WHERE ${sql})::int AS "${key}"`)
          .join(', ')}
           FROM notebook_notes n WHERE ${[f.base, f.state].filter(Boolean).join(' AND ')}`,
        f.params,
      ) as Promise<Array<Record<string, number>>>,
    ]);
    return { counts, roles };
  }

  // «Ver por persona»: cada persona una vez, con cuántas notas tiene y la última (mismos filtros)
  async notesByPerson(scope: NotesOf, query: Record<string, unknown>, now = new Date()) {
    const { limit, offset } = pageOf(query);
    const f = noteFilters(scope, query, now);
    const where = [f.base, f.state, f.role].filter(Boolean).join(' AND ');
    const [rows, [{ total }], { counts, roles }] = await Promise.all([
      this.notesRepository.query(
        `SELECT n."personCedula", max(n."personName") AS "personName", count(*)::int AS notes, max(n."createdAt") AS "lastAt",
                (array_agg(n.text ORDER BY n."createdAt" DESC, n.id DESC))[1] AS "lastText",
                count(*) FILTER (WHERE n."remindOn" IS NOT NULL AND NOT n."remindDone")::int AS pending,
                max(${NOTE_ROLE_SQL('n')}) AS role
           FROM notebook_notes n WHERE ${where}
          GROUP BY n."personCedula" ORDER BY max(n."createdAt") DESC LIMIT ${limit} OFFSET ${offset}`,
        f.params,
      ) as Promise<Array<Record<string, unknown>>>,
      this.notesRepository.query(`SELECT count(DISTINCT coalesce(n."personCedula", ''))::int AS total FROM notebook_notes n WHERE ${where}`, f.params) as Promise<
        Array<{ total: number }>
      >,
      this.noteCounts(f),
    ]);
    return { rows, total, counts, roles };
  }

  personNotes(scope: NotesOf, cedula: string): Promise<NoteRow[]> {
    const params: unknown[] = [ownerOfNotes(scope), cedula];
    return this.notesRepository.query(
      `SELECT ${NOTE_COLUMNS} FROM notebook_notes n WHERE ${notesWhere(scope, 'n.', params)} AND n."personCedula" = $2
        ORDER BY n."createdAt" DESC, n.id DESC LIMIT 200`,
      params,
    );
  }

  private async noteRow(scope: NotesOf, id: number): Promise<NoteRow> {
    const params: unknown[] = [ownerOfNotes(scope), id];
    const [row] = (await this.notesRepository.query(
      `SELECT ${NOTE_COLUMNS} FROM notebook_notes n WHERE ${notesWhere(scope, 'n.', params)} AND n.id = $2`,
      params,
    )) as NoteRow[];
    if (!row) throw new NotFoundException('Esa nota ya no está');
    return row;
  }

  // La nota nueva va a la libreta del Visor; si la escribe su auxiliar, con su nombre
  async createNote(scope: NotesOf, body: Record<string, unknown>, now = new Date(), by?: NotebookActor) {
    const ownerUserId = ownerOfNotes(scope);
    const input = cleanNoteInput(body, now);
    if ('error' in input) throw new BadRequestException(input.error);
    let personName: string | null = null;
    if (input.personCedula) {
      const [person] = (await this.notesRepository.query(`SELECT "firstName", "lastName" FROM persons WHERE cedula = $1`, [
        input.personCedula,
      ])) as Array<{ firstName: string | null; lastName: string | null }>;
      if (!person) throw new NotFoundException('No encontramos a esa persona en la campaña');
      personName = `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() || input.personCedula;
    }
    const saved = await this.notesRepository.save(this.notesRepository.create({ ownerUserId, ...input, personName, remindDone: false, ...authorOf(by) }));
    return this.noteRow(scope, saved.id);
  }

  // Un auxiliar solo encuentra (y cambia) las que escribió él; el Visor, todas las de su libreta
  async updateNote(scope: NotesOf, id: number, body: Record<string, unknown>, now = new Date()) {
    const patch = cleanNotePatch(body, now);
    if ('error' in patch) throw new BadRequestException(patch.error);
    const result = await this.notesRepository.update(noteKey(scope, id), patch);
    if (!result.affected) throw new NotFoundException('Esa nota ya no está');
    return this.noteRow(scope, id);
  }

  async removeNote(scope: NotesOf, id: number) {
    const result = await this.notesRepository.delete(noteKey(scope, id));
    if (!result.affected) throw new NotFoundException('Esa nota ya no está');
    return { removed: true };
  }

  // ---- Las caras (al pasar lista y en la ficha) ----

  // La miniatura de la foto de cada persona que tiene foto (las demás salen con sus iniciales).
  // Se piden solo las de las filas que se ven, de a FACES_MAX.
  async faces(cedulasInput: unknown) {
    if (!Array.isArray(cedulasInput) || cedulasInput.length === 0) return { faces: [] };
    if (cedulasInput.length > FACES_MAX) throw new BadRequestException(`Pide hasta ${FACES_MAX} caras a la vez`);
    if (!cedulasInput.every(isPersonKey)) throw new BadRequestException('Una de las personas no es válida');
    const rows = (await this.notesRepository.query(
      `SELECT cedula, "photoPath", "photoAt" FROM persons WHERE cedula = ANY($1) AND "photoPath" IS NOT NULL`,
      [[...new Set(cedulasInput)]],
    )) as Array<{ cedula: string; photoPath: string; photoAt: Date | null }>;
    const faces = await Promise.all(rows.map(async (r) => ({ cedula: r.cedula, thumb: await photoThumbUrl(r.photoPath, r.photoAt) })));
    return { faces: faces.filter((f) => f.thumb) };
  }

  // ---- «Para hoy» ----

  // Lo que toca recordar (hoy o atrasado, sin «Listo») y las reuniones de hoy
  async today(scope: NotesOf, now = new Date()) {
    const ownerUserId = ownerOfNotes(scope);
    const day = colombiaToday(now);
    const { from, to } = colombiaDayRange(day);
    const reminderParams: unknown[] = [ownerUserId, day];
    const dueParams: unknown[] = [ownerUserId, day];
    const countParams: unknown[] = [ownerUserId];
    const [reminders, meetings, [counts], [due]] = await Promise.all([
      this.notesRepository.query(
        `SELECT ${NOTE_COLUMNS} FROM notebook_notes n
          WHERE ${notesWhere(scope, 'n.', reminderParams)} AND n."remindOn" IS NOT NULL AND n."remindOn" <= $2::date AND NOT n."remindDone"
          ORDER BY n."remindOn", n."createdAt" LIMIT 50`,
        reminderParams,
      ) as Promise<NoteRow[]>,
      this.meetingsRepository.query(
        `SELECT m.id, m.name, m.place, m."startsAt", m."finishedAt", ${MEETING_COUNTS_SQL}
           FROM meetings m WHERE m."ownerUserId" = $1 AND m."startsAt" >= $2 AND m."startsAt" < $3
          ORDER BY m."startsAt" LIMIT 20`,
        [ownerUserId, from, to],
      ),
      this.notesRepository.query(
        `SELECT (SELECT count(*)::int FROM notebook_notes n WHERE ${notesWhere(scope, 'n.', countParams)}) AS notes,
                (SELECT count(*)::int FROM meetings WHERE "ownerUserId" = $1) AS meetings,
                (SELECT count(*)::int FROM notebook_contacts WHERE "ownerUserId" = $1) AS contacts`,
        countParams,
      ) as Promise<Array<{ notes: number; meetings: number }>>,
      // Cuántos recordatorios de hoy o atrasados hay en total (la lista de arriba trae 50 como mucho): el
      // número de «Mi libreta» en el menú (punto 83, n.º 4)
      this.notesRepository.query(
        `SELECT count(*)::int AS n FROM notebook_notes n
          WHERE ${notesWhere(scope, 'n.', dueParams)} AND n."remindOn" IS NOT NULL AND n."remindOn" <= $2::date AND NOT n."remindDone"`,
        dueParams,
      ) as Promise<Array<{ n: number }>>,
    ]);
    return { today: day, reminders, meetings, counts, remindersDue: due?.n ?? reminders.length };
  }

  // ---- En la ficha de una persona, en partes (para que abra rápido aunque haya cientos) ----

  // Lo de arriba: sus notas (pendientes y las últimas), cuántas reuniones fue, la
  // tira de las últimas 12, la última y la próxima, y si es coordinador, sus líderes.
  async personSummary(scope: NotesOf, cedula: string, now = new Date()) {
    const ownerUserId = ownerOfNotes(scope);
    const notesParams: unknown[] = [ownerUserId, cedula];
    const mineNotes = notesWhere(scope, 'n.', notesParams);
    const { from: todayStart, to: tomorrowStart } = colombiaDayRange(colombiaToday(now));
    const base = `FROM meeting_attendees a JOIN meetings m ON m.id = a."meetingId" WHERE m."ownerUserId" = $1 AND a."personCedula" = $2`;
    const photosOf = `(SELECT count(*)::int FROM meeting_photos f WHERE f."meetingId" = m.id) AS photos`;
    const columns = `m.id, m.name, m.place, m."startsAt", a."arrivedAt", ${photosOf}`;
    const [[counts], recentPast, [next], [lastWent], [noteCounts], pending, latest, [photoCount], [leaderCounts]] = await Promise.all([
      this.meetingsRepository.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE a."arrivedAt" IS NOT NULL)::int AS went,
                count(*) FILTER (WHERE a."arrivedAt" IS NULL AND m."startsAt" < $3)::int AS missed,
                count(*) FILTER (WHERE a."arrivedAt" IS NULL AND m."startsAt" >= $3)::int AS upcoming
           ${base}`,
        [ownerUserId, cedula, todayStart],
      ) as Promise<Array<{ total: number; went: number; missed: number; upcoming: number }>>,
      this.meetingsRepository.query(`SELECT ${columns} ${base} AND m."startsAt" < $3 ORDER BY m."startsAt" DESC, m.id DESC LIMIT 12`, [
        ownerUserId,
        cedula,
        tomorrowStart,
      ]) as Promise<PersonMeetingRow[]>,
      this.meetingsRepository.query(
        `SELECT ${columns} ${base} AND a."arrivedAt" IS NULL AND m."startsAt" >= $3 ORDER BY m."startsAt", m.id LIMIT 1`,
        [ownerUserId, cedula, now],
      ) as Promise<PersonMeetingRow[]>,
      this.meetingsRepository.query(`SELECT ${columns} ${base} AND a."arrivedAt" IS NOT NULL ORDER BY m."startsAt" DESC LIMIT 1`, [
        ownerUserId,
        cedula,
      ]) as Promise<PersonMeetingRow[]>,
      this.notesRepository.query(`SELECT count(*)::int AS total FROM notebook_notes n WHERE ${mineNotes} AND n."personCedula" = $2`, notesParams) as Promise<
        Array<{ total: number }>
      >,
      this.notesRepository.query(
        `SELECT ${NOTE_COLUMNS} FROM notebook_notes n
          WHERE ${mineNotes} AND n."personCedula" = $2 AND n."remindOn" IS NOT NULL AND NOT n."remindDone"
          ORDER BY n."remindOn", n.id LIMIT 3`,
        notesParams,
      ) as Promise<NoteRow[]>,
      this.notesRepository.query(
        `SELECT ${NOTE_COLUMNS} FROM notebook_notes n
          WHERE ${mineNotes} AND n."personCedula" = $2 AND (n."remindOn" IS NULL OR n."remindDone")
          ORDER BY n."createdAt" DESC, n.id DESC LIMIT 3`,
        notesParams,
      ) as Promise<NoteRow[]>,
      this.meetingsRepository.query(
        `SELECT count(*)::int AS total FROM meeting_photos f JOIN meetings m ON m.id = f."meetingId"
           JOIN meeting_attendees a ON a."meetingId" = m.id AND a."personCedula" = $2 AND a."arrivedAt" IS NOT NULL
          WHERE m."ownerUserId" = $1`,
        [ownerUserId, cedula],
      ) as Promise<Array<{ total: number }>>,
      this.meetingsRepository.query(
        `WITH l AS (SELECT "personCedula" AS cedula FROM leaders WHERE "coordinatorCedula" = $2)
         SELECT (SELECT count(*)::int FROM l) AS total,
                (SELECT count(DISTINCT a."personCedula")::int FROM meeting_attendees a JOIN meetings m ON m.id = a."meetingId"
                  WHERE m."ownerUserId" = $1 AND a."arrivedAt" IS NOT NULL AND a."personCedula" IN (SELECT cedula FROM l)) AS "wentAny"`,
        [ownerUserId, cedula],
      ) as Promise<Array<{ total: number; wentAny: number }>>,
    ]);
    const state = (m: PersonMeetingRow) => meetingState(m, todayStart);
    // La tira: las últimas 12 (hasta hoy), o 11 y la próxima si hay una más adelante
    const future = next && new Date(next.startsAt).getTime() >= tomorrowStart.getTime() ? next : null;
    const past = recentPast.slice(0, future ? 11 : 12);
    const strip = [...past].reverse().map((m) => ({ id: m.id, name: m.name, startsAt: m.startsAt, state: state(m) }));
    if (future) strip.push({ id: future.id, name: future.name, startsAt: future.startsAt, state: 'next' as const });
    const recent = [...(next ? [next] : []), ...recentPast.filter((m) => m.id !== next?.id)].slice(0, 3);
    return {
      notes: { total: noteCounts.total, pending, latest },
      meetings: {
        ...counts,
        strip,
        last: lastWent ? { id: lastWent.id, name: lastWent.name, place: lastWent.place, startsAt: lastWent.startsAt } : null,
        next: next ? { id: next.id, name: next.name, place: next.place, startsAt: next.startsAt } : null,
        recent: recent.map((m) => ({ ...m, state: state(m) })),
      },
      photos: { total: photoCount.total },
      leaders: leaderCounts.total > 0 ? { total: leaderCounts.total, wentAny: leaderCounts.wentAny, never: leaderCounts.total - leaderCounts.wentAny } : null,
    };
  }

  // «Ver las 20 reuniones»: Todas · Fue · No llegó · Próximas, de a 20
  async personMeetings(ownerUserId: number, cedula: string, query: Record<string, unknown>, now = new Date()) {
    const { limit, offset } = pageOf({ limit: 20, ...query });
    const { from: todayStart } = colombiaDayRange(colombiaToday(now));
    const filter = PERSON_MEETING_FILTERS[String(query.filter)] ?? '';
    const base = `FROM meeting_attendees a JOIN meetings m ON m.id = a."meetingId"
      WHERE m."ownerUserId" = $1 AND a."personCedula" = $2 AND $3::timestamptz IS NOT NULL`;
    const [rows, [counts]] = await Promise.all([
      this.meetingsRepository.query(
        `SELECT m.id, m.name, m.place, m."startsAt", a."arrivedAt",
                (SELECT count(*)::int FROM meeting_photos f WHERE f."meetingId" = m.id) AS photos
           ${base} ${filter} ORDER BY m."startsAt" DESC, m.id DESC LIMIT ${limit} OFFSET ${offset}`,
        [ownerUserId, cedula, todayStart],
      ) as Promise<PersonMeetingRow[]>,
      this.meetingsRepository.query(
        `SELECT count(*)::int AS "all",
                count(*) FILTER (WHERE a."arrivedAt" IS NOT NULL)::int AS went,
                count(*) FILTER (WHERE a."arrivedAt" IS NULL AND m."startsAt" < $3)::int AS missed,
                count(*) FILTER (WHERE a."arrivedAt" IS NULL AND m."startsAt" >= $3)::int AS next
           ${base}`,
        [ownerUserId, cedula, todayStart],
      ) as Promise<Array<Record<string, number>>>,
    ]);
    const total = counts[String(query.filter) in PERSON_MEETING_FILTERS ? String(query.filter) : 'all'] ?? 0;
    return { rows: rows.map((m) => ({ ...m, state: meetingState(m, todayStart) })), counts, total };
  }

  // En la ficha, «📷 Fotos»: las de las reuniones a las que fue (o las de una), de a 30.
  // ownerUserId null (el Admin): las de las reuniones de cualquier Visor.
  // Se firman solo las de esta página.
  async personPhotos(ownerUserId: number | null, cedula: string, query: Record<string, unknown>) {
    const { limit, offset } = pageOf(query);
    const meetingId = Number(query.meeting);
    const params: unknown[] = [ownerUserId, cedula];
    let where = `($1::int IS NULL OR m."ownerUserId" = $1)`;
    if (Number.isInteger(meetingId) && meetingId > 0) {
      params.push(meetingId);
      where += ` AND m.id = $3`;
    }
    const from = `FROM meeting_photos f JOIN meetings m ON m.id = f."meetingId"
      JOIN meeting_attendees a ON a."meetingId" = m.id AND a."personCedula" = $2 AND a."arrivedAt" IS NOT NULL
     WHERE ${where}`;
    const [rows, [{ total }]] = await Promise.all([
      this.meetingsRepository.query(
        `SELECT f.id, f."photoPath", f."createdAt", m.id AS "meetingId", m.name, m.place, m."startsAt"
           ${from} ORDER BY m."startsAt" DESC, m.id DESC, f.id LIMIT ${limit} OFFSET ${offset}`,
        params,
      ) as Promise<Array<{ id: number; photoPath: string; createdAt: Date; meetingId: number; name: string; place: string; startsAt: Date }>>,
      this.meetingsRepository.query(`SELECT count(*)::int AS total ${from}`, params) as Promise<Array<{ total: number }>>,
    ]);
    const photos = await Promise.all(
      rows.map(async ({ photoPath, ...p }) => ({
        ...p,
        thumbUrl: await photoThumbUrl(photoPath, p.createdAt),
        url: await photoViewUrl(photoPath, p.createdAt),
      })),
    );
    return { rows: photos, total };
  }

  // «Sus líderes en tus reuniones» (ficha del coordinador): a cuántas de tus
  // reuniones (donde estaba en la lista) fue cada uno, en una sola consulta, de a 30.
  async personLeaders(ownerUserId: number, cedula: string, query: Record<string, unknown>, now = new Date()) {
    const { search, limit, offset } = pageOf({ ...query, search: query.q ?? query.search });
    const params: unknown[] = [ownerUserId, cedula, now];
    const words = wordsCondition(normText('s.cedula', 's."firstName"', 's."lastName"'), search, numberedParams(params));
    const match = words ? ` AND ${words}` : '';
    const filter = String(query.filter);
    const where = (LEADER_FILTERS[filter] ?? 'TRUE') + match;
    const order = filter === 'top' ? `s.went DESC, s.invited, s."firstName", s."lastName"` : `s."firstName", s."lastName", s.cedula`;
    const stats = `WITH l AS (
        SELECT l."personCedula" AS cedula, p."firstName", p."lastName",
               (SELECT count(*)::int FROM affiliates y WHERE y."leaderCedula" = l."personCedula") AS affiliates
          FROM leaders l LEFT JOIN persons p ON p.cedula = l."personCedula"
         WHERE l."coordinatorCedula" = $2
      ), a AS (
        SELECT a."personCedula" AS cedula, count(*)::int AS invited,
               count(*) FILTER (WHERE a."arrivedAt" IS NOT NULL)::int AS went,
               max(m."startsAt") FILTER (WHERE a."arrivedAt" IS NOT NULL) AS "lastAt"
          FROM meeting_attendees a JOIN meetings m ON m.id = a."meetingId"
         WHERE m."ownerUserId" = $1 AND m."startsAt" < $3 AND a."personCedula" IN (SELECT cedula FROM l)
         GROUP BY a."personCedula"
      ), s AS (
        SELECT l.*, coalesce(a.invited, 0) AS invited, coalesce(a.went, 0) AS went, a."lastAt" FROM l LEFT JOIN a ON a.cedula = l.cedula
      )`;
    const [rows, [counts]] = await Promise.all([
      this.meetingsRepository.query(
        `${stats} SELECT s.cedula, s."firstName", s."lastName", s.affiliates, s.invited, s.went, s."lastAt"
           FROM s WHERE ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
        params,
      ) as Promise<Array<Record<string, unknown>>>,
      this.meetingsRepository.query(
        `${stats} SELECT count(*)::int AS "all",
                count(*) FILTER (WHERE ${LEADER_FILTERS.never})::int AS never,
                count(*) FILTER (WHERE ${LEADER_FILTERS.low})::int AS low,
                count(*) FILTER (WHERE s.went > 0)::int AS "wentAny",
                count(*) FILTER (WHERE ${where})::int AS shown
           FROM s`,
        params,
      ) as Promise<Array<Record<string, number>>>,
    ]);
    const { shown, ...rest } = counts;
    return {
      rows: rows.map((r) => ({
        cedula: r.cedula,
        name: `${(r.firstName as string) ?? ''} ${(r.lastName as string) ?? ''}`.trim() || r.cedula,
        affiliates: r.affiliates,
        invited: r.invited,
        went: r.went,
        lastAt: r.lastAt,
      })),
      counts: rest,
      total: shown,
    };
  }

  // «Ver las 37 notas» de una persona, con buscador, de a 20
  async personNotesPage(scope: NotesOf, cedula: string, query: Record<string, unknown>) {
    const { search, limit, offset } = pageOf({ limit: 20, ...query });
    const params: unknown[] = [ownerOfNotes(scope), cedula];
    let where = `${notesWhere(scope, 'n.', params)} AND n."personCedula" = $2`;
    const words = wordsCondition(normText('n.text'), search, numberedParams(params));
    if (words) where += ` AND ${words}`;
    const [rows, [{ total }]] = await Promise.all([
      this.notesRepository.query(
        `SELECT ${NOTE_COLUMNS} FROM notebook_notes n WHERE ${where} ORDER BY n."createdAt" DESC, n.id DESC LIMIT ${limit} OFFSET ${offset}`,
        params,
      ) as Promise<NoteRow[]>,
      this.notesRepository.query(`SELECT count(*)::int AS total FROM notebook_notes n WHERE ${where}`, params) as Promise<Array<{ total: number }>>,
    ]);
    return { rows, total };
  }

  // Cuántas notas de esa persona ve quien mira (para la ficha corta del auxiliar)
  async noteCount(scope: NotesOf, cedula: string): Promise<number> {
    const params: unknown[] = [ownerOfNotes(scope), cedula];
    const [row] = (await this.notesRepository.query(
      `SELECT count(*)::int AS total FROM notebook_notes n WHERE ${notesWhere(scope, 'n.', params)} AND n."personCedula" = $2`,
      params,
    )) as Array<{ total: number }>;
    return row?.total ?? 0;
  }

  // ---- En la ficha de una persona (lo de antes, todo junto) ----

  async personHistory(scope: NotesOf, cedula: string, now = new Date()) {
    const ownerUserId = ownerOfNotes(scope);
    const [notes, meetings] = await Promise.all([
      this.personNotes(scope, cedula),
      this.meetingsRepository.query(
        `SELECT m.id, m.name, m.place, m."startsAt", a."arrivedAt"
           FROM meeting_attendees a JOIN meetings m ON m.id = a."meetingId"
          WHERE m."ownerUserId" = $1 AND a."personCedula" = $2
          ORDER BY m."startsAt" DESC LIMIT 100`,
        [ownerUserId, cedula],
      ) as Promise<Array<{ id: number; name: string; place: string; startsAt: Date; arrivedAt: Date | null }>>,
    ]);
    const attended = meetings.filter((m) => m.arrivedAt);
    // «Estaba en la lista pero no llegó»: solo las que ya pasaron
    const missed = meetings.filter((m) => !m.arrivedAt && new Date(m.startsAt).getTime() < now.getTime());
    return { notes, attended, missed };
  }
}
