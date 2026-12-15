// Reglas de los coordinadores que digitan y de su verificación que no
// dependen de la base (ver coordinator-digit.service.ts).
import { trimTrailingSlashes } from '../shared/trailing-slash.js';

// Por qué no entra un registro (lo escoge el verificador)
export const REJECT_REASONS = {
  name_mismatch: 'La cédula no coincide con el nombre',
  bad_cedula: 'Cédula no existe o mal escrita',
  duplicate: 'Repetido: ya estaba digitado o en la base',
  deceased: 'Fallecido',
  cancelled: 'Cédula cancelada o suspendida: no puede votar',
  public_force: 'Policía o militar activo: no vota',
  minor: 'Menor de edad',
  fake_data: 'Datos repetidos o inventados',
  // Ya se había eliminado como afiliado (sale la alerta «Ya se eliminó…» al verificar)
  removed_before: 'Ya se había eliminado como afiliado',
  // Verificar otra campaña: la foto de registro es de una foto, de internet o la misma en varias personas
  fake_photo: 'La foto es falsa o repetida',
  other: 'Otro',
} as const;
export type RejectReason = keyof typeof REJECT_REASONS;

export const rejectText = (reason: string | null | undefined, note?: string | null): string => {
  const label = REJECT_REASONS[reason as RejectReason] ?? 'No entró';
  return reason === 'other' && note ? note : label;
};

// «Devolver para corregir»: los datos que el verificador marca como malos
export const RETURN_FIELDS = {
  phone: 'el celular',
  address: 'la dirección',
  name: 'el nombre',
  photo: 'la foto',
  other: 'otro dato',
} as const;
export type ReturnField = keyof typeof RETURN_FIELDS;
const RETURN_ORDER = Object.keys(RETURN_FIELDS) as ReturnField[];
export const RETURN_MAX = 5000;

export function cleanReturn(input: unknown): { fields: ReturnField[]; note: string | null } | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const asked = new Set(Array.isArray(obj.fields) ? obj.fields : []);
  const fields = RETURN_ORDER.filter((f) => asked.has(f));
  if (fields.length === 0) return { error: 'Marca qué dato está mal' };
  const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 200) : '';
  if (fields.includes('other') && !note) return { error: 'Escribe qué otro dato está mal' };
  return { fields, note: note || null };
}

// «Revisa el celular y la dirección. Está repetido en 20.»
export function returnText(fieldsCsv: string | null | undefined, note?: string | null): string {
  const names = String(fieldsCsv ?? '')
    .split(',')
    .filter((f): f is ReturnField => f in RETURN_FIELDS)
    .map((f) => RETURN_FIELDS[f]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : (names[0] ?? 'los datos');
  return `Revisa ${list}.${note ? ` ${note}` : ''}`;
}

export interface CoordinatorAccess {
  digitEnabled: boolean;
  digitUntil: Date | string | null;
  showRejected: boolean;
  showLeaders: boolean;
}

// Si puede digitar hoy: 'off' (no lo tiene), 'open' o 'closed' (se le pasó el plazo)
export function digitState(access: Pick<CoordinatorAccess, 'digitEnabled' | 'digitUntil'> | null | undefined, now = new Date()) {
  if (!access?.digitEnabled) return 'off';
  if (access.digitUntil && new Date(access.digitUntil).getTime() <= now.getTime()) return 'closed';
  return 'open';
}

// Con «Mis Líderes» apagado, el coordinador solo usa lo de digitar (y lo que
// usa cualquier cuenta): lo demás el servidor no se lo entrega.
const ALWAYS: Array<[string, RegExp]> = [
  ['*', /^\/coordinator-digit(\/.*)?$/],
  ['PATCH', /^\/users\/heartbeat$/],
  ['GET', /^\/system\/cities$/],
  ['GET', /^\/neighborhoods$/],
  ['*', /^\/auth(\/.*)?$/],
  // Transporte: sus carros y su inventario de confianza (cada ruta revisa el rol)
  ['*', /^\/transport\/mine(\/.*)?$/],
  // Actividades con sus líderes (punto 64): las abre el Admin para los coordinadores, tengan o no
  // «Mis Líderes»; cada ruta revisa el rol (el ayudante no) y que el líder sea suyo
  ['*', /^\/activities\/mine(\/.*)?$/],
];

export function coordinatorRouteAllowed(method: string, path: string, access: Pick<CoordinatorAccess, 'showLeaders'> | null | undefined): boolean {
  if (access?.showLeaders) return true;
  const m = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  const p = trimTrailingSlashes(path.split('?')[0]) || '/';
  return ALWAYS.some(([allowed, re]) => (allowed === '*' || allowed === m) && re.test(p));
}

const MAX_BULK = 5000;
const dateOrNull = (value: unknown): Date | null | undefined => {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

export interface AccessChange {
  cedulas: string[];
  set: Partial<{ digitEnabled: boolean; digitUntil: Date | null; showRejected: boolean; showLeaders: boolean; verifier: string | null }>;
  // «Alargar también su cuenta» hasta el plazo de digitar (ver updateAccess)
  extendAccount: boolean;
}

// Lo que manda la pantalla para cambiar a uno o a varios coordinadores a la vez
export function cleanAccessChange(input: unknown): AccessChange | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const cedulas = [...new Set((Array.isArray(obj.cedulas) ? obj.cedulas : []).map((c) => String(c ?? '').trim()).filter(Boolean))];
  if (cedulas.length === 0) return { error: 'No hay coordinadores marcados' };
  if (cedulas.length > MAX_BULK) return { error: `Máximo ${MAX_BULK} coordinadores a la vez` };
  const raw = (obj.set && typeof obj.set === 'object' ? obj.set : {}) as Record<string, unknown>;
  const set: AccessChange['set'] = {};
  for (const key of ['digitEnabled', 'showRejected', 'showLeaders'] as const) {
    if (key in raw) {
      if (typeof raw[key] !== 'boolean') return { error: 'Falta decir si se prende o se apaga' };
      set[key] = raw[key];
    }
  }
  if ('digitUntil' in raw) {
    const until = dateOrNull(raw.digitUntil);
    if (until === undefined) return { error: 'La fecha límite no es válida' };
    set.digitUntil = until;
  }
  if ('verifier' in raw) {
    if (raw.verifier !== null && (typeof raw.verifier !== 'string' || !raw.verifier.trim())) return { error: 'Escoge el verificador' };
    set.verifier = raw.verifier === null ? null : (raw.verifier as string).trim();
  }
  if (Object.keys(set).length === 0) return { error: 'No hay nada que cambiar' };
  return { cedulas, set, extendAccount: obj.extendAccount === true };
}

export type VerifyDecision = 'ok' | 'unlisted' | 'rejected';

export interface CleanDecision {
  decision: VerifyDecision;
  reason: RejectReason | null;
  note: string | null;
}

// La decisión del verificador sobre un registro
export function cleanDecision(input: unknown): CleanDecision | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const decision = obj.decision;
  if (decision !== 'ok' && decision !== 'unlisted' && decision !== 'rejected') return { error: 'Escoge si entra o no' };
  if (decision !== 'rejected') return { decision, reason: null, note: null };
  const reason = obj.reason as RejectReason;
  if (!(reason in REJECT_REASONS)) return { error: 'Escoge el motivo' };
  const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 200) : '';
  if (reason === 'other' && !note) return { error: 'Escribe el motivo' };
  return { decision, reason, note: note || null };
}

