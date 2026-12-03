// Reglas de «Actividades» (punto 64, ADR 0016) que no tocan la base: qué se acepta de la pantalla
// del Admin y del celular, y cómo se leen los filtros de las listas. Así las pruebas las revisan
// sin servidor.

type Err = { error: string };
export const isErr = (v: unknown): v is Err => !!v && typeof v === 'object' && 'error' in (v as object);

export const NAME_MAX = 80;
export const DESCRIPTION_MAX = 200;
export const NOTE_MAX = 300;
export const REASON_MAX = 200;
export const SCOPE_MAX = 5000;
// Cuántos líderes le llegan al celular de una vez (el coordinador tiene decenas; el pedagogo,
// a lo sumo unos cientos): la lista entera, para buscar y trabajar sin señal
export const MINE_PAGE_MAX = 2000;
export const PAGE_MAX = 100;

const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

export type Who = 'coordinators' | 'pedagogos' | 'both';
export const WHO: Who[] = ['coordinators', 'pedagogos', 'both'];
export const whoOf = (a: { forCoordinators: boolean; forPedagogos: boolean }): Who =>
  a.forCoordinators && a.forPedagogos ? 'both' : a.forPedagogos ? 'pedagogos' : 'coordinators';

// A quién va (punto 87): a cada líder (como siempre) o a cada coordinador él mismo
export type Target = 'leaders' | 'coordinators';
export const targetOf = (a: { target?: string | null }): Target => (a.target === 'coordinators' ? 'coordinators' : 'leaders');

export interface ActivityInput {
  name: string;
  description: string | null;
  deadline: string | null;
  target: Target;
  forCoordinators: boolean;
  forPedagogos: boolean;
  coordinatorCedulas: string[] | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export function cleanDate(v: unknown): string | null | undefined {
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !DATE.test(v)) return undefined;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v;
}

// Lo que manda «Nueva actividad» (o «Editar», con partial: solo lo que trae). Al crearla se escoge a
// quién va (to: 'leaders' | 'coordinators'; sin decir, a los líderes) y no cambia después: al editar
// se pasa la de la actividad (current). Para coordinadores: self = cada coordinador la registra él
// mismo, y scope/coordinators = a qué coordinadores va.
export function cleanActivityInput(input: unknown, partial = false, current: Target = 'leaders'): Partial<ActivityInput> | Err {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Partial<ActivityInput> = {};
  let target = current;
  if (!partial) {
    if (o.to !== undefined && o.to !== 'leaders' && o.to !== 'coordinators') return { error: 'Elige a quién va' };
    target = o.to === 'coordinators' ? 'coordinators' : 'leaders';
    out.target = target;
  }
  if (!partial || 'name' in o) {
    const name = text(o.name);
    if (name.length < 2) return { error: 'Escribe el nombre de la actividad' };
    if (name.length > NAME_MAX) return { error: `El nombre es muy largo (máximo ${NAME_MAX} letras)` };
    out.name = name;
  }
  if (!partial || 'description' in o) {
    const description = text(o.description);
    if (description.length > DESCRIPTION_MAX) return { error: `«Qué se entrega» es muy largo (máximo ${DESCRIPTION_MAX} letras)` };
    out.description = description || null;
  }
  if (!partial || 'deadline' in o) {
    const deadline = cleanDate(o.deadline ?? null);
    if (deadline === undefined) return { error: 'La fecha límite no es válida' };
    out.deadline = deadline;
  }
  if (target === 'coordinators') {
    // Las de coordinadores: «Cada coordinador, desde su usuario» (sí o no); los pedagogos van por reparto
    if (!partial || 'self' in o) {
      if (o.self !== undefined && typeof o.self !== 'boolean') return { error: 'Di si cada coordinador la registra él mismo' };
      out.forCoordinators = o.self === true;
      out.forPedagogos = false;
    }
  } else if (!partial || 'who' in o) {
    if (!WHO.includes(o.who as Who)) return { error: 'Elige quién la entrega' };
    out.forCoordinators = o.who !== 'pedagogos';
    out.forPedagogos = o.who !== 'coordinators';
  }
  if (!partial || 'scope' in o) {
    if (o.scope === 'all') out.coordinatorCedulas = null;
    else if (o.scope === 'some') {
      const list = Array.isArray(o.coordinators)
        ? [...new Set(o.coordinators.filter((c) => typeof c === 'string' || typeof c === 'number').map((c) => String(c).trim()).filter(Boolean))]
        : [];
      if (list.length === 0) return { error: 'Elige al menos un coordinador' };
      if (list.length > SCOPE_MAX) return { error: `Son demasiados coordinadores (máximo ${SCOPE_MAX.toLocaleString('es-CO')})` };
      out.coordinatorCedulas = list;
    } else return { error: target === 'coordinators' ? 'Elige a qué coordinadores va' : 'Elige a qué líderes va' };
  }
  return out;
}

