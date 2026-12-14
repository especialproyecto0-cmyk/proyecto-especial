import { digitState } from './coordinator-digit.rules.js';

// El líder que digita su propia gente (punto 91 de docs/contexto.md). Lo prende el Admin en
// Digitadores › Líderes que digitan: a cada líder (con su plazo) o a todos los de un coordinador
// de confianza (también los que se le agreguen después). Digita como el ayudante, por el mismo
// camino del coordinador (coordinator-digit.service.ts), pero solo para sí mismo. Sin base.

export type LeaderDigitSource = 'own' | 'trusted' | 'manualOff' | null;

export interface LeaderDigitRow {
  coordinatorCedula: string;
  digitSetting: string | null;
  digitUntil: Date | string | null;
  digitFor: string | null;
}

export interface TrustRow {
  leadersDigit: boolean;
  leadersDigitUntil: Date | string | null;
}

export interface LeaderDigitAccess {
  digitEnabled: boolean;
  digitUntil: Date | null;
  // De dónde sale: lo prendió el Admin para él, su coordinador es de confianza, o se lo apagaron a mano
  source: LeaderDigitSource;
}

const asDate = (value: Date | string | null | undefined): Date | null =>
  value ? new Date(value) : null;

// Lo propio del líder solo vale con el coordinador que tenía cuando se lo prendieron o apagaron:
// si pasa a otro coordinador, vuelve a valer lo del nuevo (que sea o no de confianza)
export function ownSetting(leader: LeaderDigitRow): 'on' | 'off' | null {
  if (!leader.digitFor || leader.digitFor !== leader.coordinatorCedula)
    return null;
  return leader.digitSetting === 'on' || leader.digitSetting === 'off'
    ? leader.digitSetting
    : null;
}

export function leaderDigitAccess(
  leader: LeaderDigitRow,
  coordinator: TrustRow | null | undefined,
): LeaderDigitAccess {
  const own = ownSetting(leader);
  // «Apagado a mano» solo dice algo mientras su coordinador sea de confianza
  if (own === 'off')
    return {
      digitEnabled: false,
      digitUntil: null,
      source: coordinator?.leadersDigit ? 'manualOff' : null,
    };
  if (own === 'on')
    return {
      digitEnabled: true,
      digitUntil: asDate(leader.digitUntil),
      source: 'own',
    };
  if (coordinator?.leadersDigit)
    return {
      digitEnabled: true,
      digitUntil: asDate(coordinator.leadersDigitUntil),
      source: 'trusted',
    };
  return { digitEnabled: false, digitUntil: null, source: null };
}

// 'off' (no puede), 'open' o 'closed' (se le pasó el plazo), como el del coordinador
export function leaderDigitState(
  leader: LeaderDigitRow,
  coordinator: TrustRow | null | undefined,
  now = new Date(),
) {
  const access = leaderDigitAccess(leader, coordinator);
  return {
    state: digitState(access, now),
    until: access.digitUntil,
    source: access.source,
  };
}

// Lo mismo en SQL, con l = leaders y c = su coordinador (para listas y conteos de toda la campaña)
export const LEADER_OWN_SQL = `(l."digitFor" IS NOT NULL AND l."digitFor" = l."coordinatorCedula" AND l."digitSetting" IN ('on', 'off'))`;
export const LEADER_ENABLED_SQL = `(CASE WHEN ${LEADER_OWN_SQL} THEN l."digitSetting" = 'on' ELSE coalesce(c."leadersDigit", false) END)`;
export const LEADER_UNTIL_SQL = `(CASE WHEN ${LEADER_OWN_SQL} THEN l."digitUntil" ELSE c."leadersDigitUntil" END)`;
export const leaderStateSql = (now: string) =>
  `(CASE WHEN NOT ${LEADER_ENABLED_SQL} THEN 'off' WHEN ${LEADER_UNTIL_SQL} IS NOT NULL AND ${LEADER_UNTIL_SQL} <= ${now} THEN 'closed' ELSE 'open' END)`;
export const LEADER_SOURCE_SQL = `(CASE WHEN ${LEADER_OWN_SQL} THEN (CASE WHEN l."digitSetting" = 'on' THEN 'own' WHEN coalesce(c."leadersDigit", false) THEN 'manualOff' ELSE NULL END)
  WHEN coalesce(c."leadersDigit", false) THEN 'trusted' ELSE NULL END)`;

// La planilla del líder: «PEDRO GÓMEZ, LÍDER» (así la reconocen el coordinador, el verificador y el calendario)
const upper = (text: string) => text.trim().replace(/\s+/g, ' ').toUpperCase();
export const LEADER_SHEET_SUFFIX = ', LÍDER';
export const leaderSheetName = (name: string) =>
  `${upper(name) || 'LÍDER'}${LEADER_SHEET_SUFFIX}`;
