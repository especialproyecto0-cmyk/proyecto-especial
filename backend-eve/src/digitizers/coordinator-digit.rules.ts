// Reglas de los coordinadores que digitan y de su verificación que no
// dependen de la base (ver coordinator-digit.service.ts).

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
  other: 'Otro',
} as const;
export type RejectReason = keyof typeof REJECT_REASONS;

export const rejectText = (reason: string | null | undefined, note?: string | null): string => {
  const label = REJECT_REASONS[reason as RejectReason] ?? 'No entró';
  return reason === 'other' && note ? note : label;
};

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
];

export function coordinatorRouteAllowed(method: string, path: string, access: Pick<CoordinatorAccess, 'showLeaders'> | null | undefined): boolean {
  if (access?.showLeaders) return true;
  const m = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  const p = path.split('?')[0].replace(/\/+$/, '') || '/';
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