export function cleanNote(v: unknown): string | null | Err {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return { error: 'La nota no es válida' };
  const note = v.trim();
  if (note.length > NOTE_MAX) return { error: `La nota es muy larga (máximo ${NOTE_MAX} letras)` };
  return note || null;
}

export function cleanReason(v: unknown): string | Err {
  const reason = text(v);
  if (reason.length < 3) return { error: 'Escribe por qué la borras' };
  if (reason.length > REASON_MAX) return { error: `El motivo es muy largo (máximo ${REASON_MAX} letras)` };
  return reason;
}

// El id que pone el celular a cada entrega (y a cada foto): si llega dos veces, es la misma
export function cleanClientId(v: unknown): string | Err {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : { error: 'Falta el id del celular' };
}

export function cleanCedula(v: unknown): string | Err {
  const c = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  return c && c.length <= 40 && /^[A-Za-z0-9_-]+$/.test(c) ? c : { error: 'Falta el líder' };
}

// Cuándo se entregó, según el celular (sin señal llega después). Si no es creíble (en el futuro o
// de hace más de 30 días), la hora del servidor.
export function cleanDeliveredAt(v: unknown, now = new Date()): Date {
  if (typeof v !== 'string') return now;
  const d = new Date(v);
  const t = d.getTime();
  if (Number.isNaN(t) || t > now.getTime() + 5 * 60_000 || t < now.getTime() - 30 * 86_400_000) return now;
  return d;
}

// Qué ve un pedagogo de líderes en su celular (Pedagogía › Asignaciones). Desde el punto 87, sin
// tocar es «Solo Visitas» (users.fieldTabs vacío); «Visitas y Actividades» se guarda como 'both'.
// Las actividades para coordinadores que le repartan le salen igual (ver mineList).
export type FieldView = 'both' | 'visits' | 'activities';
export const FIELD_VIEWS: FieldView[] = ['both', 'visits', 'activities'];
export const fieldViewOf = (stored: string | null | undefined): FieldView =>
  stored === 'both' || stored === 'activities' ? stored : 'visits';
export const storedFieldView = (view: FieldView): string | null => (view === 'visits' ? null : view);
export function cleanFieldView(v: unknown): FieldView | Err {
  return FIELD_VIEWS.includes(v as FieldView) ? (v as FieldView) : { error: 'Elige qué ve en el celular' };
}

