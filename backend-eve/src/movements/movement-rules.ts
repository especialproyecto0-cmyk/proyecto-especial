import { BadRequestException } from '@nestjs/common';
import { colombiaDay } from '../digitizers/digitizer-sheets.rules.js';
import { REMOVAL_REASONS } from '../affiliates/affiliate-removals.service.js';
import type { RemovalReason } from '../affiliates/affiliate-removal.entity.js';

// Reglas de «Movimientos» (ver movements.service.ts y ADR 0010): qué números
// se guardan de cada cosa y cómo se dicen. Sin cédulas ni direcciones.

export type Counts = Record<string, number>;
export type EntryWhat = 'affiliate' | 'leader' | 'coordinator';
// Cómo entró (o salió) lo uno por uno
export type EntryHow = 'manual' | 'digitado' | 'excel' | 'ficha' | 'reconstruido';

export { colombiaDay };

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);

// Sin los ceros (lo guardado queda corto)
export function cleanCounts(counts: Record<string, unknown>): Counts {
  const out: Counts = {};
  for (const [k, v] of Object.entries(counts)) if (num(v) > 0) out[k] = num(v);
  return out;
}

const IN_KEYS = ['affiliatesIn', 'leadersIn', 'coordinatorsIn'];
const OUT_KEYS = ['affiliatesOut', 'leadersOut', 'coordinatorsOut'];

// Lo que suma el calendario: registros (afiliados, líderes y coordinadores) que entraron y salieron
export function inOut(counts: Counts): { added: number; removed: number } {
  return {
    added: IN_KEYS.reduce((s, k) => s + num(counts[k]), 0),
    removed: OUT_KEYS.reduce((s, k) => s + num(counts[k]), 0),
  };
}

// ---- Borrados: lo que respondió cada ruta con @BackupBefore (la llave es el texto del respaldo) ----

type Res = Record<string, any> | null | undefined;
const deleted = (r: Res) => (r?.deleted ?? {}) as Record<string, unknown>;

export const DELETION_COUNTS: Record<string, (r: Res) => Record<string, unknown>> = {
  'Borrar TODO': (r) => ({
    affiliatesOut: deleted(r).affiliates,
    leadersOut: deleted(r).leaders,
    coordinatorsOut: deleted(r).coordinators,
    groups: deleted(r).groups,
    persons: deleted(r).persons,
  }),
  'Borrar un coordinador con su estructura': (r) => ({
    affiliatesOut: deleted(r).affiliates,
    leadersOut: deleted(r).leaders,
    coordinatorsOut: deleted(r).coordinators,
  }),
  'Borrar un líder con sus afiliados': (r) => ({ affiliatesOut: deleted(r).affiliates, leadersOut: deleted(r).leaders }),
  'Borrar afiliados por lista de cédulas': (r) => ({ affiliatesOut: r?.deleted }),
  'Eliminar otra vez a afiliados que habían vuelto': (r) => ({ affiliatesOut: r?.removed }),
  'Borrar líderes por lista de cédulas': (r) => ({ leadersOut: r?.leaders, affiliatesOut: r?.affiliates }),
  'Borrar personas sin uso': (r) => ({ persons: r?.deleted }),
  'Quitar un afiliado devuelto por la verificación': (r) => ({ affiliatesOut: r?.ok ? 1 : 0 }),
  'Borrar credenciales': (r) => ({ credentials: r?.deleted }),
  'Borrar llamadas en bloque': (r) => ({ calls: r?.deleted }),
  'Borrar una ronda de pedagogía de afiliados': (r) => ({ rounds: 1, assignments: r?.assignments, photos: r?.photos }),
  'Quitar fotos de una ronda de pedagogía de afiliados': (r) => ({ photos: r?.removed }),
  'Eliminar afiliados marcados (Excel de Pedagogía de Afiliados)': (r) => ({
    affiliatesOut: Array.isArray(r?.deleted) ? r.deleted.length : 0,
    pending: Array.isArray(r?.stillPending) ? r.stillPending.length : 0,
  }),
  'Borrar asignaciones de pedagogía': (r) => ({ assignments: r?.deleted }),
  'Borrar las notas de pedagogía de un líder': (r) => ({ notes: r?.deleted }),
  'Borrar las notas de pedagogía de un coordinador': (r) => ({ notes: r?.deleted }),
  'Borrar todas las notas de pedagogía': (r) => ({ notes: r?.deleted }),
  'Borrar el historial de revisión de fotos': (r) => ({ photoReviews: r?.deleted }),
  'Borrar el historial de revisión de fotos de un líder': (r) => ({ photoReviews: r?.deleted }),
  'Borrar el historial de revisión de fotos de un coordinador': (r) => ({ photoReviews: r?.deleted }),
};

