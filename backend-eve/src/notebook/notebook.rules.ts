import type { AttendeeRole } from './notebook.entities.js';

// Reglas de «Mi libreta» sin base de datos (ver NotebookService y MeetingsService).

export const NOTE_MAX = 2000;
export const NAME_MAX = 120;
export const GUEST_NOTE_MAX = 500;
export const PHONE_MAX = 30;
// Una reunión grande (todos los coordinadores con todos sus líderes) cabe; más
// que esto no es una reunión que se pase de a uno en un celular.
export const MAX_ATTENDEES = 5000;
export const MAX_MARKS = 5000;
export const MAX_PICKS = 500;
export const MAX_PHOTOS = 30;
export const PAGE_MAX = 100;
// Caras que se piden a la vez (las filas que se ven al pasar lista)
export const FACES_MAX = 100;

const DAY = 24 * 3600 * 1000;

// El día de hoy en Colombia (UTC-5, sin horario de verano): 'AAAA-MM-DD'
export function colombiaToday(now = new Date()): string {
  return new Date(now.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

// Inicio y fin (sin incluir) de un día de Colombia
export function colombiaDayRange(day: string): { from: Date; to: Date } {
  const from = new Date(`${day}T05:00:00.000Z`);
  return { from, to: new Date(from.getTime() + DAY) };
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);

// Las fechas de un filtro: hoy, los últimos 7 días, este mes o desde–hasta (días
// de Colombia, el «hasta» incluido). null: sin límite de ese lado.
export function daysFilter(
  query: { when?: unknown; from?: unknown; to?: unknown },
  now = new Date(),
): { from: Date | null; to: Date | null } {
  const today = colombiaToday(now);
  if (query.when === 'today') return colombiaDayRange(today);
  if (query.when === 'week') return { from: colombiaDayRange(shiftDay(today, -6)).from, to: colombiaDayRange(today).to };
  if (query.when === 'month') return { from: colombiaDayRange(`${today.slice(0, 8)}01`).from, to: colombiaDayRange(today).to };
  let a = isDay(query.from) ? query.from : null;
  let b = isDay(query.to) ? query.to : null;
  if (a && b && a > b) [a, b] = [b, a];
  return { from: a ? colombiaDayRange(a).from : null, to: b ? colombiaDayRange(b).to : null };
}

// Texto limpio: sin espacios de más; null si queda vacío
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\r\n/g, '\n').trim();
  if (!text) return null;
  return text.slice(0, max);
}

// Cédulas (o la cédula interna de una cuenta): letras, números, _ y -
export const isPersonKey = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,30}$/.test(v);

// ---- Notas ----

export interface NoteInput {
  personCedula: string | null;
  text: string;
  remindOn: string | null;
}

// remindOn: un día de hoy en adelante (o nada). Hasta 2 años.
function cleanRemind(value: unknown, now: Date): { error: string } | { remindOn: string | null } {
  if (value === null || value === undefined || value === '') return { remindOn: null };
  if (!isDay(value)) return { error: 'La fecha para recordarte no es válida' };
  const today = colombiaToday(now);
  if (value < today) return { error: 'Escoge un día de hoy en adelante para recordarte' };
  if (value > colombiaToday(new Date(now.getTime() + 2 * 365 * DAY))) return { error: 'Escoge un día dentro de los próximos 2 años' };
  return { remindOn: value };
}

export function cleanNoteInput(input: Record<string, unknown> | null | undefined, now = new Date()): { error: string } | NoteInput {
  const body = input ?? {};
  const text = cleanText(body.text, NOTE_MAX);
  if (!text) return { error: 'Escribe la nota' };
  const personCedula = body.personCedula === null || body.personCedula === undefined || body.personCedula === '' ? null : body.personCedula;
  if (personCedula !== null && !isPersonKey(personCedula)) return { error: 'La persona no es válida' };
  const remind = cleanRemind(body.remindOn, now);
  if ('error' in remind) return remind;
  return { personCedula, text, remindOn: remind.remindOn };
}

export interface NotePatch {
  text?: string;
  remindOn?: string | null;
  remindDone?: boolean;
}

export function cleanNotePatch(input: Record<string, unknown> | null | undefined, now = new Date()): { error: string } | NotePatch {
  const body = input ?? {};
  const patch: NotePatch = {};
  if ('text' in body) {
    const text = cleanText(body.text, NOTE_MAX);
    if (!text) return { error: 'Escribe la nota' };
    patch.text = text;
  }
  if ('remindOn' in body) {
    const remind = cleanRemind(body.remindOn, now);
    if ('error' in remind) return remind;
    patch.remindOn = remind.remindOn;
    patch.remindDone = false;
  }
  if ('remindDone' in body) {
    if (typeof body.remindDone !== 'boolean') return { error: 'Dato inválido' };
    patch.remindDone = body.remindDone;
  }
  if (Object.keys(patch).length === 0) return { error: 'No hay nada para cambiar' };
  return patch;
}

