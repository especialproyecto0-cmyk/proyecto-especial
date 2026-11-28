// Geocoding API de Google Maps — a diferencia de Nominatim no hace falta ir
// despacio (su límite por defecto es 50 solicitudes por segundo), y ubica
// mejor las direcciones colombianas. Lo usan tanto Pedagogía (geocodificar
// Líderes) como Transporte (geocodificar Afiliados) — misma llamada, mismo
// manejo de errores, así que vive en un solo lugar.
//
// Los registros del servidor nunca llevan la dirección (es un dato personal):
// solo el estado que respondió Google o el tipo de error.

import { googleReason } from './google-reason.js';
import { cleanAddress } from './address-format.js';
import { precisionOf, type HousePrecision } from '../google-maps/google-maps.rules.js';

const GOOGLE_GEOCODING_URL = 'https://maps.googleapis.com/maps/api/geocode/json';
const GOOGLE_GEOCODING_TIMEOUT_MS = 8000;

// Lo que respondió Google, sin mezclar "esa dirección no existe" con "Google
// falló": antes las dos daban null y una clave mala a mitad de una corrida
// marcaba como "no encontradas" todas las que faltaban.
// - not_found: Google contestó y no la encontró (queda como intentada);
// - error: no se sabe; la dirección queda pendiente para la próxima vez.
//   reason: 'key' (clave o permiso) y 'quota' (cupo o facturación) son de
//   todas, no de esta dirección: no tiene sentido seguir. 'rate' (muchas por
//   segundo) se reintenta tras una pausa. 'other' (red, Google caído…).
// 'limit': se llegó a lo que deja usar el Super Admin este mes (lo gratis o el tope; ver google-maps.rules.ts)
export type GeocodeStop = 'key' | 'quota' | 'limit';
export type GeocodeResult =
  // precision: qué tan exacta quedó (la casa, solo la calle, el barrio o la ciudad)
  // towns: la ciudad y el municipio que dice Google, para revisar que quedó en el municipio que era (los puestos,
  // ver transport/place-search.ts)
  | { kind: 'found'; lat: number; lng: number; precision: Exclude<HousePrecision, 'manual'>; towns?: string[] }
  | { kind: 'not_found' }
  | { kind: 'error'; reason: GeocodeStop | 'rate' | 'other' };

// La ciudad y el municipio en la respuesta de Google (el departamento no: hay municipios que se llaman como
// un departamento, como Bolívar en el Cauca)
const TOWN_TYPES = ['locality', 'administrative_area_level_2'];

const STATUS_REASON: Record<string, GeocodeStop | 'rate'> = {
  REQUEST_DENIED: 'key',
  OVER_DAILY_LIMIT: 'quota',
  OVER_QUERY_LIMIT: 'rate',
};

export async function geocodeAddress(query: string): Promise<GeocodeResult> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) return { kind: 'error', reason: 'key' };

  // GOOGLE_GEOCODING_URL: solo para probar con un Google de mentira
  const base = process.env.GOOGLE_GEOCODING_URL || GOOGLE_GEOCODING_URL;
  const url = `${base}?address=${encodeURIComponent(query)}&components=country:CO&key=${apiKey}`;

  // Sin esto, si Google no responde, el fetch se queda esperando para
  // siempre y congela la corrida — con esto, a lo sumo se pierde este
  // intento (queda pendiente) y sigue con lo demás.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GOOGLE_GEOCODING_TIMEOUT_MS);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      console.warn(`Geocoding: Google respondió HTTP ${res.status}${await googleReason(res, apiKey)}`);
      return { kind: 'error', reason: res.status === 403 ? 'key' : res.status === 429 ? 'rate' : 'other' };
    }
    const data: {
      status: string;
      error_message?: string;
      results?: Array<{
        types?: string[];
        geometry: { location: { lat: number; lng: number }; location_type?: string };
        address_components?: Array<{ long_name?: string; types?: string[] }>;
      }>;
    } = await res.json();
    if (data.status === 'OK' && data.results?.length) {
      const first = data.results[0];
      const { lat, lng } = first.geometry.location;
      const towns = (first.address_components ?? [])
        .filter((c) => c.long_name && c.types?.some((t) => TOWN_TYPES.includes(t)))
        .map((c) => c.long_name as string);
      return { kind: 'found', lat, lng, precision: precisionOf(first), ...(towns.length ? { towns } : {}) };
    }
    // ZERO_RESULTS es lo normal cuando no existe; INVALID_REQUEST, una
    // dirección que no sirve para buscar
    if (data.status === 'OK' || data.status === 'ZERO_RESULTS' || data.status === 'INVALID_REQUEST') return { kind: 'not_found' };
    // Lo demás sí es un problema (configuración, cupo…): queda en los registros
    console.warn(`Geocoding: Google respondió "${data.status}"${data.error_message ? `: ${data.error_message.split(apiKey).join('***').slice(0, 300)}` : ''}`);
    return { kind: 'error', reason: STATUS_REASON[data.status] ?? 'other' };
  } catch (err) {
    console.warn(`Geocoding: no se pudo consultar a Google (${err instanceof Error ? err.name : 'error'})`);
    return { kind: 'error', reason: 'other' };
  } finally {
    clearTimeout(timeoutId);
  }
}

// Distancia en línea recta entre dos coordenadas (fórmula de Haversine) — de
// sobra para decidir "necesita transporte sí/no", no hace falta la distancia
// real en carro/a pie.
const EARTH_RADIUS_METERS = 6_371_000;

// Fragmento SQL (alias de Person siempre "p") para detectar si a una Persona
// le falta geocodificar su dirección, o si la dirección cambió DESPUÉS del
// último intento — en ambos casos hay que (re)geocodificarla. Lo usan igual
// Pedagogía (Líderes) y Transporte (Afiliados), por eso vive acá.
export const NEEDS_GEOCODING_SQL = '(p."geocodedAt" IS NULL OR p."geocodedAddress" IS DISTINCT FROM p.address)';

// La dirección "cambió" solo de forma (ej. se volvió a subir "CL 45 # 23-10"
// y ahora se guarda "CALLE 45 #23-10", ver shared/address-format.ts): es la
// misma casa, no se le vuelve a pagar a Google — se reusan las coordenadas
// que ya tenía (o el "no se encontró" que ya dio).
export function onlyFormatChanged(person: { geocodedAt: Date | null; geocodedAddress: string | null; address: string | null }): boolean {
  if (!person.geocodedAt || !person.geocodedAddress || !person.address) return false;
  return cleanAddress(person.geocodedAddress) === cleanAddress(person.address);
}

export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}