// Una ruta nueva sin su línea arriba igual queda, con lo que diga «deleted»
export function deletionCounts(reason: string, response: unknown): Counts {
  const r = (response && typeof response === 'object' ? response : null) as Res;
  const pick = DELETION_COUNTS[reason];
  if (pick) return cleanCounts(pick(r));
  return cleanCounts({ deleted: typeof r?.deleted === 'number' ? r.deleted : Array.isArray(r?.deleted) ? r.deleted.length : 0 });
}

// El motivo de un borrado por lista (solo el de la lista: la nota que escribió puede traer nombres)
export function deletionDetail(body: unknown): string | null {
  const reason = (body as { reason?: unknown } | null)?.reason;
  return typeof reason === 'string' && reason in REMOVAL_REASONS ? `Motivo: ${REMOVAL_REASONS[reason as RemovalReason]}` : null;
}

// ---- Cargas de Excel: lo que respondió bulk-upload, fila por fila ----

export type UploadWhat = 'affiliates' | 'leaders' | 'coordinators';

export function uploadCounts(what: UploadWhat, results: unknown): Counts {
  const list = Array.isArray(results) ? (results as Array<Record<string, any>>) : [];
  let fresh = 0;
  let existing = 0;
  let crosses = 0;
  let errors = 0;
  let returned = 0;
  let self = 0;
  for (const r of list) {
    if (r?.success) {
      if (r.isNew) fresh++;
      else existing++;
      if (r.returnedAfterRemoval) returned++;
      if (r.selfAffiliate) self++;
    } else if (/^Cruzado/i.test(String(r?.message ?? ''))) crosses++;
    else errors++;
  }
  const counts: Record<string, number> = { [`${what}In`]: fresh, existing, crosses, errors, returned };
  // El líder nuevo también queda como su propio afiliado
  if (what === 'leaders') counts.affiliatesIn = self;
  return cleanCounts(counts);
}

export const UPLOAD_TITLE: Record<UploadWhat, string> = {
  affiliates: 'Subió un Excel de afiliados',
  leaders: 'Subió un Excel de líderes',
  coordinators: 'Subió un Excel de coordinadores',
};

// ---- Cómo se dice ----

const es = (n: number) => n.toLocaleString('es-CO');

// [llave, singular, plural], en el orden de la pantalla y del Excel
export const COUNT_TEXT: Array<[string, string, string]> = [
  ['affiliatesIn', 'afiliado nuevo', 'afiliados nuevos'],
  ['leadersIn', 'líder nuevo', 'líderes nuevos'],
  ['coordinatorsIn', 'coordinador nuevo', 'coordinadores nuevos'],
  ['existing', 'ya estaba', 'ya estaban'],
  ['moved', 'pasó de líder', 'pasaron de líder'],
  ['kept', 'se quedó con su líder', 'se quedaron con su líder'],
  ['crosses', 'cruce (no entró)', 'cruces (no entraron)'],
  ['leftOut', 'dejado por fuera (ya se había eliminado)', 'dejados por fuera (ya se habían eliminado)'],
  ['errors', 'con error', 'con error'],
  ['invalid', 'no se pudo', 'no se pudieron'],
  ['returned', 'volvió a entrar', 'volvieron a entrar'],
  ['pending', 'queda pendiente', 'quedan pendientes'],
  ['affiliatesOut', 'afiliado borrado', 'afiliados borrados'],
  ['leadersOut', 'líder borrado', 'líderes borrados'],
  ['coordinatorsOut', 'coordinador borrado', 'coordinadores borrados'],
  ['groups', 'grupo', 'grupos'],
  ['persons', 'persona sin uso', 'personas sin uso'],
  ['credentials', 'credencial', 'credenciales'],
  ['calls', 'llamada', 'llamadas'],
  ['rounds', 'ronda', 'rondas'],
  ['assignments', 'asignación', 'asignaciones'],
  ['notes', 'nota de pedagogía', 'notas de pedagogía'],
  ['photos', 'foto', 'fotos'],
  ['photoReviews', 'revisión de foto', 'revisiones de fotos'],
  ['sheets', 'planilla', 'planillas'],
  ['deleted', 'borrado', 'borrados'],
];

const RESTORE_KEYS: Array<[string, string, string]> = [
  ['affiliates', 'afiliado', 'afiliados'],
  ['leaders', 'líder', 'líderes'],
  ['coordinators', 'coordinador', 'coordinadores'],
];

// «1.200 afiliados nuevos · 30 ya estaban · 5 cruces (no entraron)»
export function countsText(counts: Counts, kind?: string): string {
  if (kind === 'restauracion' && RESTORE_KEYS.some(([k]) => k in counts || `${k}Before` in counts)) {
    const parts = RESTORE_KEYS.filter(([k]) => k in counts || `${k}Before` in counts).map(([k, one, many]) => {
      const now = num(counts[k]);
      const before = num(counts[`${k}Before`]);
      return `${es(now)} ${now === 1 ? one : many}${before !== now ? ` (antes ${es(before)})` : ''}`;
    });
    return parts.length ? `Quedaron ${parts.join(' · ')}` : '';
  }
  const parts = COUNT_TEXT.filter(([k]) => num(counts[k]) > 0).map(([k, one, many]) => `${es(num(counts[k]))} ${num(counts[k]) === 1 ? one : many}`);
  return parts.length ? parts.join(' · ') : 'Sin cambios en los registros';
}