// «Tabla» del verificador: lo que se corrige en la celda, sin decidir todavía (la cédula no)
export const VERIFY_FIX_FIELDS = ['firstName', 'lastName', 'phone', 'address', 'neighborhood', 'municipality'] as const;
export type VerifyFixField = (typeof VERIFY_FIX_FIELDS)[number];

// Cómo estaba cada dato antes de que el verificador lo corrigiera (en la celda
// o al decidir), para «Deshacer»: se guarda el de antes de la primera
// corrección; si vuelve a quedar como estaba, ya no cuenta. null: nada corregido.
export function mergeFixes(
  fixes: Record<string, string | null> | null | undefined,
  changes: Record<string, { before: string | null; after: string | null }>,
): Record<string, string | null> | null {
  const out: Record<string, string | null> = { ...fixes };
  for (const [field, { before, after }] of Object.entries(changes)) {
    if ((before ?? null) === (after ?? null)) continue;
    if (!Object.hasOwn(out, field)) out[field] = before ?? null;
    if (out[field] === (after ?? null)) delete out[field];
  }
  return Object.keys(out).length ? out : null;
}

// Los números de registro que llegan de la pantalla (sin repetir)
export const cleanIds = (input: unknown): number[] => [
  ...new Set((Array.isArray(input) ? input : []).map(Number).filter((id) => Number.isInteger(id) && id > 0)),
];

// Quien verifica: un digitador con el permiso «Verificar» (solo los
// coordinadores que le asignó el admin) o el admin (cualquiera: los que no
// tienen verificador y, para ayudar, los que sí). Lo que decide el admin
// queda a nombre de «EL ADMIN» y no se le suma a ningún verificador.
export interface Verifier {
  username: string;
  name: string;
  admin: boolean;
}
export const ADMIN_VERIFIER_NAME = 'EL ADMIN';

// Los coordinadores que le tocan a quien verifica (param: su usuario). Al
// admin, todos: el parámetro sigue en la consulta para que lleve los mismos.
export const verifierScope = (v: Verifier, param: string) => (v.admin ? `${param}::text IS NOT NULL` : `c.verifier = ${param}`);

// «Laura Torres» (los nombres se guardan en mayúsculas)
export const titleCase = (name: string) => name.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase());

// Cuando el admin y el verificador abren el mismo registro, gana el primero
// que decide; al otro se le dice quién (y sigue con el siguiente)
export function alreadyDecidedText(draft: Record<string, any> | undefined, me: Verifier) {
  if (!draft) return 'Ese registro ya no está por verificar';
  if (draft.verifiedBy === me.username) return 'Este ya lo habías verificado tú';
  const name = draft.verifiedByName as string | null;
  const who = name ? (name === ADMIN_VERIFIER_NAME ? 'el admin' : titleCase(name)) : null;
  if (!who) return 'Ese registro ya se verificó';
  if (draft.verifyStatus === 'returned') return `${who.charAt(0).toUpperCase()}${who.slice(1)} ya lo devolvió para corregir`;
  return `Este ya lo verificó ${who}`;
}

// El Ayudante con «Foto obligatoria para digitar»: como el coordinador, no digita si al
// coordinador le falta su foto ni a un líder sin foto. Las fotos las toma el coordinador
// (el Ayudante no sube fotos). null: puede digitar.
export function helperPhotoProblem(input: { required: boolean; coordinatorName: string; coordinatorHasPhoto: boolean; leaderHasPhoto: boolean }): string | null {
  if (!input.required) return null;
  const first = titleCase(input.coordinatorName.trim().split(/\s+/)[0] ?? '');
  if (!input.coordinatorHasPhoto) return `${first || 'El coordinador'} todavía no ha puesto su foto. Cuando la ponga, puedes digitar.`;
  if (!input.leaderHasPhoto) return `Este líder todavía no tiene foto: la toma ${first || 'el coordinador'} desde su celular. Cuando la tome, puedes digitarle.`;
  return null;
}
