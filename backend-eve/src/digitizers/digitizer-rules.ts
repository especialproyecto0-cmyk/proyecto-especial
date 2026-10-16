// Reglas de los Digitadores que no dependen de la base (ver DigitizersService).

export const DIGITIZER_KINDS = ['affiliates', 'leaders', 'coordinators'] as const;
export type DigitizerKind = (typeof DIGITIZER_KINDS)[number];
export type DigitizerScope = Record<DigitizerKind, boolean>;

// Qué puede digitar, guardado como "affiliates,leaders" (User.digitizerScope).
// Sin nada guardado: solo afiliados (lo de casi siempre).
export function parseScope(text: string | null | undefined): DigitizerScope {
  const parts = new Set(
    String(text ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (parts.size === 0) return { affiliates: true, leaders: false, coordinators: false };
  return { affiliates: parts.has('affiliates'), leaders: parts.has('leaders'), coordinators: parts.has('coordinators') };
}

// De lo que manda la pantalla ({ affiliates: true, leaders: false, … }) al
// texto que se guarda. null = no marcó nada (no se puede).
export function scopeText(input: unknown): string | null {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const kinds = DIGITIZER_KINDS.filter((k) => obj[k] === true);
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
