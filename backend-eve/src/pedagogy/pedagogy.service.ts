import { Injectable, ForbiddenException, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
import { PedagogoLocation, pedagogoLocation } from './pedagogo-location.js';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { leaderVisitPhotoKey, photoUploadTicket, photoViewUrl } from '../storage/photo-storage.js';
import { Leader, PedagogyStatus } from '../leaders/leader.entity.js';
import { fieldLeader, type FieldLeader } from '../people/field-people.js';
import { SystemSetting } from '../system/system-setting.entity.js';
import { PedagogyNote } from './pedagogy-note.entity.js';
import { PedagogyAssignment } from './pedagogy-assignment.entity.js';
import { PedagogyLeaderAssignment } from './pedagogy-leader-assignment.entity.js';
import { User, PublicUser, publicUser } from '../users/user.entity.js';
import { Person } from '../people/person.entity.js';
import { NEEDS_GEOCODING_SQL, onlyFormatChanged } from '../shared/google-geocoding.util.js';
import { geocodeBatch, stopCode, stopFromProgress, tallyText } from '../shared/geocode-batch.js';
import { GOOGLE_OFF_MESSAGE, GoogleUsageService } from '../google-maps/google-usage.service.js';
import { FAILED_SQL, NEEDS_FIX_SQL, RETRY_LATER_SQL, RETRY_READY_SQL, nextMisses } from './geocode-retry.js';
import { normalizeAddress } from '../scripts/normalize-address.js';
import { inColombia, PRECISION_TEXT } from '../google-maps/google-maps.rules.js';
import { cleanAddress, cleanPhone } from '../shared/address-format.js';
import { cleanCedulas, cleanIds } from '../shared/id-list.js';
import { neighborhoodValue } from '../neighborhoods/neighborhood-registry.js';
import { InMemoryJobs, Jobs, PlatformJobs } from '../jobs/platform-jobs.service.js';
import { tenantStorage } from '../tenancy/tenant-context.js';
import { normText, numberedParams, wordsCondition } from '../people/person-search.js';

export type PedagogyPhotoType = 'leader' | 'house';

interface CreateNoteInput {
  leaderCedula: string;
  status: PedagogyStatus;
  hasPublicity: boolean | null;
  addressCorrect: boolean | null;
  suggestedAddress: string | null;
  // Barrio de la dirección corregida; addressUnknown = "no vive aquí" (no sabe la nueva)
  suggestedNeighborhood?: string | null;
  addressUnknown?: boolean;
  phoneCorrect: boolean | null;
  suggestedPhone: string | null;
  // "No sé cuál es el correcto": el teléfono está mal (o no se pudo confirmar)
  phoneUnknown?: boolean;
  notes: string | null;
}

// Una corrección sugerida pendiente de aplicar — para "Correcciones" en el
// panel de Admin. Un mismo noteId puede traer dirección Y teléfono a la vez
// (el Pedagogo encontró las dos mal en la misma visita).
export interface PendingCorrection {
  noteId: number;
  leaderCedula: string;
  leaderName: string;
  coordinatorName: string;
  reportedBy: string;
  createdAt: Date;
  leaderPhone: string | null;
  observation: string | null;
  addressCorrection: {
    previous: string | null;
    suggested: string;
    previousNeighborhood: string | null;
    suggestedNeighborhood: string | null;
  } | null;
  // "No vive aquí": no hay nada que aplicar — se averigua y se marca "Ya lo resolví"
  addressUnknown: { address: string | null; neighborhood: string | null } | null;
  phoneCorrection: { previous: string | null; suggested: string } | null;
  // Lo mismo para el teléfono: se averigua y se marca "Ya lo resolví"
  phoneUnknown: { phone: string | null; address: string | null; neighborhood: string | null } | null;
}

// Una fila por cada Líder que le tocó a un Pedagogo (a través de sus
// Coordinadores asignados) — para el roster descargable de Configuración/
// Asignaciones (ver getPedagogoLeaderRoster). El teléfono del Coordinador va
// aparte, para contactarlo si hace falta.
export interface PedagogoLeaderRosterRow {
  pedagogoCedula: string;
  pedagogoName: string;
  leaderCedula: string;
  leaderName: string;
  leaderPhone: string | null;
  leaderEmail: string | null;
  leaderAddress: string | null;
  coordinatorCedula: string;
  coordinatorName: string;
  coordinatorPhone: string | null;
}

// Líderes sueltos cuyo líder es hoy de un Coordinador puntual.
const LEADERS_OF_COORDINATOR = '"leaderCedula" IN (SELECT "personCedula" FROM leaders WHERE "coordinatorCedula" = :coordinatorCedula)';

function fullName(person: { firstName: string; lastName: string } | null | undefined): string {
  if (!person) return '—';
  return `${person.firstName} ${person.lastName}`.trim();
}

export interface VisitRow {
  id: number;
  leaderCedula: string;
  createdAt: Date;
  status: PedagogyStatus;
  hasPublicity: boolean | null;
  addressCorrect: boolean | null;
  suggestedAddress: string | null;
  suggestedNeighborhood: string | null;
  addressUnknown: boolean;
  phoneCorrect: boolean | null;
  suggestedPhone: string | null;
  phoneUnknown: boolean;
  notes: string | null;
  hasLeaderPhoto: boolean;
  hasHousePhoto: boolean;
  leaderFirstName: string | null;
  leaderLastName: string | null;
  leaderPhone: string | null;
  leaderPhone2: string | null;
  leaderAddress: string | null;
  leaderNeighborhood: string | null;
  leaderMunicipality: string | null;
  currentStatus: PedagogyStatus | null;
  coordinatorCedula: string;
  coordinatorFirstName: string | null;
  coordinatorLastName: string | null;
  groupCode: string | null;
  groupName: string | null;
  pedagogoCedula: string;
  pedagogoFirstName: string | null;
  pedagogoLastName: string | null;
  visitCount: number;
}

// "Sugerido por barrio": líderes cuyo barrio coincide con la búsqueda, con
// quién los ve ya (por su Coordinador o sueltos) — para juntarle a un mismo
// Pedagogo los que viven cerca.
export interface LeaderByNeighborhood {
  leaderCedula: string;
  leaderName: string;
  neighborhood: string;
  address: string | null;
  coordinatorCedula: string;
  coordinatorName: string;
  affiliates: number;
  pedagogos: Array<{ cedula: string; name: string }>;
}

const NEIGHBORHOOD_LIMIT = 300;

// Un líder en el mapa del Admin (ver getLeadersLocations)
export interface LeaderLocation {
  personCedula: string;
  coordinatorCedula: string;
  pedagogyStatus: PedagogyStatus | null;
  searchAddress: string | null;
  person: {
    firstName: string;
    lastName: string;
    address: string | null;
    neighborhood: string | null;
    municipality: string | null;
    phone: string | null;
    lat: number | null;
    lng: number | null;
    geoPrecision: string | null;
  };
  coordinator: { person: { firstName: string; lastName: string } } | null;
}

// Lo más larga que puede ser la observación de una visita, y los estados que existen (n.º 163)
export const VISIT_NOTE_MAX = 2000;
const PEDAGOGY_STATUSES: readonly string[] = ['ok', 'revisit', 'flagged'] satisfies PedagogyStatus[];

@Injectable()
export class PedagogyService {
  constructor(
    @InjectRepository(Leader) private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(PedagogyNote) private readonly notesRepository: Repository<PedagogyNote>,
    @InjectRepository(PedagogyAssignment) private readonly assignmentsRepository: Repository<PedagogyAssignment>,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(Person) private readonly peopleRepository: Repository<Person>,
    @InjectRepository(PedagogyLeaderAssignment) private readonly leaderAssignmentsRepository: Repository<PedagogyLeaderAssignment>,
    @Optional() platformJobs?: PlatformJobs,
    // El interruptor «Los Pedagogos ven el historial de visitas» (Configuración)
    @Optional() @InjectRepository(SystemSetting) private readonly settingsRepository?: Repository<SystemSetting>,
    // Lo gratis de Google Maps del mes y el tope del Super Admin (lo comparte con Transporte)
    @Optional() private readonly google?: GoogleUsageService,
  ) {
    this.jobs = platformJobs ?? new InMemoryJobs();
  }

  // Si el geocodificador en segundo plano está corriendo: en la base, uno por
  // campaña (ver PlatformJobs), para que con varios servidores no arranquen
  // dos a la vez. Si el servidor se cae a mitad, el siguiente clic en
  // "Geocodificar" (pasados 5 minutos) retoma lo que quede pendiente.
  private readonly jobs: Jobs;
  private jobKey(): string {
    return `geocode-pedagogy:${tenantStorage.getStore()?.campaignId ?? 0}`;
  }

  private async getAssignedCoordinatorCedulas(pedagogoCedula: string): Promise<string[]> {
    const assignments = await this.assignmentsRepository.find({ where: { pedagogoCedula } });
    return assignments.map((a) => a.coordinatorCedula);
  }

  private async getAssignedLeaderCedulas(pedagogoCedula: string): Promise<string[]> {
    const assignments = await this.leaderAssignmentsRepository.find({ where: { pedagogoCedula } });
    return assignments.map((a) => a.leaderCedula);
  }

  // Verifica que este líder caiga bajo uno de los coordinadores asignados al
  // pedagogo, o que se lo hayan asignado suelto — sin esto, cualquier pedagogo
  // podría evaluar a cualquier líder del sistema con solo saber su cédula.
  async assertPedagogoCanAccessLeader(pedagogoCedula: string, leaderCedula: string): Promise<Leader> {
    const leader = await this.leadersRepository.findOneBy({ personCedula: leaderCedula });
    if (!leader) {
      throw new NotFoundException('Líder no encontrado');
    }
    const assigned =
      (await this.assignmentsRepository.existsBy({ pedagogoCedula, coordinatorCedula: leader.coordinatorCedula })) ||
      (await this.leaderAssignmentsRepository.existsBy({ pedagogoCedula, leaderCedula }));
    if (!assigned) {
      throw new ForbiddenException('Este líder no está entre tus asignados');
    }
    return leader;
  }

  // Líderes que le tocan a este Pedagogo — todos los de sus Coordinadores
  // asignados más los que le asignaron sueltos, con su último estado de
  // pedagogía (una sola consulta: un líder que esté por los dos lados sale una vez).
  // Solo lo que usa su pantalla, con la ubicación para su mapa (ver field-people.ts; n.º 180)
  async getMyLeaders(pedagogoCedula: string): Promise<FieldLeader[]> {
    const [coordinatorCedulas, leaderCedulas] = await Promise.all([
      this.getAssignedCoordinatorCedulas(pedagogoCedula),
      this.getAssignedLeaderCedulas(pedagogoCedula),
    ]);
    const where = [
      ...(coordinatorCedulas.length > 0 ? [{ coordinatorCedula: In(coordinatorCedulas) }] : []),
      ...(leaderCedulas.length > 0 ? [{ personCedula: In(leaderCedulas) }] : []),
    ];
    if (where.length === 0) return [];

    const leaders = await this.leadersRepository.find({
      where,
      relations: ['person', 'coordinator', 'coordinator.person'],
      order: { person: { firstName: 'ASC', lastName: 'ASC' } },
    });
    return leaders.map((l) => fieldLeader(l, true));
  }

  // Mismo mapa que ve el Pedagogo (leaders + su dirección geocodificada), pero
  // para el Admin: sin acotar a un Pedagogo puntual, opcionalmente por Coordinador.
  // El mapa de líderes del Admin: solo lo que usa (antes cada líder con su ficha completa y la de su
  // coordinador: 4,2 MB con 3.000 líderes). searchAddress: la dirección limpia, la misma que se le manda a
  // Google, para «Buscarlo en Google Maps ↗» al poner el líder en el mapa (punto 81); person.geoPrecision dice
  // qué tan exacta quedó.
  async getLeadersLocations(coordinatorCedulas?: string[]): Promise<LeaderLocation[]> {
    const filter = coordinatorCedulas && coordinatorCedulas.length > 0;
    const rows: Array<Record<string, any>> = await this.leadersRepository.query(
      `SELECT l."personCedula", l."coordinatorCedula", l."pedagogyStatus",
              p."firstName", p."lastName", p.address, p.neighborhood, p.municipality, p.phone, p.lat, p.lng, p."geoPrecision",
              cp."firstName" AS "coordFirst", cp."lastName" AS "coordLast"
         FROM leaders l
         JOIN persons p ON p.cedula = l."personCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
        ${filter ? 'WHERE l."coordinatorCedula" = ANY($1)' : ''}
        ORDER BY p."firstName", p."lastName"`,
      filter ? [coordinatorCedulas] : [],
    );
    return rows.map((r) => ({
      personCedula: r.personCedula,
      coordinatorCedula: r.coordinatorCedula,
      pedagogyStatus: r.pedagogyStatus ?? null,
      searchAddress: r.address ? normalizeAddress(r.address) : null,
      person: {
        firstName: r.firstName,
        lastName: r.lastName,
        address: r.address ?? null,
        neighborhood: r.neighborhood ?? null,
        municipality: r.municipality ?? null,
        phone: r.phone ?? null,
        lat: r.lat ?? null,
        lng: r.lng ?? null,
        geoPrecision: r.geoPrecision ?? null,
      },
      coordinator: r.coordFirst != null ? { person: { firstName: r.coordFirst, lastName: r.coordLast } } : null,
    }));
  }

  // «Poner en el mapa» (punto 81): el Admin pone a mano dónde queda la casa de un líder que Google dejó en la
  // calle, el barrio o la ciudad (o no encontró). Queda fija («Puesta en el mapa») hasta que le cambien la
  // dirección; al ubicar no se vuelve a pedir a Google. Igual que la casa de un afiliado en Transporte.
  async setLeaderHome(cedulaInput: string, body: { lat?: unknown; lng?: unknown }) {
    const point = inColombia(body?.lat, body?.lng);
    if (!point) throw new BadRequestException('Ese punto no está en Colombia');
    const cedula = String(cedulaInput ?? '').trim();
    const leader = await this.leadersRepository.findOne({ where: { personCedula: cedula }, relations: ['person'] });
    if (!leader?.person) throw new NotFoundException('Ese líder no es de esta campaña');
    await this.peopleRepository.update(
      { cedula },
      { lat: point.lat, lng: point.lng, geoPrecision: 'manual', geocodedAt: new Date(), geocodedAddress: leader.person.address, geocodeMisses: 0 },
    );
    return { ok: true, precision: 'manual' as const, text: PRECISION_TEXT.manual };
  }

  // Un pedagogo que el Admin dejó en «Solo Actividades» (Pedagogía › Asignaciones, punto 64): no
  // usa las visitas. El de siempre (sin marca) y «Solo Visitas», sí.
  async assertVisitsTab(userId: number): Promise<void> {
    const [row] = await this.leadersRepository.query(`SELECT "fieldTabs" FROM users WHERE id = $1`, [userId]);
    if (row?.fieldTabs === 'activities') {
      throw new ForbiddenException('El admin te dejó solo Actividades: las visitas de Pedagogía no están habilitadas para ti');
    }
  }

  // ¿El Pedagogo de Líderes puede ver las visitas anteriores? Apagado si no se ha tocado (ver SystemSetting)
  async historyOpenForPedagogos(): Promise<boolean> {
    const setting = await this.settingsRepository?.findOneBy({ id: 1 });
    return setting?.pedagogosSeeHistory ?? false;
  }

  // Con el historial apagado, las notas de un líder no se le dan al pedagogo
  async assertHistoryOpen(): Promise<void> {
    if (!(await this.historyOpenForPedagogos())) {
      throw new ForbiddenException('El admin no tiene abierto el historial de visitas para los pedagogos');
    }
  }

  // Lo que el pedagogo ve de sus propias visitas a un líder cuando el historial está apagado: cuántas y la última
  // (sin lo anotado). historyOpen: cómo está el interruptor ahora (si lo prendieron, la pantalla pide el historial).
  async myVisits(pedagogoCedula: string, leaderCedula: string): Promise<{ count: number; lastAt: Date | null; historyOpen: boolean }> {
    const [row] = (await this.notesRepository.manager.query(
      `SELECT count(*)::int AS count, max("createdAt") AS "lastAt" FROM pedagogy_notes WHERE "leaderCedula" = $1 AND "reviewedByCedula" = $2`,
      [leaderCedula, pedagogoCedula],
    )) as Array<{ count: number; lastAt: Date | null }>;
    return { count: row?.count ?? 0, lastAt: row?.lastAt ?? null, historyOpen: await this.historyOpenForPedagogos() };
  }

  async getNotesForLeader(leaderCedula: string): Promise<PedagogyNote[]> {
    return this.notesRepository.find({
      where: { leaderCedula },
      relations: ['reviewedByPerson'],
      order: { createdAt: 'DESC' },
    });
  }

  async createNote(pedagogoCedula: string, input: CreateNoteInput): Promise<PedagogyNote> {
    if (!input.leaderCedula || !input.status) {
      throw new BadRequestException('Falta el líder o el estado de la nota');
    }
    // Campos obligatorios — el frontend ya los exige, pero se valida también
    // aquí para que no se pueda guardar una nota vacía saltándose el formulario.
    if (input.hasPublicity === null || input.addressCorrect === null || input.phoneCorrect === null) {
      throw new BadRequestException('Falta responder si tenía publicidad, si la dirección o el teléfono son correctos');
    }
    if (!input.notes || !input.notes.trim()) {
      throw new BadRequestException('Falta la observación de la visita');
    }
    // Con tope y solo los estados que existen (tanda A2, hallazgo n.º 163): sin eso, una visita podía guardar varios MB
    // que Visitas le arma después al Admin, al Supervisor y al Visor
    if (!PEDAGOGY_STATUSES.includes(input.status)) throw new BadRequestException('Estado de la visita inválido');
    if (input.notes.trim().length > VISIT_NOTE_MAX) {
      throw new BadRequestException(`La observación puede tener hasta ${VISIT_NOTE_MAX.toLocaleString('es-CO')} letras (tiene ${input.notes.trim().length.toLocaleString('es-CO')}).`);
    }
    // Si dijo que la dirección o el teléfono están mal, hace falta la corrección —
    // si no, "Correcciones" en Admin no tendría nada que aplicar para esa visita.
    // Salvo "no vive aquí" / "no sé cuál es el correcto": ahí basta la observación.
    const addressUnknown = input.addressCorrect === false && input.addressUnknown === true;
    if (input.addressCorrect === false && !addressUnknown && !input.suggestedAddress?.trim()) {
      throw new BadRequestException('Falta la dirección corregida (o marca que no vive ahí)');
    }
    const phoneUnknown = input.phoneCorrect === false && input.phoneUnknown === true;
    if (input.phoneCorrect === false && !phoneUnknown && !input.suggestedPhone?.trim()) {
      throw new BadRequestException('Falta el teléfono corregido (o marca que no sabes cuál es)');
    }

    await this.assertPedagogoCanAccessLeader(pedagogoCedula, input.leaderCedula);

    const knownAddress = input.addressCorrect === false && !addressUnknown;
    const knownPhone = input.phoneCorrect === false && !phoneUnknown;
    // Cómo estaba el líder ese día: si después se corrige en su ficha, el aviso se quita solo.
    const person = addressUnknown || phoneUnknown ? await this.peopleRepository.findOneBy({ cedula: input.leaderCedula }) : null;
    const note = this.notesRepository.create({
      leaderCedula: input.leaderCedula,
      reviewedByCedula: pedagogoCedula,
      status: input.status,
      hasPublicity: input.hasPublicity,
      addressCorrect: input.addressCorrect,
      suggestedAddress: knownAddress ? (cleanAddress(input.suggestedAddress) ?? null) : null,
      suggestedNeighborhood: knownAddress ? (neighborhoodValue(input.suggestedNeighborhood) ?? null) : null,
      addressUnknown,
      addressAtVisit: addressUnknown ? (person?.address ?? null) : null,
      phoneCorrect: input.phoneCorrect,
      suggestedPhone: knownPhone ? (cleanPhone(input.suggestedPhone) ?? null) : null,
      phoneUnknown,
      phoneAtVisit: phoneUnknown ? (person?.phone ?? null) : null,
      notes: input.notes.trim(),
    });
    const saved = await this.notesRepository.save(note);

    // El líder cachea el estado de su ÚLTIMA visita, para listar/filtrar rápido
    // sin tener que calcular "la nota más reciente" cada vez.
    await this.leadersRepository.update({ personCedula: input.leaderCedula }, { pedagogyStatus: input.status });

    return saved;
  }

  private async assertPedagogoOwnsNote(pedagogoCedula: string, noteId: number): Promise<PedagogyNote> {
    const note = await this.notesRepository.findOneBy({ id: noteId });
    if (!note) {
      throw new NotFoundException('Nota no encontrada');
    }
    if (note.reviewedByCedula !== pedagogoCedula) {
      throw new ForbiddenException('Esta nota no es tuya');
    }
    return note;
  }

  // GET .../upload-signature — mismo patrón que affiliates.controller.ts:
  // permiso firmado y temporal para subir DIRECTO a Amazon desde el navegador.
  // c<campaña>/pedagogia-lideres/<líder>/<fecha>_visita-<nota>_lider|casa.jpg
  async getUploadSignature(noteId: number, photoType: PedagogyPhotoType, pedagogoCedula: string) {
    const note = await this.assertPedagogoOwnsNote(pedagogoCedula, noteId);
    return photoUploadTicket(leaderVisitPhotoKey(note, photoType));
  }

  async savePhoto(noteId: number, photoType: PedagogyPhotoType, photoPath: string, pedagogoCedula: string): Promise<PedagogyNote> {
    const note = await this.assertPedagogoOwnsNote(pedagogoCedula, noteId);

    // Solo la llave de esta nota y este tipo (la del permiso)
    if (!photoPath || photoPath !== leaderVisitPhotoKey(note, photoType)) {
      throw new BadRequestException('Foto inválida');
    }

    const field = photoType === 'leader' ? 'leaderPhotoPath' : 'housePhotoPath';
    await this.notesRepository.update(noteId, { [field]: photoPath });
    return this.notesRepository.findOneByOrFail({ id: noteId });
  }

  async getPhotoUrl(noteId: number, photoType: PedagogyPhotoType, user: { role: string; personCedula: string }) {
    const note = await this.notesRepository.findOneBy({ id: noteId });
    if (!note) {
      throw new NotFoundException('Nota no encontrada');
    }
    if (user.role === 'pedagogo' && note.reviewedByCedula !== user.personCedula) {
      throw new ForbiddenException('Esta nota no es tuya');
    }

    const photoPath = photoType === 'leader' ? note.leaderPhotoPath : note.housePhotoPath;
    // La nota no se reemplaza: su fecha sirve de versión
    const url = await photoViewUrl(photoPath, note.createdAt);
    if (!url) {
      throw new BadRequestException('Esta nota no tiene esa foto');
    }
    return { url };
  }

  // ---- Vistas de Admin ----

  async getFlagged(): Promise<Leader[]> {
    return this.leadersRepository.find({
      where: { pedagogyStatus: 'flagged' },
      relations: ['person', 'coordinator', 'coordinator.person'],
    });
  }

  async getRevisit(): Promise<Leader[]> {
    return this.leadersRepository.find({
      where: { pedagogyStatus: 'revisit' },
      relations: ['person', 'coordinator', 'coordinator.person'],
    });
  }

  // Todas las visitas (notas) de los Pedagogos a los Líderes que hay hoy, con
  // toda su relación (líder, coordinador, grupo, pedagogo) — para la pestaña
  // "Visitas" y los Excel de Marcados / Volver a ver. latest = solo la última
  // visita de cada líder (su estado de hoy, el mismo de leaders.pedagogyStatus);
  // all = el historial completo, una fila por visita.
  async getVisits(mode: 'latest' | 'all'): Promise<VisitRow[]> {
    const onlyLatest =
      mode === 'latest'
        ? `WHERE n.id IN (SELECT DISTINCT ON ("leaderCedula") id FROM pedagogy_notes ORDER BY "leaderCedula", "createdAt" DESC, id DESC)`
        : '';
    return this.notesRepository.manager.query(
      `SELECT n.id, n."leaderCedula", n."createdAt", n.status, n."hasPublicity", n."addressCorrect", n."suggestedAddress",
              n."suggestedNeighborhood", n."addressUnknown", n."phoneCorrect", n."suggestedPhone", n."phoneUnknown", n.notes,
              n."leaderPhotoPath" IS NOT NULL AS "hasLeaderPhoto", n."housePhotoPath" IS NOT NULL AS "hasHousePhoto",
              lp."firstName" AS "leaderFirstName", lp."lastName" AS "leaderLastName", lp.phone AS "leaderPhone", lp.phone2 AS "leaderPhone2",
              lp.address AS "leaderAddress", lp.neighborhood AS "leaderNeighborhood", lp.municipality AS "leaderMunicipality",
              l."pedagogyStatus" AS "currentStatus", l."coordinatorCedula",
              cp."firstName" AS "coordinatorFirstName", cp."lastName" AS "coordinatorLastName",
              c."groupCode", g.name AS "groupName",
              n."reviewedByCedula" AS "pedagogoCedula", pp."firstName" AS "pedagogoFirstName", pp."lastName" AS "pedagogoLastName",
              vc.total AS "visitCount"
         FROM pedagogy_notes n
         JOIN leaders l ON l."personCedula" = n."leaderCedula"
         -- cuántas visitas tiene cada líder, contadas una sola vez (una
         -- subconsulta por fila tardaba 45 s con 30.000 visitas)
         JOIN (SELECT "leaderCedula", count(*)::int AS total FROM pedagogy_notes GROUP BY "leaderCedula") vc ON vc."leaderCedula" = n."leaderCedula"
         LEFT JOIN persons lp ON lp.cedula = l."personCedula"
         LEFT JOIN coordinators c ON c."personCedula" = l."coordinatorCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
         LEFT JOIN groups g ON g.code = c."groupCode"
         LEFT JOIN persons pp ON pp.cedula = n."reviewedByCedula"
         ${onlyLatest}
        ORDER BY n."createdAt" DESC, n.id DESC`,
    );
  }

  async getPedagogos(): Promise<PublicUser[]> {
    return (await this.usersRepository.find({ where: { role: 'pedagogo' }, relations: ['person'] })).map(publicUser);
  }

  async getAssignments(): Promise<PedagogyAssignment[]> {
    return this.assignmentsRepository.find({ relations: ['pedagogo', 'coordinator', 'coordinator.person'] });
  }

  // Líderes sueltos de cada Pedagogo (ver pedagogy-leader-assignment.entity.ts).
  async getLeaderAssignments(): Promise<PedagogyLeaderAssignment[]> {
    return this.leaderAssignmentsRepository.find({
      relations: ['pedagogo', 'leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person'],
      order: { createdAt: 'DESC' },
    });
  }

  // Búsqueda parcial (el barrio es texto libre, viene del Excel): "las
  // delicias" encuentra "LAS DELICIAS" y "Las Delicias 2" — la pantalla los
  // agrupa por barrio exacto para que se vea la diferencia.
  async leadersByNeighborhood(query: string): Promise<{ leaders: LeaderByNeighborhood[]; more: boolean }> {
    const q = query.trim();
    if (!q) return { leaders: [], more: false };
    // Palabra por palabra y sin tildes (ver person-search.ts)
    const params: string[] = [];

    const rows: Array<{
      leaderCedula: string;
      firstName: string;
      lastName: string;
      neighborhood: string;
      address: string | null;
      coordinatorCedula: string;
      coordinatorFirstName: string | null;
      coordinatorLastName: string | null;
      affiliates: string;
    }> = await this.leadersRepository.manager.query(
      `SELECT l."personCedula" AS "leaderCedula", p."firstName", p."lastName", p.neighborhood, p.address,
              l."coordinatorCedula", cp."firstName" AS "coordinatorFirstName", cp."lastName" AS "coordinatorLastName",
              (SELECT COUNT(*) FROM affiliates a WHERE a."leaderCedula" = l."personCedula") AS affiliates
         FROM leaders l
         JOIN persons p ON p.cedula = l."personCedula"
         LEFT JOIN persons cp ON cp.cedula = l."coordinatorCedula"
        WHERE ${wordsCondition(normText('p.neighborhood'), q, numberedParams(params))}
        ORDER BY p.neighborhood, p."firstName", p."lastName"
        LIMIT ${NEIGHBORHOOD_LIMIT + 1}`,
      params,
    );
    const more = rows.length > NEIGHBORHOOD_LIMIT;
    const shown = rows.slice(0, NEIGHBORHOOD_LIMIT);
    if (shown.length === 0) return { leaders: [], more: false };

    const leaderCedulas = shown.map((r) => r.leaderCedula);
    const coordinatorCedulas = [...new Set(shown.map((r) => r.coordinatorCedula))];
    const [byCoordinator, loose] = await Promise.all([
      this.assignmentsRepository.find({ where: { coordinatorCedula: In(coordinatorCedulas) }, relations: ['pedagogo'] }),
      this.leaderAssignmentsRepository.find({ where: { leaderCedula: In(leaderCedulas) }, relations: ['pedagogo'] }),
    ]);
    const pedagogosOf = (r: (typeof shown)[number]) => {
      const found = new Map<string, string>();
      for (const a of byCoordinator) if (a.coordinatorCedula === r.coordinatorCedula) found.set(a.pedagogoCedula, fullName(a.pedagogo));
      for (const a of loose) if (a.leaderCedula === r.leaderCedula) found.set(a.pedagogoCedula, fullName(a.pedagogo));
      return [...found].map(([cedula, name]) => ({ cedula, name }));
    };

    const byText = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
    const leaders = shown.map((r) => ({
      leaderCedula: r.leaderCedula,
      leaderName: fullName(r),
      neighborhood: r.neighborhood,
      address: r.address,
      coordinatorCedula: r.coordinatorCedula,
      coordinatorName: r.coordinatorFirstName != null ? fullName({ firstName: r.coordinatorFirstName, lastName: r.coordinatorLastName ?? '' }) : '—',
      affiliates: Number(r.affiliates),
      pedagogos: pedagogosOf(r),
    }));
    leaders.sort((a, b) => byText(a.neighborhood, b.neighborhood) || byText(a.coordinatorName, b.coordinatorName) || byText(a.leaderName, b.leaderName));
    return { leaders, more };
  }

  // Asigna varios líderes sueltos (de cualquier Coordinador) a un Pedagogo de
  // una vez. Se saltan los que ya tenía sueltos, los que ya ve porque tiene a
  // su Coordinador completo (covered) y cédulas que no son líderes.
  async assignLeaders(pedagogoCedula: string, leaderCedulas: string[]): Promise<{ assigned: number; skipped: number; covered: number }> {
    const cedulas = [...new Set((Array.isArray(leaderCedulas) ? leaderCedulas : []).map((c) => String(c).trim()).filter(Boolean))];
    if (!pedagogoCedula || cedulas.length === 0) {
      throw new BadRequestException('Falta el pedagogo o los líderes');
    }
    const [leaders, already, coordinatorCedulas] = await Promise.all([
      this.leadersRepository.find({ where: { personCedula: In(cedulas) } }),
      this.leaderAssignmentsRepository.find({ where: { pedagogoCedula, leaderCedula: In(cedulas) } }),
      this.getAssignedCoordinatorCedulas(pedagogoCedula),
    ]);
    const alreadySet = new Set(already.map((a) => a.leaderCedula));
    const coordinatorSet = new Set(coordinatorCedulas);
    const covered = leaders.filter((l) => coordinatorSet.has(l.coordinatorCedula)).length;
    const toCreate = leaders.filter((l) => !alreadySet.has(l.personCedula) && !coordinatorSet.has(l.coordinatorCedula));

    if (toCreate.length > 0) {
      await this.leaderAssignmentsRepository.save(
        toCreate.map((l) => this.leaderAssignmentsRepository.create({ pedagogoCedula, leaderCedula: l.personCedula })),
      );
    }
    return { assigned: toCreate.length, skipped: cedulas.length - toCreate.length, covered };
  }

  async unassignLeader(id: number): Promise<{ deleted: boolean }> {
    const result = await this.leaderAssignmentsRepository.delete(id);
    return { deleted: (result.affected ?? 0) > 0 };
  }

  // Roster descargable (Excel/PDF, ver reportUtils.js en el frontend): para
  // cada Pedagogo, TODOS los líderes de sus Coordinadores asignados, con su
  // info básica y el contacto del Coordinador por si hace falta ubicarlo.
  async getPedagogoLeaderRoster(): Promise<PedagogoLeaderRosterRow[]> {
    const assignments = await this.assignmentsRepository.find({ relations: ['pedagogo', 'coordinator', 'coordinator.person'] });

    const coordinatorCedulas = [...new Set(assignments.map((a) => a.coordinatorCedula))];
    const leaders =
      coordinatorCedulas.length > 0
        ? await this.leadersRepository.find({
            where: { coordinatorCedula: In(coordinatorCedulas) },
            relations: ['person'],
          })
        : [];
    const leadersByCoordinator = new Map<string, Leader[]>();
    for (const leader of leaders) {
      if (!leadersByCoordinator.has(leader.coordinatorCedula)) leadersByCoordinator.set(leader.coordinatorCedula, []);
      leadersByCoordinator.get(leader.coordinatorCedula)!.push(leader);
    }

    const rows: PedagogoLeaderRosterRow[] = [];
    for (const a of assignments) {
      const coordinatorLeaders = leadersByCoordinator.get(a.coordinatorCedula) ?? [];
      for (const leader of coordinatorLeaders) {
        rows.push({
          pedagogoCedula: a.pedagogoCedula,
          pedagogoName: fullName(a.pedagogo),
          leaderCedula: leader.personCedula,
          leaderName: fullName(leader.person),
          leaderPhone: leader.person?.phone ?? null,
          leaderEmail: leader.person?.email ?? null,
          leaderAddress: leader.person?.address ?? null,
          coordinatorCedula: a.coordinatorCedula,
          coordinatorName: fullName(a.coordinator?.person),
          coordinatorPhone: a.coordinator?.person?.phone ?? null,
        });
      }
    }

    // Más los líderes sueltos (sin repetir uno que ya salió por su Coordinador)
    const seen = new Set(rows.map((r) => `${r.pedagogoCedula}|${r.leaderCedula}`));
    for (const a of await this.getLeaderAssignments()) {
      if (!a.leader || seen.has(`${a.pedagogoCedula}|${a.leaderCedula}`)) continue;
      seen.add(`${a.pedagogoCedula}|${a.leaderCedula}`);
      rows.push({
        pedagogoCedula: a.pedagogoCedula,
        pedagogoName: fullName(a.pedagogo),
        leaderCedula: a.leaderCedula,
        leaderName: fullName(a.leader.person),
        leaderPhone: a.leader.person?.phone ?? null,
        leaderEmail: a.leader.person?.email ?? null,
        leaderAddress: a.leader.person?.address ?? null,
        coordinatorCedula: a.leader.coordinatorCedula,
        coordinatorName: fullName(a.leader.coordinator?.person),
        coordinatorPhone: a.leader.coordinator?.person?.phone ?? null,
      });
    }
    return rows;
  }

  async assign(pedagogoCedula: string, coordinatorCedula: string): Promise<PedagogyAssignment> {
    const exists = await this.assignmentsRepository.existsBy({ pedagogoCedula, coordinatorCedula });
    if (exists) {
      throw new BadRequestException('Ese coordinador ya está asignado a este pedagogo');
    }
    const assignment = this.assignmentsRepository.create({ pedagogoCedula, coordinatorCedula });
    return this.assignmentsRepository.save(assignment);
  }

  async unassign(id: number): Promise<{ deleted: boolean }> {
    const result = await this.assignmentsRepository.delete(id);
    return { deleted: (result.affected ?? 0) > 0 };
  }

  // Asignar de una vez desde Asignaciones: Coordinadores completos (los ve con
  // todos sus líderes, también los que entren después) y líderes sueltos, a un
  // mismo Pedagogo. Se salta lo que ya tenía. Si le llega un Coordinador
  // completo, los líderes sueltos de ese Coordinador que ya tenía sobran (ya
  // los ve por el Coordinador) y se quitan, para no contarlos dos veces.
  async assignBulk(
    pedagogoCedula: string,
    coordinatorCedulas: unknown,
    leaderCedulas: unknown,
  ): Promise<{ coordinators: number; leaders: number; skipped: number }> {
    const coordinators = cleanCedulas(coordinatorCedulas);
    const leaders = cleanCedulas(leaderCedulas);
    if (!pedagogoCedula || coordinators.length + leaders.length === 0) {
      throw new BadRequestException('Falta el pedagogo, o los coordinadores o líderes');
    }
    if (!(await this.usersRepository.existsBy({ personCedula: pedagogoCedula, role: 'pedagogo' }))) {
      throw new BadRequestException('Ese pedagogo no existe');
    }

    let newCoordinators: string[] = [];
    if (coordinators.length > 0) {
      const already = new Set(await this.getAssignedCoordinatorCedulas(pedagogoCedula));
      const pending = coordinators.filter((c) => !already.has(c));
      const existing: Array<{ personCedula: string }> =
        pending.length > 0
          ? await this.leadersRepository.manager.query('SELECT "personCedula" FROM coordinators WHERE "personCedula" = ANY($1)', [pending])
          : [];
      newCoordinators = existing.map((c) => c.personCedula);
      if (newCoordinators.length > 0) {
        await this.assignmentsRepository.save(
          newCoordinators.map((coordinatorCedula) => this.assignmentsRepository.create({ pedagogoCedula, coordinatorCedula })),
        );
        await this.leaderAssignmentsRepository
          .createQueryBuilder()
          .delete()
          .from(PedagogyLeaderAssignment)
          .where('"pedagogoCedula" = :pedagogoCedula', { pedagogoCedula })
          .andWhere('"leaderCedula" IN (SELECT "personCedula" FROM leaders WHERE "coordinatorCedula" IN (:...coordinators))', {
            coordinators: newCoordinators,
          })
          .execute();
      }
    }

    const loose = leaders.length > 0 ? await this.assignLeaders(pedagogoCedula, leaders) : { assigned: 0, skipped: 0 };
    return {
      coordinators: newCoordinators.length,
      leaders: loose.assigned,
      skipped: coordinators.length - newCoordinators.length + loose.skipped,
    };
  }

  // Quitar de una vez lo que se marcó en Asignaciones (ej. los 70 líderes de un
  // Pedagogo). Llegan los ids exactos que se ven en pantalla: Coordinadores
  // completos y líderes sueltos. Las visitas ya hechas no se tocan.
  async removeBulk(coordinatorAssignmentIds: unknown, leaderAssignmentIds: unknown): Promise<{ removed: number }> {
    const coordinatorIds = cleanIds(coordinatorAssignmentIds);
    const leaderIds = cleanIds(leaderAssignmentIds);
    if (coordinatorIds.length + leaderIds.length === 0) throw new BadRequestException('No hay asignaciones para quitar');
    const [byCoordinator, byLeader] = await Promise.all([
      coordinatorIds.length > 0 ? this.assignmentsRepository.delete({ id: In(coordinatorIds) }) : null,
      leaderIds.length > 0 ? this.leaderAssignmentsRepository.delete({ id: In(leaderIds) }) : null,
    ]);
    return { removed: (byCoordinator?.affected ?? 0) + (byLeader?.affected ?? 0) };
  }

  // Cuántas asignaciones Pedagogo-Coordinador se borrarían — TODAS, o solo las
  // de un Coordinador puntual. Sobreviven a "Borrar TODO"/"Borrar Coordinador"
  // a propósito (ver pedagogy-assignment.entity.ts); esto sí las borra de verdad.
  // Incluye los líderes sueltos (de ese Coordinador, si se pide uno puntual).
  async previewDeleteAssignments(coordinatorCedula?: string): Promise<{ assignments: number }> {
    const assignments = coordinatorCedula
      ? await this.assignmentsRepository.count({ where: { coordinatorCedula } })
      : await this.assignmentsRepository.count();
    return { assignments: assignments + (await this.countLeaderAssignments(coordinatorCedula)) };
  }

  async deleteAssignments(coordinatorCedula?: string): Promise<{ deleted: number }> {
    const leaderLevel = await this.countLeaderAssignments(coordinatorCedula);
    const leaderDelete = this.leaderAssignmentsRepository.createQueryBuilder().delete().from(PedagogyLeaderAssignment);
    if (coordinatorCedula) {
      const result = await this.assignmentsRepository.delete({ coordinatorCedula });
      await leaderDelete.where(LEADERS_OF_COORDINATOR, { coordinatorCedula }).execute();
      return { deleted: (result.affected ?? 0) + leaderLevel };
    }
    const total = await this.assignmentsRepository.count();
    await this.assignmentsRepository.createQueryBuilder().delete().from(PedagogyAssignment).execute();
    await leaderDelete.execute();
    return { deleted: total + leaderLevel };
  }

  private countLeaderAssignments(coordinatorCedula?: string): Promise<number> {
    const qb = this.leaderAssignmentsRepository.createQueryBuilder();
    if (coordinatorCedula) qb.where(LEADERS_OF_COORDINATOR, { coordinatorCedula });
    return qb.getCount();
  }

  // Cuántas notas se borrarían de este líder, para mostrarlo ANTES de confirmar
  async previewDeleteNotes(leaderCedula: string): Promise<{ notes: number }> {
    const notes = await this.notesRepository.count({ where: { leaderCedula } });
    return { notes };
  }

  // Borra TODAS las notas de Pedagogía de un líder puntual (no borra al líder
  // ni sus afiliados, eso es otra herramienta) y le limpia el estado cacheado
  // — mismo patrón que wipeLeader en system.service.ts, un nivel más específico.
  async deleteNotesForLeader(leaderCedula: string): Promise<{ deleted: number }> {
    const result = await this.notesRepository.delete({ leaderCedula });
    await this.leadersRepository.update({ personCedula: leaderCedula }, { pedagogyStatus: null });
    return { deleted: result.affected ?? 0 };
  }

  // Cuántas notas se borrarían de TODOS los líderes de un Coordinador puntual.
  async previewDeleteNotesForCoordinator(coordinatorCedula: string): Promise<{ notes: number }> {
    const leaderCedulas = (await this.leadersRepository.find({ where: { coordinatorCedula } })).map((l) => l.personCedula);
    if (leaderCedulas.length === 0) return { notes: 0 };
    const notes = await this.notesRepository.count({ where: { leaderCedula: In(leaderCedulas) } });
    return { notes };
  }

  // Borra las notas de TODOS los líderes de un Coordinador puntual — mismo
  // patrón que deleteNotesForLeader, un nivel más arriba.
  async deleteNotesForCoordinator(coordinatorCedula: string): Promise<{ deleted: number }> {
    const leaderCedulas = (await this.leadersRepository.find({ where: { coordinatorCedula } })).map((l) => l.personCedula);
    if (leaderCedulas.length === 0) return { deleted: 0 };
    const result = await this.notesRepository.delete({ leaderCedula: In(leaderCedulas) });
    await this.leadersRepository.update({ coordinatorCedula }, { pedagogyStatus: null });
    return { deleted: result.affected ?? 0 };
  }

  // Cuántas notas se borrarían en total, de TODOS los líderes juntos.
  async previewDeleteAllNotes(): Promise<{ notes: number }> {
    const notes = await this.notesRepository.count();
    return { notes };
  }

  // Borra TODAS las notas de Pedagogía de TODOS los líderes (no solo uno) y
  // limpia el estado cacheado de todos — para empezar de cero con Pedagogía
  // sin tocar la jerarquía (Líderes/Afiliados/Coordinadores), que es otra
  // herramienta aparte.
  async deleteAllNotes(): Promise<{ deleted: number }> {
    const total = await this.notesRepository.count();
    await this.notesRepository.createQueryBuilder().delete().from(PedagogyNote).execute();
    await this.leadersRepository.createQueryBuilder().update(Leader).set({ pedagogyStatus: null }).execute();
    return { deleted: total };
  }

  // ---- Mapa: ubicación de Líderes (geocodificada) y de Pedagogos (en vivo) ----

  // Pedagogos con ubicación conocida (mandada junto con su heartbeat, ver
  // useHeartbeat con withLocation) — para el mapa de "dónde están" del Admin.
  async getPedagogoLocations(): Promise<PedagogoLocation[]> {
    const rows = await this.usersRepository
      .createQueryBuilder('u')
      .innerJoinAndSelect('u.person', 'p')
      .where('u.role = :role', { role: 'pedagogo' })
      .andWhere('u.lat IS NOT NULL')
      .getMany();
    // Solo lo del mapa, nunca la cuenta entera (hallazgo n.º 34)
    return rows.map(pedagogoLocation);
  }

  // Cuántos Líderes con dirección ya tienen coordenadas / siguen sin intentar —
  // para mostrar progreso en el panel de Admin mientras corre en segundo plano.
  // Con coordinatorCedulas se acota a los líderes de esos Coordinadores, para
  // no tener que ubicar a todo el mundo cuando solo hace falta uno o varios.
  //
  // "running" es el estado REAL de la corrida (ver PlatformJobs) — "pending > 0" NO
  // significa que algo esté corriendo ahora mismo, solo que faltan direcciones
  // por intentar. Si un intento anterior murió sin procesar nada (ej. por un
  // corte de red), pending se queda en su valor viejo para siempre; usar solo
  // eso para deshabilitar el botón dejaba el "Geocodificar" bloqueado sin
  // forma de reintentar aunque ya no hubiera ningún job activo.
  async getGeocodeStatus(coordinatorCedulas?: string[]): Promise<{
    total: number;
    geocoded: number;
    pending: number;
    failed: number;
    needFix: number;
    retryLater: number;
    running: boolean;
    problem: string | null;
    googleOff: boolean;
  }> {
    // Primero si sigue corriendo: si ya terminó, los conteos de abajo son los finales
    const job = await this.jobs.status(this.jobKey());
    const withAddress = this.leadersRepository
      .createQueryBuilder('l')
      .innerJoin('l.person', 'p')
      .where('p.address IS NOT NULL')
      .andWhere("p.address != ''");

    if (coordinatorCedulas && coordinatorCedulas.length > 0) {
      withAddress.andWhere('l.coordinatorCedula IN (:...coordinatorCedulas)', { coordinatorCedulas });
    }

    const total = await withAddress.getCount();
    // "pending" incluye tanto los que nunca se han intentado como los que
    // cambiaron de dirección DESPUÉS del último intento (ver NEEDS_GEOCODING_SQL)
    // — esos últimos se vuelven a tomar solos en el próximo "Geocodificar", sin
    // que haga falta "Reintentar fallidos".
    const pending = await withAddress.clone().andWhere(NEEDS_GEOCODING_SQL).getCount();
    const geocoded = await withAddress.clone().andWhere(`NOT ${NEEDS_GEOCODING_SQL}`).andWhere('p.lat IS NOT NULL').getCount();
    // Ya se intentaron CON LA DIRECCIÓN ACTUAL y Google no las encontró — no se
    // vuelven a tocar solas (para no martillar direcciones que de verdad no
    // existen); «Reintentar» las vuelve a pedir con tope (ver geocode-retry.ts).
    const failed = await withAddress.clone().andWhere(FAILED_SQL).getCount();
    const needFix = failed ? await withAddress.clone().andWhere(FAILED_SQL).andWhere(NEEDS_FIX_SQL).getCount() : 0;
    const retryLater = failed ? await withAddress.clone().andWhere(FAILED_SQL).andWhere(RETRY_LATER_SQL).getCount() : 0;

    // problem: si la última corrida se detuvo (clave o cupo de Google), por qué
    return {
      total,
      geocoded,
      pending,
      failed,
      needFix,
      retryLater,
      running: job.running,
      problem: job.running ? null : stopFromProgress(job.progress),
      googleOff: !(await this.googleOn()),
    };
  }

  // ¿El Super Admin dejó prendido Google para esta campaña? (hallazgo n.º 22: Pedagogía también lo respeta)
  private async googleOn(): Promise<boolean> {
    const campaignId = tenantStorage.getStore()?.campaignId;
    if (!this.google || !campaignId) return true;
    return (await this.google.campaign(campaignId)).enabled;
  }

  // Limpia geocodedAt de los líderes que se intentaron y Google no encontró,
  // para que vuelvan a contar como "pendientes" y el próximo "Geocodificar"
  // los tome de nuevo. Solo los que se intentaron hace más de un día y menos
  // de 3 veces (hallazgo n.º 23): cada intento se paga.
  async retryFailedGeocodes(coordinatorCedulas?: string[]): Promise<{ reset: number }> {
    const query = this.leadersRepository
      .createQueryBuilder('l')
      .innerJoin('l.person', 'p')
      .select('l.personCedula', 'personCedula')
      .where('p.address IS NOT NULL')
      .andWhere("p.address != ''")
      .andWhere(FAILED_SQL)
      .andWhere(RETRY_READY_SQL);

    if (coordinatorCedulas && coordinatorCedulas.length > 0) {
      query.andWhere('l.coordinatorCedula IN (:...coordinatorCedulas)', { coordinatorCedulas });
    }

    const rows = await query.getRawMany<{ personCedula: string }>();
    const cedulas = rows.map((r) => r.personCedula);
    if (cedulas.length === 0) return { reset: 0 };

    await this.peopleRepository.update({ cedula: In(cedulas) }, { geocodedAt: null });
    return { reset: cedulas.length };
  }

  // Arranca (si no hay una corrida en curso) la geocodificación de los
  // Líderes con dirección que nunca se han intentado — puede tardar con
  // cientos de líderes, por eso NO se espera aquí, el endpoint que llama esto
  // responde de una vez y el Admin consulta el progreso con
  // getGeocodeStatus(). coordinatorCedulas acota a esos Coordinadores en vez
  // de correr sobre todos los líderes.
  async startGeocodingLeaders(coordinatorCedulas?: string[]): Promise<{ started: boolean }> {
    // Con Google apagado por el Super Admin no se gasta, como en Transporte (hallazgo n.º 22)
    if (!(await this.googleOn())) throw new ForbiddenException(GOOGLE_OFF_MESSAGE);
    const key = this.jobKey();
    if (!(await this.jobs.tryStart(key))) {
      console.warn('Geocodificación: ya hay una corrida en curso, se ignora este clic.');
      return { started: false };
    }

    // Sin cédulas ni direcciones en los registros: son datos personales
    console.warn(`Geocodificación: arrancando (${coordinatorCedulas?.length ? `${coordinatorCedulas.length} coordinador(es)` : 'todos'})`);
    this.jobs.runApart(key, 'Geocodificación', async () => {
      await this.runGeocoding(key, coordinatorCedulas);
      console.warn('Geocodificación: terminó.');
    });
    return { started: true };
  }

  private async runGeocoding(key: string, coordinatorCedulas?: string[]): Promise<void> {
    const query = this.leadersRepository
      .createQueryBuilder('l')
      .innerJoinAndSelect('l.person', 'p')
      .where('p.address IS NOT NULL')
      .andWhere("p.address != ''")
      .andWhere(NEEDS_GEOCODING_SQL);

    if (coordinatorCedulas && coordinatorCedulas.length > 0) {
      query.andWhere('l.coordinatorCedula IN (:...coordinatorCedulas)', { coordinatorCedulas });
    }

    // Si lo apagaron entre el clic y el arranque, no se pide nada
    if (!(await this.googleOn())) return;
    const leaders = await query.getMany();
    console.warn(`Geocodificación: encontró ${leaders.length} líder(es) por intentar.`);
    // Cómo estaba cada uno antes de este intento, para contar las veces seguidas que Google no la encontró
    const previous = new Map(leaders.map((l) => [l.personCedula, l.person]));

    const pool = this.google?.pool('geocode');
    const before = (await this.google?.spentUsd().catch(() => 0)) ?? 0;
    const tally = await geocodeBatch(
      leaders.map((l) => ({
        cedula: l.personCedula,
        address: l.person.address,
        // normalizeAddress() SOLO transforma lo que se le manda a Google —
        // nunca toca persons.address, que sigue guardado completo tal cual se subió.
        query: [normalizeAddress(l.person.address), l.person.municipality, 'Colombia'].filter(Boolean).join(', '),
        formatOnly: onlyFormatChanged(l.person),
      })),
      {
        coords: (t, coords, precision) =>
          this.peopleRepository
            .update(
              { cedula: t.cedula },
              {
                lat: coords?.lat ?? null,
                lng: coords?.lng ?? null,
                geoPrecision: coords ? (precision ?? null) : null,
                geocodedAt: new Date(),
                geocodedAddress: t.address,
                geocodeMisses: nextMisses(previous.get(t.cedula), t.address, !!coords),
              },
            )
            .then(() => undefined),
        formatOnly: (t) => this.peopleRepository.update({ cedula: t.cedula }, { geocodedAddress: t.address }).then(() => undefined),
      },
      pool ? { take: (n) => pool.take(n), giveBack: (n) => pool.giveBack(n) } : {},
    );
    if (pool && this.google) {
      await pool.finish().catch(() => undefined);
      const after = await this.google.spentUsd().catch(() => before);
      await this.google
        .record({
          campaignId: tenantStorage.getStore()?.campaignId ?? null,
          who: 'Pedagogía',
          kind: 'pedagogy',
          what: `Ubicar líderes: ${tally.located} ubicados`,
          geocodes: pool.used,
          routes: 0,
          costUsd: Math.max(0, after - before),
        })
        .catch(() => undefined);
    }
    // La pantalla muestra por qué se detuvo (ver getGeocodeStatus)
    if (tally.stoppedBy) await this.jobs.progress(key, { stoppedBy: stopCode(tally.stoppedBy) });
    // Solo cuántos, nunca a quién ni dónde (ver google-geocoding.util.ts)
    console.warn(`Geocodificación: ${tallyText(tally)}`);
  }

  // GET /pedagogy/corrections/pending — para Admin: todas las correcciones de
  // dirección/teléfono que un Pedagogo sugirió en una visita y todavía no se
  // aplicaron a la Persona real.
  async getPendingCorrections(): Promise<PendingCorrection[]> {
    const notes = await this.notesRepository.find({
      where: [
        { addressCorrect: false, addressCorrectionApplied: false },
        { phoneCorrect: false, phoneCorrectionApplied: false },
      ],
      relations: ['leader', 'leader.person', 'leader.coordinator', 'leader.coordinator.person', 'reviewedByPerson'],
      order: { createdAt: 'DESC' },
    });

    const addressPending = (n: PedagogyNote) => n.addressCorrect === false && !n.addressCorrectionApplied && !!n.suggestedAddress;
    // "No vive aquí" sigue pendiente mientras el líder tenga la misma dirección
    // de ese día — si ya se corrigió en su ficha, se da por resuelto.
    const unknownPending = (n: PedagogyNote) =>
      n.addressCorrect === false &&
      n.addressUnknown &&
      !n.addressCorrectionApplied &&
      (cleanAddress(n.leader?.person?.address ?? undefined) ?? null) === (cleanAddress(n.addressAtVisit ?? undefined) ?? null);
    const phonePending = (n: PedagogyNote) => n.phoneCorrect === false && !n.phoneCorrectionApplied && !!n.suggestedPhone;
    const unknownPhonePending = (n: PedagogyNote) =>
      n.phoneCorrect === false &&
      n.phoneUnknown &&
      !n.phoneCorrectionApplied &&
      (cleanPhone(n.leader?.person?.phone ?? undefined) ?? null) === (cleanPhone(n.phoneAtVisit ?? undefined) ?? null);

    return notes
      .filter((n) => addressPending(n) || unknownPending(n) || phonePending(n) || unknownPhonePending(n))
      .map((n) => ({
        noteId: n.id,
        leaderCedula: n.leaderCedula,
        leaderName: fullName(n.leader?.person),
        coordinatorName: fullName(n.leader?.coordinator?.person),
        reportedBy: fullName(n.reviewedByPerson),
        createdAt: n.createdAt,
        leaderPhone: n.leader?.person?.phone ?? null,
        observation: n.notes,
        addressCorrection: addressPending(n)
          ? {
              previous: n.leader?.person?.address ?? null,
              suggested: n.suggestedAddress!,
              previousNeighborhood: n.leader?.person?.neighborhood ?? null,
              suggestedNeighborhood: n.suggestedNeighborhood,
            }
          : null,
        addressUnknown: unknownPending(n)
          ? { address: n.leader?.person?.address ?? null, neighborhood: n.leader?.person?.neighborhood ?? null }
          : null,
        phoneCorrection: phonePending(n) ? { previous: n.leader?.person?.phone ?? null, suggested: n.suggestedPhone! } : null,
        phoneUnknown: unknownPhonePending(n)
          ? {
              phone: n.leader?.person?.phone ?? null,
              address: n.leader?.person?.address ?? null,
              neighborhood: n.leader?.person?.neighborhood ?? null,
            }
          : null,
      }));
  }

  // POST /pedagogy/corrections/apply — actualiza la Persona real con la
  // corrección sugerida y marca esa corrección como aplicada (la nota en sí
  // nunca se edita ni se borra, solo deja de salir como "pendiente").
  async applyCorrections(items: Array<{ noteId: number; field: 'address' | 'phone' }>): Promise<{ applied: number }> {
    let applied = 0;
    for (const item of items) {
      const note = await this.notesRepository.findOneBy({ id: item.noteId });
      if (!note) continue;

      if (item.field === 'address') {
        if (note.addressCorrect !== false || note.addressCorrectionApplied || !note.suggestedAddress) continue;
        // Con el formato único (las correcciones viejas se anotaban "Calle 45 #23-10, Apto 301").
        await this.peopleRepository.update(
          { cedula: note.leaderCedula },
          { address: cleanAddress(note.suggestedAddress), ...(note.suggestedNeighborhood ? { neighborhood: neighborhoodValue(note.suggestedNeighborhood) } : {}) },
        );
        note.addressCorrectionApplied = true;
        await this.notesRepository.save(note);
        applied++;
      } else if (item.field === 'phone') {
        if (note.phoneCorrect !== false || note.phoneCorrectionApplied || !note.suggestedPhone) continue;
        await this.peopleRepository.update({ cedula: note.leaderCedula }, { phone: cleanPhone(note.suggestedPhone) });
        note.phoneCorrectionApplied = true;
        await this.notesRepository.save(note);
        applied++;
      }
    }
    return { applied };
  }

  // POST /pedagogy/corrections/:noteId/resolve — "Ya lo resolví" para un
  // "no vive aquí" (field 'address') o un "no sé cuál es el número" (field
  // 'phone'): ya se averiguó (o se decidió qué hacer) y deja de salir.
  async resolveUnknown(noteId: number, field: 'address' | 'phone'): Promise<{ resolved: boolean }> {
    const note = await this.notesRepository.findOneBy({ id: noteId });
    const isPhone = field === 'phone';
    if (!note || !(isPhone ? note.phoneUnknown : note.addressUnknown)) throw new NotFoundException('Esa corrección no existe');
    if (isPhone ? !note.phoneCorrectionApplied : !note.addressCorrectionApplied) {
      if (isPhone) note.phoneCorrectionApplied = true;
      else note.addressCorrectionApplied = true;
      await this.notesRepository.save(note);
    }
    return { resolved: true };
  }
}
