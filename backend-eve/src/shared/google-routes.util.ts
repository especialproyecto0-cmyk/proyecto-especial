import { seconds } from '../google-maps/google-maps.rules.js';
import type { GeocodeStop } from './google-geocoding.util.js';
import { googleReason } from './google-reason.js';

// El camino a pie, como en Google Maps (Routes API, «Compute Route Matrix»):
// de varias casas a un mismo puesto en una sola consulta. Google cobra por cada
// casa (cada «elemento»), encuentre o no el camino. Los registros nunca llevan
// las coordenadas (son datos personales): solo el estado o el tipo de error.

const ROUTES_URL = 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix';
const ROUTES_TIMEOUT_MS = 20_000;
// Solo lo que hace falta: con estos campos es el nivel «Essentials» (el más barato)
const FIELD_MASK = 'originIndex,destinationIndex,status,condition,distanceMeters,duration';

export interface LatLng {
  lat: number;
  lng: number;
}

// Por cada casa (en el orden en que se mandaron): metros y segundos a pie, o null si no hay camino
export type WalkResult =
  | { kind: 'ok'; items: Array<{ meters: number | null; seconds: number | null }> }
  | { kind: 'error'; reason: GeocodeStop | 'rate' | 'other' };

type Element = { originIndex?: number; condition?: string; distanceMeters?: number; duration?: unknown; status?: { code?: number } };

export async function walkMatrix(origins: LatLng[], destination: LatLng): Promise<WalkResult> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) return { kind: 'error', reason: 'key' };
  if (origins.length === 0) return { kind: 'ok', items: [] };
  // GOOGLE_ROUTES_URL: solo para probar con un Google de mentira
  const url = process.env.GOOGLE_ROUTES_URL || ROUTES_URL;
  const point = (p: LatLng) => ({ waypoint: { location: { latLng: { latitude: p.lat, longitude: p.lng } } } });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ROUTES_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': FIELD_MASK },
      body: JSON.stringify({ origins: origins.map(point), destinations: [point(destination)], travelMode: 'WALK' }),
    });
    if (!res.ok) {
      // El motivo que da Google (p. ej. «Routes API» sin prender o no permitida en la clave): sin la clave
      console.warn(`Caminos a pie: Google respondió HTTP ${res.status}${await googleReason(res, apiKey)}`);
      return { kind: 'error', reason: res.status === 403 || res.status === 401 ? 'key' : res.status === 429 ? 'rate' : 'other' };
    }
    const data: unknown = await res.json();
    const elements: Element[] = Array.isArray(data) ? (data as Element[]) : [];
    const items: Array<{ meters: number | null; seconds: number | null }> = origins.map(() => ({ meters: null, seconds: null }));
    for (const e of elements) {
      const i = Number(e.originIndex ?? 0);
      if (!(i >= 0 && i < items.length)) continue;
      if (e.condition !== 'ROUTE_EXISTS' || (e.status?.code ?? 0) !== 0) continue;
      const meters = Number(e.distanceMeters);
      items[i] = { meters: Number.isFinite(meters) ? Math.round(meters) : null, seconds: seconds(e.duration) };
    }
    return { kind: 'ok', items };
  } catch (err) {
    console.warn(`Caminos a pie: no se pudo consultar a Google (${err instanceof Error ? err.name : 'error'})`);
    return { kind: 'error', reason: 'other' };
  } finally {
    clearTimeout(timer);
  }
}