const WHAT_TEXT: Record<string, [string, string]> = {
  affiliate: ['afiliado', 'afiliados'],
  leader: ['líder', 'líderes'],
  coordinator: ['coordinador', 'coordinadores'],
};
const ORDER = ['affiliate', 'leader', 'coordinator'];

// «85 afiliados y 3 líderes»
export function whatList(byWhat: Record<string, number>): string {
  const parts = ORDER.filter((w) => num(byWhat[w]) > 0).map((w) => `${es(num(byWhat[w]))} ${num(byWhat[w]) === 1 ? WHAT_TEXT[w][0] : WHAT_TEXT[w][1]}`);
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;
}

export type ActivityRow = { actorName: string; how: string; what: string; added: number; removed: number };
export type ActivityLine = { actorName: string; how: string; added: number; removed: number; text: string };

const HOW_ORDER = ['digitado', 'excel', 'manual', 'ficha', 'reconstruido'];

// Lo uno por uno de un día, por persona y por cómo: «Pedro Pérez digitó 85 afiliados y 3 líderes»
export function activityLines(rows: ActivityRow[]): ActivityLine[] {
  const groups = new Map<string, { actorName: string; how: string; added: Record<string, number>; removed: Record<string, number> }>();
  for (const r of rows) {
    const key = `${r.how}|${r.actorName}`;
    const g = groups.get(key) ?? { actorName: r.actorName, how: r.how, added: {}, removed: {} };
    g.added[r.what] = (g.added[r.what] ?? 0) + num(r.added);
    g.removed[r.what] = (g.removed[r.what] ?? 0) + num(r.removed);
    groups.set(key, g);
  }
  const sum = (o: Record<string, number>) => Object.values(o).reduce((s, n) => s + n, 0);
  return [...groups.values()]
    .map((g) => {
      const who = g.actorName || (g.how === 'manual' || g.how === 'ficha' ? 'El Admin' : 'Sin nombre');
      const added = whatList(g.added);
      const removed = whatList(g.removed);
      let text: string;
      if (g.how === 'digitado') text = `${who} digitó ${added}`;
      else if (g.how === 'excel') text = `${who} subió su Excel sin internet: ${added}`;
      else if (g.how === 'manual') text = `${who} creó a mano ${added}`;
      else if (g.how === 'ficha') text = `${who} quitó desde la ficha ${removed}`;
      else text = g.actorName ? `${added} con «Digitado por ${g.actorName}»` : `${added} sin «Digitado por» (Excel o a mano)`;
      if (g.how !== 'ficha' && g.how !== 'reconstruido' && sum(g.removed) > 0) text += ` y quitó ${removed}`;
      return { actorName: g.actorName, how: g.how, added: sum(g.added), removed: sum(g.removed), text };
    })
    .filter((l) => l.added > 0 || l.removed > 0)
    .sort((a, b) => HOW_ORDER.indexOf(a.how) - HOW_ORDER.indexOf(b.how) || b.added + b.removed - (a.added + a.removed) || a.actorName.localeCompare(b.actorName, 'es'));
}

// Quién: «Ana Gómez (Admin)»
export const ROLE_TEXT: Record<string, string> = {
  admin: 'Admin',
  supervisor: 'Supervisor',
  superadmin: 'Super Admin',
  digitador: 'Digitador',
  coordinator: 'Coordinador',
  ayudante: 'Ayudante',
  viewer: 'Visor',
  visor_aux: 'Auxiliar del Visor',
  leader: 'Líder',
};

// ---- Fechas ----

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function cleanMonth(input: unknown, now = new Date()): string {
  if (input === undefined || input === null || input === '') return colombiaDay(now).slice(0, 7);
  const s = typeof input === 'string' ? input : '';
  if (!MONTH.test(s)) throw new BadRequestException('El mes va como 2026-11');
  return s;
}

export function cleanDay(input: unknown, now = new Date()): string {
  if (input === undefined || input === null || input === '') return colombiaDay(now);
  const s = typeof input === 'string' ? input : '';
  if (!DAY.test(s) || new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) !== s) throw new BadRequestException('El día va como 2026-11-10');
  return s;
}

export const optionalDay = (input: unknown): string | null => (input === undefined || input === null || input === '' ? null : cleanDay(input));

// '2026-11' → ['2026-11-01', '2026-12-01')
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from: `${month}-01`, to: `${next}-01` };
}
