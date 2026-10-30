// Reglas de los Digitadores que no dependen de la base (ver DigitizersService).

export const DIGITIZER_KINDS = ['affiliates', 'leaders', 'coordinators'] as const;
export type DigitizerKind = (typeof DIGITIZER_KINDS)[number];
// Qué digita, y si verifica lo que digitan los coordinadores (ver coordinator-digit.service.ts)
export type DigitizerScope = Record<DigitizerKind, boolean> & { verify: boolean };

// Qué puede hacer, guardado como "affiliates,leaders,verify" (User.digitizerScope).
// Sin nada guardado: solo afiliados (lo de casi siempre).
export function parseScope(text: string | null | undefined): DigitizerScope {
  const parts = new Set(
    String(text ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (parts.size === 0) return { affiliates: true, leaders: false, coordinators: false, verify: false };
  return { affiliates: parts.has('affiliates'), leaders: parts.has('leaders'), coordinators: parts.has('coordinators'), verify: parts.has('verify') };
}

// De lo que manda la pantalla ({ affiliates: true, leaders: false, verify: true, … })
// al texto que se guarda. null = no marcó nada (no se puede).
export function scopeText(input: unknown): string | null {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const kinds = [...DIGITIZER_KINDS, 'verify' as const].filter((k) => obj[k] === true);
  return kinds.length ? kinds.join(',') : null;
}

// Inicio del día de hoy en Colombia (UTC-5, sin horario de verano), para
// "cuántos lleva hoy" aunque el servidor esté en otra zona.
export function colombiaDayStart(now: Date): Date {
  const bogota = new Date(now.getTime() - 5 * 3600 * 1000);
  return new Date(Date.UTC(bogota.getUTCFullYear(), bogota.getUTCMonth(), bogota.getUTCDate(), 5));
}

export const MAX_REQUEST = 999;

// "Pedir digitadores": cuántos (1 a 999), hasta cuándo (opcional, desde hoy)
// y para qué (opcional). Devuelve el error a mostrar, o los datos limpios.
export function cleanRequest(
  input: { count?: unknown; until?: unknown; reason?: unknown },
  now: Date,
): { error: string } | { count: number; until: string | null; reason: string | null } {
  const count = Number(input.count);
  if (!Number.isInteger(count) || count < 1) return { error: 'Escribe cuántos digitadores necesitas' };
  if (count > MAX_REQUEST) return { error: `Máximo ${MAX_REQUEST} por solicitud` };
  let until: string | null = null;
  if (input.until !== undefined && input.until !== null && input.until !== '') {
    until = String(input.until).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(`${until}T00:00:00Z`))) return { error: 'Esa fecha no es válida' };
    const today = colombiaDayStart(now).toISOString().slice(0, 10);
    if (until < today) return { error: 'La fecha ya pasó' };
  }
  const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 500) : null;
  return { count, until, reason };
}

// Nuevo cupo al aprobar: lo que ya tenía más lo aprobado.
export function quotaAfterApproval(current: number, approved: number): number {
  return Math.max(0, current) + approved;
}

// ---- Asignaciones (Cargas › Digitadores › Asignaciones) ----

// Una fila de digitizer_assignments: un coordinador completo o un líder suelto
export interface AssignmentRow {
  id: number;
  digitizerCedula: string;
  coordinatorCedula: string | null;
  leaderCedula: string | null;
}
export type AssignmentData = Omit<AssignmentRow, 'id'>;

export const assignmentData = (r: AssignmentRow): AssignmentData => ({
  digitizerCedula: r.digitizerCedula,
  coordinatorCedula: r.coordinatorCedula,
  leaderCedula: r.leaderCedula,
});

// Cuántas filas se pueden quitar, pasar o deshacer de una vez
export const MAX_BULK = 5000;

// Los id que manda la pantalla (marcados en «Asignados»). null = nada válido.
export function cleanIds(input: unknown): number[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_BULK) return null;
  if (!input.every((id) => Number.isInteger(id) && id > 0)) return null;
  return [...new Set(input as number[])];
}