// ---- Reuniones ----

export interface MeetingInput {
  name: string;
  place: string;
  startsAt: Date;
}

function cleanStartsAt(value: unknown, now: Date): { error: string } | { startsAt: Date } {
  const at = typeof value === 'string' ? new Date(value) : null;
  if (!at || Number.isNaN(at.getTime())) return { error: 'Escoge el día y la hora de la reunión' };
  if (Math.abs(at.getTime() - now.getTime()) > 2 * 365 * DAY) return { error: 'La fecha de la reunión no es válida' };
  return { startsAt: at };
}

export function cleanMeetingInput(input: Record<string, unknown> | null | undefined, now = new Date()): { error: string } | MeetingInput {
  const body = input ?? {};
  const name = cleanText(body.name, NAME_MAX);
  if (!name) return { error: 'Escribe el nombre de la reunión' };
  const place = cleanText(body.place, NAME_MAX) ?? '';
  const at = cleanStartsAt(body.startsAt, now);
  if ('error' in at) return at;
  return { name, place, startsAt: at.startsAt };
}

export interface MeetingPatch {
  name?: string;
  place?: string;
  startsAt?: Date;
  finished?: boolean;
}

export function cleanMeetingPatch(input: Record<string, unknown> | null | undefined, now = new Date()): { error: string } | MeetingPatch {
  const body = input ?? {};
  const patch: MeetingPatch = {};
  if ('name' in body) {
    const name = cleanText(body.name, NAME_MAX);
    if (!name) return { error: 'Escribe el nombre de la reunión' };
    patch.name = name;
  }
  if ('place' in body) patch.place = cleanText(body.place, NAME_MAX) ?? '';
  if ('startsAt' in body) {
    const at = cleanStartsAt(body.startsAt, now);
    if ('error' in at) return at;
    patch.startsAt = at.startsAt;
  }
  if ('finished' in body) {
    if (typeof body.finished !== 'boolean') return { error: 'Dato inválido' };
    patch.finished = body.finished;
  }
  if (Object.keys(patch).length === 0) return { error: 'No hay nada para cambiar' };
  return patch;
}

// ¿A quién esperas? Los grupos con los que se arma la lista
export interface ListGroups {
  // Coordinadores (solos, sin sus líderes); allCoordinators: todos
  coordinators: string[];
  allCoordinators: boolean;
  // «Líderes de…»: los líderes de esos coordinadores, y el coordinador si withCoordinator
  leadersOf: string[];
  withCoordinator: boolean;
  // Personas sueltas de EVE (cualquier rol)
  people: string[];
  // «Copiar otra reunión»
  copyFrom: number | null;
}

const EMPTY_GROUPS: ListGroups = { coordinators: [], allCoordinators: false, leadersOf: [], withCoordinator: true, people: [], copyFrom: null };

function keyList(value: unknown, label: string): { error: string } | { list: string[] } {
  if (value === undefined || value === null) return { list: [] };
  if (!Array.isArray(value)) return { error: `La lista de ${label} no es válida` };
  if (value.length > MAX_PICKS) return { error: `Escoge hasta ${MAX_PICKS} ${label}` };
  if (!value.every(isPersonKey)) return { error: `La lista de ${label} no es válida` };
  return { list: [...new Set(value)] };
}

export function cleanGroups(input: unknown): { error: string } | ListGroups {
  if (input === undefined || input === null) return { ...EMPTY_GROUPS };
  if (typeof input !== 'object' || Array.isArray(input)) return { error: 'La lista no es válida' };
  const body = input as Record<string, unknown>;
  const coordinators = keyList(body.coordinators, 'coordinadores');
  if ('error' in coordinators) return coordinators;
  const leadersOf = keyList(body.leadersOf, 'coordinadores');
  if ('error' in leadersOf) return leadersOf;
  const people = keyList(body.people, 'personas');
  if ('error' in people) return people;
  const copyFrom = body.copyFrom === undefined || body.copyFrom === null ? null : Number(body.copyFrom);
  if (copyFrom !== null && (!Number.isInteger(copyFrom) || copyFrom <= 0)) return { error: 'La reunión para copiar no es válida' };
  return {
    coordinators: coordinators.list,
    allCoordinators: body.allCoordinators === true,
    leadersOf: leadersOf.list,
    withCoordinator: body.withCoordinator !== false,
    people: people.list,
    copyFrom,
  };
}

// ¿Escogió algún grupo? (para agregar a una reunión que ya existe hace falta al menos uno)
export const hasAnyGroup = (g: ListGroups): boolean =>
  g.allCoordinators || g.coordinators.length > 0 || g.leadersOf.length > 0 || g.people.length > 0 || g.copyFrom !== null;