// Cambiar a varios de una vez (casillas o «Prendérselas a todos»)
export const VIEWS_MAX = 2000;
export function cleanFieldViewsChange(input: unknown): { userIds: number[]; view: FieldView } | Err {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const view = cleanFieldView(o.view);
  if (isErr(view)) return view;
  const ids = Array.isArray(o.userIds) ? [...new Set(o.userIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
  if (ids.length === 0) return { error: 'Escoge al menos un pedagogo' };
  if (ids.length > VIEWS_MAX) return { error: `Son demasiados (máximo ${VIEWS_MAX.toLocaleString('es-CO')} a la vez)` };
  return { userIds: ids, view };
}
export const FIELD_VIEW_TEXT: Record<FieldView, string> = {
  both: 'Visitas y Actividades',
  visits: 'Solo Visitas',
  activities: 'Solo Actividades',
};

const int = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : def;
};
const search = (v: unknown) => text(v).slice(0, 60);
const optCedula = (v: unknown) => {
  const c = cleanCedula(v);
  return isErr(c) ? null : c;
};

// Los líderes de una actividad, con filtros (Admin): Entregadas, Faltan o «Ya no es líder»
export type LeaderState = 'delivered' | 'missing' | 'former';
export interface LeadersQuery {
  state: LeaderState;
  coordinator: string | null;
  byRole: 'coordinator' | 'pedagogo' | null;
  by: string | null;
  from: string | null;
  to: string | null;
  search: string;
  limit: number;
  offset: number;
}
export function parseLeadersQuery(q: Record<string, unknown>): LeadersQuery {
  const state = q.state === 'missing' || q.state === 'former' ? q.state : 'delivered';
  return {
    state,
    coordinator: optCedula(q.coordinator),
    byRole: q.byRole === 'coordinator' || q.byRole === 'pedagogo' ? q.byRole : null,
    by: optCedula(q.by),
    from: cleanDate(q.from) ?? null,
    to: cleanDate(q.to) ?? null,
    search: search(q.search),
    limit: int(q.limit, 30, 1, PAGE_MAX),
    offset: int(q.offset, 0, 0, 1_000_000),
  };
}

// Cómo va cada coordinador
export interface CoordinatorsQuery {
  search: string;
  order: 'missing' | 'name' | 'progress';
  limit: number;
  offset: number;
}
export function parseCoordinatorsQuery(q: Record<string, unknown>): CoordinatorsQuery {
  return {
    search: search(q.search),
    order: q.order === 'name' || q.order === 'progress' ? q.order : 'missing',
    limit: int(q.limit, 30, 1, PAGE_MAX),
    offset: int(q.offset, 0, 0, 1_000_000),
  };
}

// Quién entregó (y cuántas)
export interface DeliverersQuery {
  search: string;
  limit: number;
  offset: number;
}
export function parseDeliverersQuery(q: Record<string, unknown>): DeliverersQuery {
  return { search: search(q.search), limit: int(q.limit, 30, 1, PAGE_MAX), offset: int(q.offset, 0, 0, 1_000_000) };
}

export const pct = (done: number, total: number) => (total > 0 ? Math.round((done / total) * 100) : 0);

export const ROLE_TEXT: Record<string, string> = { coordinator: 'coordinador', pedagogo: 'pedagogo de líderes', admin: 'desde la oficina' };

// Una fila del Excel de una actividad
export interface ExportRow {
  leaderName: string | null;
  leaderCedula: string;
  coordinatorName: string | null;
  state: LeaderState;
  deliveredByName: string | null;
  deliveredByRole: string | null;
  deliveredAt: Date | string | null;
  note: string | null;
}
// El título de cada columna es también la llave de cada fila (ver shared/xlsx-stream.ts)
export const EXPORT_COLUMNS = [
  { title: 'Líder', width: 32 },
  { title: 'Cédula del líder', width: 16 },
  { title: 'Coordinador', width: 32 },
  { title: 'Estado', width: 16 },
  { title: 'La entregó', width: 30 },
  { title: 'Rol de quien entregó', width: 20 },
  { title: 'Fecha de entrega', width: 20 },
  { title: 'Nota', width: 40 },
];
const STATE_TEXT: Record<LeaderState, string> = { delivered: 'Entregada', missing: 'Falta', former: 'Ya no es líder' };
const bogota = (at: Date | string | null) =>
  at
    ? new Date(at).toLocaleString('es-CO', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '';
export function toExportRow(r: ExportRow): Record<string, string> {
  return {
    Líder: r.leaderName ?? '',
    'Cédula del líder': r.leaderCedula,
    Coordinador: r.coordinatorName ?? '',
    Estado: STATE_TEXT[r.state],
    'La entregó': r.deliveredByName ?? '',
    'Rol de quien entregó': r.deliveredByRole ? (ROLE_TEXT[r.deliveredByRole] ?? r.deliveredByRole) : '',
    'Fecha de entrega': bogota(r.deliveredAt),
    Nota: r.note ?? '',
  };
}

// ---- Actividades para coordinadores (punto 87) ----

// «Repartir»: la lista de coordinadores con su pedagoga, por páginas y con filtros
export type HandoutState = 'all' | 'unassigned' | 'missing' | 'delivered';
export interface HandoutQuery {
  state: HandoutState;
  group: string | null;
  pedagogo: string | null;
  search: string;
  limit: number;
  offset: number;
}
export const HANDOUT_PAGE = 50;
export function parseHandoutQuery(q: Record<string, unknown>): HandoutQuery {
  const state = q.state === 'unassigned' || q.state === 'missing' || q.state === 'delivered' ? q.state : 'all';
  const group = typeof q.group === 'string' && q.group.trim() && q.group.length <= 40 ? q.group.trim() : null;
  return {
    state,
    group,
    pedagogo: optCedula(q.pedagogo),
    search: search(q.search),
    limit: int(q.limit, HANDOUT_PAGE, 1, PAGE_MAX),
    offset: int(q.offset, 0, 0, 1_000_000),
  };
}

// «Que se la registre: [pedagoga]» a uno o a varios coordinadores (pedagogo: null = quitarla)
export function cleanHandoutChange(input: unknown): { coordinators: string[]; pedagogo: string | null } | Err {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const list = Array.isArray(o.coordinators) ? o.coordinators.map((c) => cleanCedula(c)).filter((c): c is string => !isErr(c)) : [];
  const coordinators = [...new Set(list)];
  if (coordinators.length === 0) return { error: 'Escoge al menos un coordinador' };
  if (coordinators.length > SCOPE_MAX) return { error: `Son demasiados coordinadores (máximo ${SCOPE_MAX.toLocaleString('es-CO')} a la vez)` };
  if (o.pedagogo === null || o.pedagogo === '') return { coordinators, pedagogo: null };
  const pedagogo = cleanCedula(o.pedagogo);
  if (isErr(pedagogo)) return { error: 'Escoge la pedagoga' };
  return { coordinators, pedagogo };
}

// El Excel de una actividad para coordinadores
export type CoordinatorState = 'delivered' | 'missing' | 'former';
export interface CoordinatorExportRow {
  coordinatorName: string | null;
  coordinatorCedula: string;
  groupName: string | null;
  state: CoordinatorState;
  pedagogoName: string | null;
  deliveredByName: string | null;
  deliveredByRole: string | null;
  deliveredAt: Date | string | null;
  note: string | null;
}
export const COORDINATOR_EXPORT_COLUMNS = [
  { title: 'Coordinador', width: 32 },
  { title: 'Cédula del coordinador', width: 18 },
  { title: 'Grupo', width: 22 },
  { title: 'Estado', width: 20 },
  { title: 'Pedagoga repartida', width: 30 },
  { title: 'La registró', width: 30 },
  { title: 'Rol de quien la registró', width: 22 },
  { title: 'Fecha', width: 20 },
  { title: 'Nota', width: 40 },
];
const COORDINATOR_STATE_TEXT: Record<CoordinatorState, string> = { delivered: 'Registrada', missing: 'Falta', former: 'Ya no es coordinador' };
export function toCoordinatorExportRow(r: CoordinatorExportRow): Record<string, string> {
  return {
    Coordinador: r.coordinatorName ?? '',
    'Cédula del coordinador': r.coordinatorCedula,
    Grupo: r.groupName ?? '',
    Estado: COORDINATOR_STATE_TEXT[r.state],
    'Pedagoga repartida': r.pedagogoName ?? '',
    'La registró': r.deliveredByName ?? '',
    'Rol de quien la registró': r.deliveredByRole ? (ROLE_TEXT[r.deliveredByRole] ?? r.deliveredByRole) : '',
    Fecha: bogota(r.deliveredAt),
    Nota: r.note ?? '',
  };
}

// Quién registra desde la oficina: «admin-<usuario>» (el Admin no tiene cédula en su cuenta)
export const officeCedula = (userId: number) => `admin-${userId}`;