// Al darle a un digitador un coordinador completo le sobran sus líderes
// sueltos de ese coordinador (ya los ve): las filas que se borran.
export function looseCoveredBy(
  rows: AssignmentRow[],
  digitizerCedula: string,
  coordinatorCedulas: Iterable<string>,
  coordinatorOf: (leaderCedula: string) => string | null | undefined,
): number[] {
  const coordinators = new Set(coordinatorCedulas);
  return rows
    .filter((r) => r.digitizerCedula === digitizerCedula && r.leaderCedula && coordinators.has(coordinatorOf(r.leaderCedula) ?? ''))
    .map((r) => r.id);
}

// «Pasar a otro digitador»: lo marcado deja de ser de quien lo tenía y pasa
// al que recibe, sin repetirle lo que ya ve. Si recibe un coordinador
// completo, se le borran sus sueltos de ese coordinador. Si el que recibe
// solo digita líderes (canLoose = false), los líderes sueltos no le sirven:
// se quedan donde estaban (skipped). Lo que ya era suyo no se toca.
export function planMove(
  rows: AssignmentRow[],
  ids: Iterable<number>,
  target: string,
  coordinatorOf: (leaderCedula: string) => string | null | undefined,
  canLoose = true,
): { removeIds: number[]; add: AssignmentData[]; moved: number; skipped: AssignmentRow[] } {
  const wanted = new Set(ids);
  const picked = rows.filter((r) => wanted.has(r.id) && r.digitizerCedula !== target);
  const theirs = rows.filter((r) => r.digitizerCedula === target);
  const hasCoordinator = new Set(theirs.flatMap((r) => (r.coordinatorCedula ? [r.coordinatorCedula] : [])));
  const hasLeader = new Set(theirs.flatMap((r) => (r.leaderCedula ? [r.leaderCedula] : [])));
  const removeIds = new Set<number>();
  const add: AssignmentData[] = [];
  const skipped: AssignmentRow[] = [];
  const newCoordinators: string[] = [];

  for (const r of picked) {
    if (!r.coordinatorCedula) continue;
    removeIds.add(r.id);
    if (hasCoordinator.has(r.coordinatorCedula)) continue;
    hasCoordinator.add(r.coordinatorCedula);
    newCoordinators.push(r.coordinatorCedula);
    add.push({ digitizerCedula: target, coordinatorCedula: r.coordinatorCedula, leaderCedula: null });
  }
  for (const id of looseCoveredBy(theirs, target, newCoordinators, coordinatorOf)) removeIds.add(id);

  for (const r of picked) {
    if (!r.leaderCedula) continue;
    if (!canLoose) {
      skipped.push(r);
      continue;
    }
    removeIds.add(r.id);
    const coordinator = coordinatorOf(r.leaderCedula);
    if (hasLeader.has(r.leaderCedula) || (coordinator && hasCoordinator.has(coordinator))) continue;
    hasLeader.add(r.leaderCedula);
    add.push({ digitizerCedula: target, coordinatorCedula: null, leaderCedula: r.leaderCedula });
  }
  return { removeIds: [...removeIds], add, moved: picked.length - skipped.length, skipped };
}

// «Deshacer» después de quitar o pasar: lo que el servidor devolvió en
// `undo` (borrar lo que se creó y volver a poner lo que se quitó). null = no
// es válido. Cada fila tiene un coordinador o un líder, no los dos.
export function cleanUndo(input: unknown): { remove: number[]; add: AssignmentData[] } | null {
  const obj = (input && typeof input === 'object' ? input : {}) as { remove?: unknown; add?: unknown };
  const remove = obj.remove === undefined ? [] : obj.remove;
  const add = obj.add === undefined ? [] : obj.add;
  if (!Array.isArray(remove) || !Array.isArray(add)) return null;
  if (remove.length + add.length === 0 || remove.length > MAX_BULK || add.length > MAX_BULK) return null;
  if (!remove.every((id) => Number.isInteger(id) && id > 0)) return null;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const rows: AssignmentData[] = [];
  for (const raw of add) {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const digitizerCedula = text(r.digitizerCedula);
    const coordinatorCedula = text(r.coordinatorCedula);
    const leaderCedula = text(r.leaderCedula);
    if (!digitizerCedula || !coordinatorCedula === !leaderCedula) return null;
    rows.push({ digitizerCedula, coordinatorCedula, leaderCedula });
  }
  return { remove: [...new Set(remove as number[])], add: rows };
}
