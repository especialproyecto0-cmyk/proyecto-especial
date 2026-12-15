import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { SESSION_HOURS } from '../auth/login-sessions.service.js';
import { User } from '../users/user.entity.js';
import { NotebookNoteAccess } from './notebook.entities.js';
import { NotebookService } from './notebook.service.js';
import { MeetingsService } from './meetings.service.js';
import { InMemoryLoginAttempts, LOGIN_PAUSE_MINUTES, LoginAttempts, LoginAttemptsBase } from '../auth/login-attempts.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { SUPPORT_NAME } from '../shared/support-name.js';

// Lo guardado antes del arreglo del n.º 113 (o traído por un respaldo) con el usuario del Super Admin
// («<usuario> (como <admin>)», sin sesión): a la campaña le sale «Soporte de EVE»
const shownOpener = (a: { sessionId?: string | null; openedByName: string }) =>
  !a.sessionId && / \(como [^()]*\)$/.test(a.openedByName) ? SUPPORT_NAME : a.openedByName;
import { LEGACY_SECURITY_CODE } from '../tenancy/campaign.entity.js';
import { SecurityCodeService } from '../tenancy/security-code.service.js';

// Lo que el Admin ve de «Mi libreta» del Visor (ver ADR 0007):
// - Las reuniones, solo para mirar (marcar, agregar y borrar sigue siendo del Visor).
// - De las notas, solo cuántas hay. Para leerlas pone el código de seguridad de
//   la campaña (el mismo de los borrados): quedan abiertas, solo para leer, para
//   ese Admin y en esa sesión (ese equipo), hasta que toque «Cerrar las notas» o
//   cierre sesión; al entrar de nuevo se pide el código otra vez. Cada vez queda
//   anotada (notebook_note_access, la ve solo el Admin). 5 códigos malos
//   seguidos: 15 minutos de espera, como al entrar (misma regla de LoginAttempts,
//   con su propia cuenta).
export const WRONG_CODE = 'Código de seguridad incorrecto';
export const NOTES_CLOSED = 'Las notas del Visor se cerraron. Para leerlas otra vez pon el código de seguridad.';
const LOG_ROWS = 20;

export interface AdminActor {
  userId: number;
  username: string;
  // La sesión (el pase) desde donde abrió las notas; el soporte del Super Admin no tiene
  sessionId?: string | null;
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
    // Un solo contador de intentos del código para todo lo que lo pide (hallazgo n.º 15)
    @Optional() private readonly securityCodes?: SecurityCodeService,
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

  // Lo abierto por este Admin en esta sesión (sin sesión: el soporte)
  private openWhere(admin: AdminActor, now: Date, ownerUserId?: number) {
    return {
      openedByUserId: admin.userId,
      sessionId: admin.sessionId ? admin.sessionId : IsNull(),
      until: MoreThan(now),
      ...(ownerUserId === undefined ? {} : { ownerUserId }),
    };
  }

  // «De: <Visor>»: cada uno con cuántas reuniones y notas tiene, y si sus notas
  // están abiertas ahora para este Admin en esta sesión
  async visors(admin: AdminActor, now = new Date()) {
    const [rows, open] = await Promise.all([this.viewerRows(), this.accessRepository.find({ where: this.openWhere(admin, now) })]);
    return { visors: rows.map((v) => ({ ...v, open: open.some((a) => a.ownerUserId === v.id) })) };
  }

  // «Escoger coordinador» en los filtros (la misma búsqueda de la libreta del Visor)
  pick(query: Record<string, unknown>) {
    return this.meetings.pick(query);
  }

  // En la ficha, «📷 Fotos»: las de las reuniones (de cualquier Visor) a las que llegó, de a 24
  personPhotos(cedula: string, query: Record<string, unknown>) {
    return this.notebook.personPhotos(null, cedula, { limit: 24, ...query });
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
          open: v.open,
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

  private async isOpen(admin: AdminActor, visorId: number, now: Date): Promise<boolean> {
    return (await this.accessRepository.count({ where: this.openWhere(admin, now, visorId) })) > 0;
  }

  // Cuántas hay (sin el texto) y quién las ha abierto
  async notesStatus(admin: AdminActor, visorId: number, now = new Date()) {
    await this.visor(visorId);
    const [[counts], log, open] = await Promise.all([
      this.accessRepository.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE "remindOn" IS NOT NULL AND NOT "remindDone")::int AS pending,
                max("createdAt") AS "lastAt",
                count(*) FILTER (WHERE "authorUserId" IS NOT NULL)::int AS "byAux"
           FROM notebook_notes WHERE "ownerUserId" = $1`,
        [visorId],
      ) as Promise<Array<{ total: number; pending: number; lastAt: Date | null; byAux: number }>>,
      this.accessLog(visorId),
      this.isOpen(admin, visorId, now),
    ]);
    return { ...counts, open, log };
  }

  // «Abrir las notas»: con el código bueno quedan abiertas para este Admin en esta sesión
  async openNotes(admin: AdminActor, visorId: number, code: unknown, now = new Date()) {
    await this.visor(visorId);
    // El mismo contador que los borrados y restablecer a otro Admin: los intentos malos en
    // cualquiera de ellos cuentan aquí también (antes solo contaban los de las notas)
    if (this.securityCodes) await this.securityCodes.assert(code);
    else await this.assertCodeAlone(admin, code);
    // Hasta que se vence el pase (8 horas) a más tardar; antes, si cierra sesión, el pase nuevo trae otra sesión
    const until = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
    // Solo una abierta a la vez (la de antes, en cualquier sesión, se cierra aquí)
    await this.accessRepository.update({ openedByUserId: admin.userId, ownerUserId: visorId, until: MoreThan(now) }, { until: now });
    await this.accessRepository.save(
      this.accessRepository.create({
        ownerUserId: visorId,
        openedByUserId: admin.userId,
        openedByName: admin.username.slice(0, 120),
        sessionId: admin.sessionId ? admin.sessionId : null,
        until,
      }),
    );
    return { open: true };
  }

  // Sin el servicio del código (pruebas de esta clase sola): su propio contador, como antes
  private async assertCodeAlone(admin: AdminActor, code: unknown) {
    const expected = this.tenancy?.currentSecurityCode() ?? LEGACY_SECURITY_CODE;
    const key = `libreta-notas:${this.tenancy?.currentCampaignId() ?? 0}:${admin.userId}`;
    try {
      await this.attempts.guardCode(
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
  }

  // «Cerrar las notas» (en todas sus sesiones)
  async closeNotes(admin: AdminActor, visorId: number, now = new Date()) {
    await this.visor(visorId);
    await this.accessRepository.update({ openedByUserId: admin.userId, ownerUserId: visorId, until: MoreThan(now) }, { until: now });
    return { ok: true };
  }

  private async requireOpen(admin: AdminActor, visorId: number, now: Date) {
    await this.visor(visorId);
    if (!(await this.isOpen(admin, visorId, now))) throw new ForbiddenException({ message: NOTES_CLOSED, closed: true });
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

  // «Quién las ha abierto» (solo lo ve el Admin): las últimas 20 veces
  private async accessLog(ownerUserId: number) {
    const rows = await this.accessRepository.find({ where: { ownerUserId }, order: { openedAt: 'DESC', id: 'DESC' }, take: LOG_ROWS });
    return rows.map((a) => ({ id: a.id, by: shownOpener(a), openedAt: a.openedAt }));
  }
}
