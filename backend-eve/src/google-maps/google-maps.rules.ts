// Google Maps con tope (docs/contexto.md, punto 44): ubicar casas y puestos
// (Geocoding) y medir el camino a pie hasta el puesto (Routes, «Compute Route
// Matrix»). Google regala cada mes unos 10.000 de cada servicio, por separado;
// después cobra unos US$5 por cada 1.000 (precio de lista; ajustable con
// GOOGLE_FREE_GEOCODE, GOOGLE_FREE_ROUTES y GOOGLE_PRICE_PER_1000). EVE lleva la
// cuenta del mes y no pasa de lo que deja el Super Admin: «solo lo gratis» o un
// tope en dólares.

export type GoogleKind = 'geocode' | 'route';
export const GOOGLE_KINDS: GoogleKind[] = ['geocode', 'route'];
export type GoogleMode = 'free' | 'budget';

export interface GoogleLimits {
  free: Record<GoogleKind, number>;
  // US$ por cada 1.000 después de lo gratis
  price: number;
}

export interface GoogleSettingsView {
  mode: GoogleMode;
  budgetUsd: number;
}

export type Usage = Partial<Record<GoogleKind, number>>;

const positive = (value: unknown, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export function limitsFrom(env: Record<string, string | undefined>): GoogleLimits {
  return {
    free: {
      geocode: Math.floor(positive(env.GOOGLE_FREE_GEOCODE, 10_000)),
      route: Math.floor(positive(env.GOOGLE_FREE_ROUTES, 10_000)),
    },
    price: positive(env.GOOGLE_PRICE_PER_1000, 5),
  };
}

// El mes en Colombia: «2026-11»
export function monthOf(now: Date): string {
  return new Date(now.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 7);
}

// El día en Colombia: «2026-11-12»
export function dayOf(now: Date): string {
  return new Date(now.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

// La hora en Colombia (0 a 23)
export function hourOf(now: Date): number {
  return new Date(now.getTime() - 5 * 3600 * 1000).getUTCHours();
}

// Lo que cuesta lo usado en el mes (solo lo que pasa de lo gratis)
export function costUsd(usage: Usage, limits: GoogleLimits): number {
  let total = 0;
  for (const kind of GOOGLE_KINDS) total += (Math.max(0, (usage[kind] ?? 0) - limits.free[kind]) * limits.price) / 1000;
  return Math.round(total * 100) / 100;
}

// Cuántos de los que se piden se pueden usar todavía este mes
export function grant(kind: GoogleKind, want: number, usage: Usage, settings: GoogleSettingsView, limits: GoogleLimits): number {
  if (want <= 0) return 0;
  const freeLeft = Math.max(0, limits.free[kind] - (usage[kind] ?? 0));
  if (settings.mode !== 'budget' || limits.price <= 0) return Math.min(want, freeLeft);
  const moneyLeft = Math.max(0, settings.budgetUsd - costUsd(usage, limits));
  const paidLeft = Math.floor((moneyLeft / limits.price) * 1000 + 1e-9);
  return Math.min(want, freeLeft + paidLeft);
}

// Lo que costaría usar tantos más este mes (antes de calcular)
export function estimate(more: Usage, usage: Usage, limits: GoogleLimits): { usd: number; free: Record<GoogleKind, number> } {
  const after: Usage = {};
  for (const kind of GOOGLE_KINDS) after[kind] = (usage[kind] ?? 0) + (more[kind] ?? 0);
  const free = {} as Record<GoogleKind, number>;
  for (const kind of GOOGLE_KINDS) free[kind] = Math.max(0, limits.free[kind] - (usage[kind] ?? 0));
  return { usd: Math.round((costUsd(after, limits) - costUsd(usage, limits)) * 100) / 100, free };
}

// ---- Qué tan exacta quedó una dirección (Google lo dice en cada respuesta) ----

// exact: la casa (o la esquina); street: solo la calle; barrio: solo el barrio;
// city: solo la ciudad. 'manual': el admin puso el punto en el mapa.
export type HousePrecision = 'exact' | 'street' | 'barrio' | 'city' | 'manual';
// Con estas sí se mide el camino
export const MEASURABLE_HOUSE: HousePrecision[] = ['exact', 'manual'];

const POINT_TYPES = ['street_address', 'premise', 'subpremise', 'establishment', 'point_of_interest', 'intersection', 'plus_code', 'school'];
const BARRIO_TYPES = ['neighborhood', 'sublocality', 'sublocality_level_1', 'sublocality_level_2', 'colloquial_area', 'postal_code'];

export function precisionOf(result: { types?: string[]; geometry?: { location_type?: string } } | null | undefined): Exclude<HousePrecision, 'manual'> {
  const types = new Set(result?.types ?? []);
  if (POINT_TYPES.some((t) => types.has(t)) && result?.geometry?.location_type !== 'APPROXIMATE') return 'exact';
  if (types.has('route')) return 'street';
  if (BARRIO_TYPES.some((t) => types.has(t))) return 'barrio';
  return 'city';
}

// Lo que se le dice al admin: «Solo la calle» · «Solo el barrio» · «Solo la ciudad»
export const PRECISION_TEXT: Record<HousePrecision, string> = {
  exact: 'La casa',
  street: 'Solo la calle',
  barrio: 'Solo el barrio',
  city: 'Solo la ciudad',
  manual: 'Puesta en el mapa',
};

// Puestos: 'exacto' (el colegio, por OpenStreetMap o Google), 'calle', 'no encontrado',
// 'manual' (el admin lo movió en el mapa). Con estos sí se mide.
export const MEASURABLE_PLACE = ['exacto', 'manual'];

// ---- El camino a pie ----

// «720s» → 720
export function seconds(duration: unknown): number | null {
  if (typeof duration === 'number' && Number.isFinite(duration)) return Math.round(duration);
  const m = typeof duration === 'string' ? /^(\d+(?:\.\d+)?)s$/.exec(duration.trim()) : null;
  return m ? Math.round(Number(m[1])) : null;
}

// La clave de lo medido: la casa y el puesto (si cambia uno, se vuelve a medir).
// Se arma en SQL para que lo que se guarda y lo que se compara salgan igual.
export const WALK_KEY_SQL = `concat(round(p.lat::numeric, 5), ',', round(p.lng::numeric, 5), '|', round(vp.lat::numeric, 5), ',', round(vp.lng::numeric, 5))`;

// Un punto en Colombia (para «Poner en el mapa»)
export function inColombia(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la < -4.5 || la > 13.6 || ln < -82 || ln > -66.8) return null;
  return { lat: la, lng: ln };
}

// De a tantos: [1…60] de a 25 → [1…25], [26…50], [51…60]
export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