// Alguien que entra a la lista, de dónde salió y con qué prioridad (si queda
// en dos grupos, cuenta una vez: gana el de «Líderes de…», que es su grupo)
export interface Candidate {
  personCedula: string;
  name: string;
  phone: string | null;
  role: AttendeeRole;
  detail: string;
  groupCedula: string | null;
  groupName: string | null;
  coordinatorName: string | null;
  priority: number;
}

export const PRIORITY = { leadersOf: 0, coordinators: 1, copy: 2, people: 3 } as const;

export function mergeCandidates(candidates: readonly Candidate[]): Candidate[] {
  const best = new Map<string, Candidate>();
  for (const c of candidates) {
    const before = best.get(c.personCedula);
    if (!before || c.priority < before.priority) best.set(c.personCedula, c);
  }
  return [...best.values()];
}

export interface ListSummary {
  total: number;
  coordinators: number;
  leaders: number;
  affiliates: number;
  others: number;
}

export function listSummary(rows: ReadonlyArray<{ role: AttendeeRole }>): ListSummary {
  const count = (role: AttendeeRole) => rows.filter((r) => r.role === role).length;
  return { total: rows.length, coordinators: count('coordinator'), leaders: count('leader'), affiliates: count('affiliate'), others: count('other') };
}

// La persona en la lista: el rol más alto que tiene en la campaña
export function bestRole(flags: { coordinator?: boolean; leader?: boolean; affiliate?: boolean }): AttendeeRole {
  if (flags.coordinator) return 'coordinator';
  if (flags.leader) return 'leader';
  if (flags.affiliate) return 'affiliate';
  return 'other';
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`;

// «12 líderes» · «48 afiliados» · «de Carlos Ruiz»
export function detailOf(role: AttendeeRole, counts: { leaders?: number; affiliates?: number; leaderName?: string | null }): string {
  if (role === 'coordinator') return plural(counts.leaders ?? 0, 'líder', 'líderes');
  if (role === 'leader') return plural(counts.affiliates ?? 0, 'afiliado', 'afiliados');
  if (role === 'affiliate') return counts.leaderName ? `de ${counts.leaderName}` : '';
  return '';
}

// ---- Pasar lista ----

export interface Mark {
  personCedula: string;
  here: boolean;
  at: Date;
}

// Las marcas que manda el celular (también las guardadas sin señal). La
// misma persona dos veces: queda la más nueva. Una hora del futuro (reloj
// del celular adelantado) se toma como ahora.
export function cleanMarks(input: unknown, now = new Date()): { error: string } | { marks: Mark[] } {
  if (!Array.isArray(input) || input.length === 0) return { error: 'No hay marcas para guardar' };
  if (input.length > MAX_MARKS) return { error: `Manda hasta ${MAX_MARKS.toLocaleString('es-CO')} marcas a la vez` };
  const latest = new Map<string, Mark>();
  for (const raw of input) {
    const item = (raw ?? {}) as Record<string, unknown>;
    if (!isPersonKey(item.cedula) || typeof item.here !== 'boolean') return { error: 'Una de las marcas no es válida' };
    const parsed = typeof item.at === 'string' ? new Date(item.at) : now;
    if (Number.isNaN(parsed.getTime())) return { error: 'Una de las marcas no es válida' };
    const at = parsed.getTime() > now.getTime() ? now : parsed;
    const before = latest.get(item.cedula);
    if (!before || before.at.getTime() <= at.getTime()) latest.set(item.cedula, { personCedula: item.cedula, here: item.here, at });
  }
  return { marks: [...latest.values()] };
}

export interface GuestInput {
  clientId: string;
  name: string;
  phone: string | null;
  note: string | null;
}

export function cleanGuest(input: Record<string, unknown> | null | undefined): { error: string } | GuestInput {
  const body = input ?? {};
  const clientId = typeof body.clientId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.clientId) ? body.clientId : null;
  if (!clientId) return { error: 'Dato inválido' };
  const name = cleanText(body.name, NAME_MAX);
  if (!name) return { error: 'Escribe el nombre' };
  const phone = cleanText(body.phone, PHONE_MAX);
  if (phone && !/^[0-9 +()-]+$/.test(phone)) return { error: 'El celular solo lleva números' };
  return { clientId, name, phone, note: cleanText(body.note, GUEST_NOTE_MAX) };
}

export function pageOf(query: Record<string, unknown>): { search: string; limit: number; offset: number } {
  const int = (v: unknown, fallback: number) => (typeof v === 'string' || typeof v === 'number' ? Number.parseInt(String(v), 10) || fallback : fallback);
  const limit = Math.min(PAGE_MAX, Math.max(1, int(query.limit, 30)));
  const offset = Math.max(0, int(query.offset, 0));
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  return { search, limit, offset };
}
