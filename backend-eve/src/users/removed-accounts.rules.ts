import { BadRequestException } from '@nestjs/common';
import type { UserRole } from './user.entity.js';

// Reglas de «Eliminados» (punto 49, ver docs/adr/0013), aparte para probarlas sin base.

// Las cuentas que se pueden recuperar: las de staff, sin cédula real. Las de
// Credenciales y las del equipo de digitación (Cargas › Digitadores) se ven
// cada una en su pantalla.
export const CREDENTIAL_ROLES: readonly UserRole[] = ['reviewer', 'pedagogo', 'pedagogo_afiliados', 'supervisor', 'viewer', 'visor_aux', 'llamador'];
export const TEAM_ROLES: readonly UserRole[] = ['digitador', 'ayudante'];
export const RECOVERABLE_ROLES: readonly UserRole[] = [...CREDENTIAL_ROLES, ...TEAM_ROLES];

export type RemovedGroup = 'credentials' | 'team';
export const rolesOf = (group: RemovedGroup) => (group === 'team' ? TEAM_ROLES : CREDENTIAL_ROLES);
export const isRecoverable = (role: string | null | undefined) => RECOVERABLE_ROLES.includes(role as UserRole);
export const groupOf = (role: string): RemovedGroup => (TEAM_ROLES.includes(role as UserRole) ? 'team' : 'credentials');

// Para saber si «MARÍA GÓMEZ» ya existió: sin tildes, mayúsculas y un solo espacio
export function nameKey(firstName: unknown, lastName: unknown): string {
  return [firstName, lastName]
    .map((v) => (typeof v === 'string' ? v : ''))
    .join(' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9Ñ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const fmt = new Intl.NumberFormat('es-CO');
const count = (n: number, one: string, many: string) => `${fmt.format(n)} ${n === 1 ? one : many}`;

// Lo que hizo y lo que tiene asignado, contado de la base
export interface AccountCounts {
  visits?: number;
  photos?: number;
  calls?: number;
  reviews?: number;
  typed?: number;
  notes?: number;
  coordinators?: number;
  leaders?: number;
}

// «42 visitas», «310 llamadas»…: lo que hizo, según su rol (vacío si no hizo nada)
export function didText(role: string, c: AccountCounts): string[] {
  const n = (v: number | undefined) => Number(v ?? 0);
  switch (role) {
    case 'pedagogo':
      return n(c.visits) ? [count(n(c.visits), 'visita', 'visitas')] : [];
    case 'pedagogo_afiliados':
      return n(c.photos) ? [count(n(c.photos), 'foto', 'fotos')] : [];
    case 'llamador':
      return n(c.calls) ? [count(n(c.calls), 'llamada', 'llamadas')] : [];
    case 'reviewer':
      return n(c.reviews) ? [count(n(c.reviews), 'foto revisada', 'fotos revisadas')] : [];
    case 'digitador':
    case 'ayudante':
      return n(c.typed) ? [count(n(c.typed), 'persona digitada', 'personas digitadas')] : [];
    case 'viewer':
      return n(c.notes) ? [count(n(c.notes), 'nota en su libreta', 'notas en su libreta')] : ['Solo consultaba'];
    case 'visor_aux':
      return n(c.notes) ? [count(n(c.notes), 'nota en la libreta del Visor', 'notas en la libreta del Visor')] : [];
    default:
      return [];
  }
}

// «3 coordinadores», «12 líderes»: lo que tiene asignado
export function assignedText(c: AccountCounts): string[] {
  const out: string[] = [];
  if (c.coordinators) out.push(count(c.coordinators, 'coordinador', 'coordinadores'));
  if (c.leaders) out.push(count(c.leaders, 'líder', 'líderes'));
  return out;
}

// «Acceso hasta» al recuperar: sin plazo, o una fecha de por lo menos 1 hora desde ahora
const MIN_ACCESS_MS = 60 * 60 * 1000;
export function accessUntilOf(input: unknown, now = new Date()): Date | null {
  if (input === undefined || input === null || input === '') return null;
  const until = typeof input === 'string' || typeof input === 'number' ? new Date(input) : new Date(NaN);
  if (Number.isNaN(until.getTime())) throw new BadRequestException('Esa fecha no es válida');
  if (until.getTime() < now.getTime() + MIN_ACCESS_MS) throw new BadRequestException('El plazo mínimo es 1 hora desde ahora');
  return until;
}

// Lo que le queda al digitador de sus asignaciones guardadas: lo que todavía existe vuelve; lo demás se dice
export function splitSaved(saved: { coordinators?: unknown; leaders?: unknown } | null | undefined, existing: { coordinators: Set<string>; leaders: Set<string> }) {
  const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))] : []);
  const coordinators = list(saved?.coordinators);
  const leaders = list(saved?.leaders);
  return {
    coordinators: coordinators.filter((c) => existing.coordinators.has(c)),
    leaders: leaders.filter((l) => existing.leaders.has(l)),
    goneCoordinators: coordinators.filter((c) => !existing.coordinators.has(c)).length,
    goneLeaders: leaders.filter((l) => !existing.leaders.has(l)).length,
  };
}

// «2 líderes ya no están en la campaña»
export function goneText(gone: { goneCoordinators: number; goneLeaders: number }): string[] {
  const out: string[] = [];
  if (gone.goneCoordinators) out.push(`${count(gone.goneCoordinators, 'coordinador', 'coordinadores')} ya no ${gone.goneCoordinators === 1 ? 'está' : 'están'} en la campaña`);
  if (gone.goneLeaders) out.push(`${count(gone.goneLeaders, 'líder', 'líderes')} ya no ${gone.goneLeaders === 1 ? 'está' : 'están'} en la campaña`);
  return out;
}
