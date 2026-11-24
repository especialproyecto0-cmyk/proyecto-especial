import { NEEDS_GEOCODING_SQL } from '../shared/google-geocoding.util.js';

// «Reintentar» las direcciones de líderes que Google no encontró (hallazgo n.º 23, punto 72). Cada intento se paga,
// así que la misma dirección se vuelve a pedir solo un día después del último intento y como mucho 3 veces; después
// hay que corregirla. Si la corrigen, cuenta como nueva (NEEDS_GEOCODING_SQL) y vuelve a empezar.
export const MAX_GEOCODE_MISSES = 3;
const RETRY_AFTER = `interval '1 day'`;

// Se intentó con la dirección de hoy y Google no la encontró (los errores de Google quedan pendientes, no aquí)
export const FAILED_SQL = `(NOT ${NEEDS_GEOCODING_SQL} AND p.lat IS NULL)`;
// Ya no se reintenta: hay que corregir la dirección
export const NEEDS_FIX_SQL = `COALESCE(p."geocodeMisses", 0) >= ${MAX_GEOCODE_MISSES}`;
// Se intentó hace menos de un día: se puede reintentar mañana
export const RETRY_LATER_SQL = `(COALESCE(p."geocodeMisses", 0) < ${MAX_GEOCODE_MISSES} AND p."geocodedAt" > now() - ${RETRY_AFTER})`;
// Se puede reintentar ya
export const RETRY_READY_SQL = `(COALESCE(p."geocodeMisses", 0) < ${MAX_GEOCODE_MISSES} AND p."geocodedAt" <= now() - ${RETRY_AFTER})`;

// Cuántas veces seguidas no la encontró, después de este intento: 0 si la encontró; si la dirección cambió desde el
// intento anterior, empieza otra vez en 1
export function nextMisses(
  before: { geocodedAddress: string | null; geocodeMisses?: number | null } | undefined,
  address: string,
  found: boolean,
): number {
  if (found) return 0;
  return before && before.geocodedAddress === address ? (before.geocodeMisses ?? 0) + 1 : 1;
}
