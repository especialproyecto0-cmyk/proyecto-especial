import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { NotebookNoteAccess } from './notebook.entities.js';
import { NotebookService } from './notebook.service.js';
import { MeetingsService } from './meetings.service.js';
import { InMemoryLoginAttempts, LOGIN_PAUSE_MINUTES, LoginAttempts, LoginAttemptsBase } from '../auth/login-attempts.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { LEGACY_SECURITY_CODE } from '../tenancy/campaign.entity.js';

// Lo que el Admin ve de «Mi libreta» del Visor (ver ADR 0007):
// - Las reuniones, solo para mirar (marcar, agregar y borrar sigue siendo del Visor).
// - De las notas, solo cuántas hay. Para leerlas pone el código de seguridad de
//   la campaña (el mismo de los borrados): quedan abiertas 15 minutos, solo para
//   leer y solo para ese Admin. Cada vez queda anotada (notebook_note_access) y
//   el Visor lo ve en su libreta. 5 códigos malos seguidos: 15 minutos de espera,
//   como al entrar (misma regla de LoginAttempts, con su propia cuenta).
export const NOTES_OPEN_MINUTES = 15;
export const WRONG_CODE = 'Código de seguridad incorrecto';
export const NOTES_CLOSED = 'Las notas del Visor se cerraron. Para leerlas otra vez pon el código de seguridad.';
const LOG_ROWS = 20;

export interface AdminActor {
  userId: number;
  username: string;
}

interface VisorRow {
  id: number;
  username: string;
  name: string | null;
  suspended: boolean;
  meetings: number;
  notes: number;
}

