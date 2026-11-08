import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotebookNote, Meeting } from './notebook.entities.js';
import { cleanNoteInput, cleanNotePatch, colombiaDayRange, colombiaToday, pageOf } from './notebook.rules.js';
import { likePattern } from '../people/person-search.js';

// El rol de hoy de la persona de una nota (la nota guarda el nombre de ese día)
export const NOTE_ROLE_SQL = (alias: string) => `CASE
    WHEN ${alias}."personCedula" IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM coordinators c WHERE c."personCedula" = ${alias}."personCedula") THEN 'coordinator'
    WHEN EXISTS (SELECT 1 FROM leaders l WHERE l."personCedula" = ${alias}."personCedula") THEN 'leader'
    WHEN EXISTS (SELECT 1 FROM affiliates a WHERE a."personCedula" = ${alias}."personCedula") THEN 'affiliate'
    ELSE 'other' END`;

const NOTE_COLUMNS = `n.id, n."personCedula", n."personName", n.text, n."remindOn"::text AS "remindOn", n."remindDone", n."createdAt", n."updatedAt", ${NOTE_ROLE_SQL('n')} AS role`;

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
}

// Los conteos de cada reunión (para la lista y «Para hoy»)
export const MEETING_COUNTS_SQL = `
  (SELECT count(*)::int FROM meeting_attendees a WHERE a."meetingId" = m.id) AS total,
  (SELECT count(*)::int FROM meeting_attendees a WHERE a."meetingId" = m.id AND a."arrivedAt" IS NOT NULL) AS here,
  (SELECT count(*)::int FROM meeting_guests g WHERE g."meetingId" = m.id) AS guests,
  (SELECT count(*)::int FROM meeting_photos f WHERE f."meetingId" = m.id) AS photos`;

@Injectable()
export class NotebookService {
  constructor(
    @InjectRepository(NotebookNote)
    private readonly notesRepository: Repository<NotebookNote>,
    @InjectRepository(Meeting)
    private readonly meetingsRepository: Repository<Meeting>,
  ) {}

  // ---- Notas ----

  async notes(ownerUserId: number, query: Record<string, unknown>) {
    const { search, limit, offset } = pageOf(query);
    const params: unknown[] = [ownerUserId];
    let where = `n."ownerUserId" = $1`;
    if (search) {
      params.push(likePattern(search));
      where += ` AND (n.text ILIKE $2 OR n."personName" ILIKE $2 OR n."personCedula" ILIKE $2)`;
    }
    const [rows, [{ total }]] = await Promise.all([
      this.notesRepository.query(
        `SELECT ${NOTE_COLUMNS} FROM notebook_notes n WHERE ${where}
          ORDER BY n."createdAt" DESC, n.id DESC LIMIT ${limit} OFFSET ${offset}`,
        params,
      ) as Promise<NoteRow[]>,
      this.notesRepository.query(`SELECT count(*)::int AS total FROM notebook_notes n WHERE ${where}`, params) as Promise<Array<{ total: number }>>,
    ]);
    return { rows, total };
  }

  personNotes(ownerUserId: number, cedula: string): Promise<NoteRow[]> {
    return this.notesRepository.query(
      `SELECT ${NOTE_COLUMNS} FROM notebook_notes n WHERE n."ownerUserId" = $1 AND n."personCedula" = $2
        ORDER BY n."createdAt" DESC, n.id DESC LIMIT 200`,
      [ownerUserId, cedula],
    );
  }

  private async noteRow(ownerUserId: number, id: number): Promise<NoteRow> {
    const [row] = (await this.notesRepository.query(`SELECT ${NOTE_COLUMNS} FROM notebook_notes n WHERE n."ownerUserId" = $1 AND n.id = $2`, [
      ownerUserId,
      id,
    ])) as NoteRow[];
    if (!row) throw new NotFoundException('Esa nota ya no está');
    return row;
  }

  async createNote(ownerUserId: number, body: Record<string, unknown>, now = new Date()) {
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
    const saved = await this.notesRepository.save(this.notesRepository.create({ ownerUserId, ...input, personName, remindDone: false }));
    return this.noteRow(ownerUserId, saved.id);
  }

  async updateNote(ownerUserId: number, id: number, body: Record<string, unknown>, now = new Date()) {
    const patch = cleanNotePatch(body, now);
    if ('error' in patch) throw new BadRequestException(patch.error);
    const result = await this.notesRepository.update({ id, ownerUserId }, patch);
    if (!result.affected) throw new NotFoundException('Esa nota ya no está');
    return this.noteRow(ownerUserId, id);
  }

  async removeNote(ownerUserId: number, id: number) {
    const result = await this.notesRepository.delete({ id, ownerUserId });
    if (!result.affected) throw new NotFoundException('Esa nota ya no está');
    return { removed: true };
  }

  // ---- «Para hoy» ----

  // Lo que toca recordar (hoy o atrasado, sin «Listo») y las reuniones de hoy
  async today(ownerUserId: number, now = new Date()) {
    const day = colombiaToday(now);
    const { from, to } = colombiaDayRange(day);
    const [reminders, meetings, [counts]] = await Promise.all([
      this.notesRepository.query(
        `SELECT ${NOTE_COLUMNS} FROM notebook_notes n
          WHERE n."ownerUserId" = $1 AND n."remindOn" IS NOT NULL AND n."remindOn" <= $2::date AND NOT n."remindDone"
          ORDER BY n."remindOn", n."createdAt" LIMIT 50`,
        [ownerUserId, day],
      ) as Promise<NoteRow[]>,
      this.meetingsRepository.query(
        `SELECT m.id, m.name, m.place, m."startsAt", m."finishedAt", ${MEETING_COUNTS_SQL}
           FROM meetings m WHERE m."ownerUserId" = $1 AND m."startsAt" >= $2 AND m."startsAt" < $3
          ORDER BY m."startsAt" LIMIT 20`,
        [ownerUserId, from, to],
      ),
      this.notesRepository.query(
        `SELECT (SELECT count(*)::int FROM notebook_notes WHERE "ownerUserId" = $1) AS notes,
                (SELECT count(*)::int FROM meetings WHERE "ownerUserId" = $1) AS meetings`,
        [ownerUserId],
      ) as Promise<Array<{ notes: number; meetings: number }>>,
    ]);
    return { today: day, reminders, meetings, counts };
  }

  // ---- En la ficha de una persona ----

  async personHistory(ownerUserId: number, cedula: string, now = new Date()) {
    const [notes, meetings] = await Promise.all([
      this.personNotes(ownerUserId, cedula),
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