export const isLeaderSheet = (sheetName: string | null | undefined): boolean =>
  !!sheetName && upper(sheetName).endsWith(LEADER_SHEET_SUFFIX);

// ---- Lo que manda la pantalla del Admin ----

export const LEADER_BULK_MAX = 5000;
// Hasta dónde se puede poner el plazo (lo demás es un error de la fecha)
const FAR = 3 * 365 * 24 * 3600 * 1000;

// El plazo que se escoge: el del coordinador (cada uno el suyo), una fecha o sin fecha límite
export type UntilChoice =
  { mode: 'coordinator' } | { mode: 'date'; date: Date } | { mode: 'none' };

function cleanUntil(
  value: unknown,
  now: Date,
): UntilChoice | { error: string } {
  if (value === undefined || value === 'coordinator')
    return { mode: 'coordinator' };
  if (value === null || value === 'none') return { mode: 'none' };
  if (typeof value !== 'string')
    return { error: 'La fecha límite no es válida' };
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    return { error: 'La fecha límite no es válida' };
  if (date.getTime() <= now.getTime())
    return { error: 'Esa fecha ya pasó: escoge una más adelante' };
  if (date.getTime() - now.getTime() > FAR)
    return { error: 'Esa fecha está muy lejos' };
  return { mode: 'date', date };
}

export function cleanCedulas(
  value: unknown,
  what: string,
): string[] | { error: string } {
  const cedulas = [
    ...new Set(
      (Array.isArray(value) ? value : [])
        .map((c) => String(c ?? '').trim())
        .filter(Boolean),
    ),
  ];
  if (cedulas.length === 0) return { error: `No hay ${what} marcados` };
  if (cedulas.length > LEADER_BULK_MAX)
    return {
      error: `Máximo ${LEADER_BULK_MAX.toLocaleString('es-CO')} ${what} a la vez`,
    };
  if (cedulas.some((c) => c.length > 40))
    return { error: 'Hay una cédula que no es válida' };
  return cedulas;
}

export type LeaderDigitAction = 'on' | 'off' | 'until';

export interface LeaderDigitChange {
  cedulas: string[];
  // Prender (con su plazo), apagar o cambiar el plazo de los que ya pueden
  action: LeaderDigitAction;
  until: UntilChoice | null;
  // «Si a alguno se le vence la cuenta antes, alargarla hasta esa fecha»
  extendAccount: boolean;
}

export function cleanLeaderDigitChange(
  input: unknown,
  now = new Date(),
): LeaderDigitChange | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >;
  const cedulas = cleanCedulas(obj.cedulas, 'líderes');
  if ('error' in cedulas) return cedulas;
  const action = obj.action;
  if (action !== 'on' && action !== 'off' && action !== 'until')
    return { error: 'Falta decir si se prende, se apaga o se cambia el plazo' };
  if (action === 'off')
    return { cedulas, action, until: null, extendAccount: false };
  const until = cleanUntil(obj.until, now);
  if ('error' in until) return until;
  return { cedulas, action, until, extendAccount: obj.extendAccount === true };
}

export interface TrustChange {
  cedulas: string[];
  trusted: boolean;
  until: UntilChoice | null;
}

// Hacer o quitar de confianza a uno o a varios coordinadores
export function cleanTrustChange(
  input: unknown,
  now = new Date(),
): TrustChange | { error: string } {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >;
  const cedulas = cleanCedulas(obj.cedulas, 'coordinadores');
  if ('error' in cedulas) return cedulas;
  if (typeof obj.trusted !== 'boolean')
    return { error: 'Falta decir si se hace o se quita de confianza' };
  if (!obj.trusted) return { cedulas, trusted: false, until: null };
  const until = cleanUntil(obj.until, now);
  if ('error' in until) return until;
  return { cedulas, trusted: true, until };
}

// El plazo escogido en SQL: el del coordinador (columna), una fecha (parámetro) o ninguno
export function untilSql(
  until: UntilChoice | null,
  coordinatorColumn: string,
  param: string,
): string {
  if (!until || until.mode === 'none') return 'NULL';
  if (until.mode === 'coordinator') return coordinatorColumn;
  return `${param}::timestamptz`;
}

export const untilParam = (until: UntilChoice | null): Date | null =>
  until?.mode === 'date' ? until.date : null;

// Los filtros de la lista del Admin
export const LEADER_DIGIT_FILTERS = [
  'all',
  'open',
  'closed',
  'off',
  'noAccount',
  // Punto 92: con campos obligatorios a su medida, y los que pueden digitar con su coordinador
  // suspendido o con la cuenta vencida
  'custom',
  'coordinatorBlocked',
] as const;
export type LeaderDigitFilter = (typeof LEADER_DIGIT_FILTERS)[number];
export const cleanFilter = (value: unknown): LeaderDigitFilter =>
  (LEADER_DIGIT_FILTERS as readonly string[]).includes(String(value))
    ? (value as LeaderDigitFilter)
    : 'all';