@Injectable()
export class NotebookAdminService {
  private readonly attempts: LoginAttemptsBase;

  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(NotebookNoteAccess)
    private readonly accessRepository: Repository<NotebookNoteAccess>,
    private readonly notebook: NotebookService,
    private readonly meetings: MeetingsService,
    @Optional() attempts?: LoginAttempts,
    @Optional() private readonly tenancy?: TenancyService,
  ) {
    this.attempts = attempts ?? new InMemoryLoginAttempts();
  }

  // ---- Los Visores de la campaña ----

  private viewerRows(id?: number): Promise<VisorRow[]> {
    return this.usersRepository.query(
      `SELECT u.id, u.username, nullif(trim(concat_ws(' ', p."firstName", p."lastName")), '') AS name,
              (u."suspendedAt" IS NOT NULL) AS suspended,
              (SELECT count(*)::int FROM meetings m WHERE m."ownerUserId" = u.id) AS meetings,
              (SELECT count(*)::int FROM notebook_notes n WHERE n."ownerUserId" = u.id) AS notes
         FROM users u LEFT JOIN persons p ON p.cedula = u."personCedula"
        WHERE u.role = 'viewer' ${id === undefined ? '' : 'AND u.id = $1'}
        ORDER BY u.id`,
      id === undefined ? [] : [id],
    ) as Promise<VisorRow[]>;
  }

  private async visor(id: number): Promise<VisorRow> {
    const [row] = Number.isInteger(id) && id > 0 ? await this.viewerRows(id) : [];
    if (!row) throw new NotFoundException('No se encontró ese Visor');
    return row;
  }

  // «De: <Visor>»: cada uno con cuántas reuniones y notas tiene, y si sus notas
  // están abiertas ahora para este Admin
  async visors(admin: AdminActor, now = new Date()) {
    const [rows, open] = await Promise.all([
      this.viewerRows(),
      this.accessRepository.find({ where: { openedByUserId: admin.userId, until: MoreThan(now) } }),
    ]);
    return {
      visors: rows.map((v) => ({
        ...v,
        openUntil: open.filter((a) => a.ownerUserId === v.id).reduce<Date | null>((last, a) => (!last || a.until > last ? a.until : last), null),
      })),
    };
  }

  // ---- Reuniones (solo para mirar) ----

  async meetingsList(visorId: number, query: Record<string, unknown>) {
    await this.visor(visorId);
    return this.meetings.list(visorId, query);
  }

  async meeting(visorId: number, id: number) {
    await this.visor(visorId);
    return this.meetings.detail(visorId, id);
  }

  // En la ficha: las reuniones del Visor con esta persona y cuántas notas tiene
  // de ella (sin el texto). Un bloque por Visor que tenga algo de ella.
  async personSummary(admin: AdminActor, cedula: string, now = new Date()) {
    const { visors } = await this.visors(admin, now);
    const blocks = await Promise.all(
      visors.map(async (v) => {
        const s = await this.notebook.personSummary(v.id, cedula, now);
        if (s.meetings.total === 0 && s.notes.total === 0) return null;
        return {
          visor: { id: v.id, name: v.name ?? v.username },
          openUntil: v.openUntil,
          notes: { total: s.notes.total },
          meetings: s.meetings,
          photos: s.photos,
        };
      }),
    );
    return { visors: blocks.filter((b) => b !== null) };
  }

  async personMeetings(visorId: number, cedula: string, query: Record<string, unknown>) {
    await this.visor(visorId);
    return this.notebook.personMeetings(visorId, cedula, query);
  }

  // ---- Notas: cuántas, y leerlas con el código ----

  private async openUntil(adminId: number, visorId: number, now: Date): Promise<Date | null> {
    const open = await this.accessRepository.findOne({
      where: { openedByUserId: adminId, ownerUserId: visorId, until: MoreThan(now) },
      order: { until: 'DESC' },
    });
    return open?.until ?? null;
  }

  // Cuántas hay (sin el texto) y quién las ha abierto
  async notesStatus(admin: AdminActor, visorId: number, now = new Date()) {
    await this.visor(visorId);
    const [[counts], log, openUntil] = await Promise.all([
      this.accessRepository.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE "remindOn" IS NOT NULL AND NOT "remindDone")::int AS pending,
                max("createdAt") AS "lastAt"
           FROM notebook_notes WHERE "ownerUserId" = $1`,
        [visorId],
      ) as Promise<Array<{ total: number; pending: number; lastAt: Date | null }>>,
      this.accessLog(visorId),
      this.openUntil(admin.userId, visorId, now),
    ]);
    return { ...counts, openUntil, log };
  }

  // «Abrir las notas»: con el código bueno quedan abiertas 15 minutos para este Admin
  async openNotes(admin: AdminActor, visorId: number, code: unknown, now = new Date()) {
    await this.visor(visorId);
    const expected = this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE;
    const key = `libreta-notas:${this.tenancy?.currentCampaignId() ?? 0}:${admin.userId}`;
    try {
      await this.attempts.guard(
        key,
        async () => {
          if (typeof code !== 'string' || code.trim() !== expected) throw new UnauthorizedException(WRONG_CODE);
          return true;
        },
        undefined,
        WRONG_CODE,
      );
    } catch (err) {
      // Un 401 haría salir al Admin de EVE: el código malo es un 400 (con cuántos le quedan)
      if (err instanceof UnauthorizedException) {
        const body = err.getResponse() as { attemptsLeft?: number };
        throw new BadRequestException({ message: WRONG_CODE, attemptsLeft: body?.attemptsLeft ?? null, pauseMinutes: LOGIN_PAUSE_MINUTES });
      }
      throw err; // 429: en pausa, con los segundos que faltan
    }
    const until = new Date(now.getTime() + NOTES_OPEN_MINUTES * 60_000);
    // Solo una abierta a la vez (la de antes se cierra aquí)
    await this.accessRepository.update({ openedByUserId: admin.userId, ownerUserId: visorId, until: MoreThan(now) }, { until: now });
    await this.accessRepository.save(
      this.accessRepository.create({ ownerUserId: visorId, openedByUserId: admin.userId, openedByName: admin.username.slice(0, 120), until }),
    );
    return { until, minutes: NOTES_OPEN_MINUTES };
  }

  // «Cerrar ahora»
  async closeNotes(admin: AdminActor, visorId: number, now = new Date()) {
    await this.visor(visorId);
    await this.accessRepository.update({ openedByUserId: admin.userId, ownerUserId: visorId, until: MoreThan(now) }, { until: now });
    return { ok: true };
  }

  private async requireOpen(admin: AdminActor, visorId: number, now: Date) {
    await this.visor(visorId);
    if (!(await this.openUntil(admin.userId, visorId, now))) throw new ForbiddenException({ message: NOTES_CLOSED, closed: true });
  }

  async notes(admin: AdminActor, visorId: number, query: Record<string, unknown>, now = new Date()) {
    await this.requireOpen(admin, visorId, now);
    return this.notebook.notes(visorId, query, now);
  }

  async notesByPerson(admin: AdminActor, visorId: number, query: Record<string, unknown>, now = new Date()) {
    await this.requireOpen(admin, visorId, now);
    return this.notebook.notesByPerson(visorId, query, now);
  }

  async personNotes(admin: AdminActor, visorId: number, cedula: string, query: Record<string, unknown>, now = new Date()) {
    await this.requireOpen(admin, visorId, now);
    return this.notebook.personNotesPage(visorId, cedula, query);
  }

  // ---- Lo que ve el Visor: quién abrió sus notas ----

  private async accessLog(ownerUserId: number) {
    const rows = await this.accessRepository.find({ where: { ownerUserId }, order: { openedAt: 'DESC', id: 'DESC' }, take: LOG_ROWS });
    return rows.map((a) => ({ id: a.id, by: a.openedByName, openedAt: a.openedAt, until: a.until, seen: a.seenAt !== null }));
  }

  // «El Admin abrió tus notas» (lo que no ha visto) y «Quién vio mis notas» (las últimas 20)
  async myAccess(ownerUserId: number) {
    const [unseen, log] = await Promise.all([this.accessRepository.count({ where: { ownerUserId, seenAt: IsNull() } }), this.accessLog(ownerUserId)]);
    return { unseen, log };
  }

  // «Entendido»
  async markSeen(ownerUserId: number, now = new Date()) {
    await this.accessRepository.update({ ownerUserId, seenAt: IsNull() }, { seenAt: now });
    return { ok: true };
  }
}
