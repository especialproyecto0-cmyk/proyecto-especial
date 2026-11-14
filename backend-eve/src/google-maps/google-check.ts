import {
  geocodeAddress,
  type GeocodeResult,
} from '../shared/google-geocoding.util.js';
import {
  walkMatrix,
  type LatLng,
  type WalkResult,
} from '../shared/google-routes.util.js';
import type { GoogleKind } from './google-maps.rules.js';

// «Probar Google» del Super Admin (docs/contexto.md, punto 44): una consulta de
// cada servicio que usa EVE, para saber cuál funciona y cuál no antes de calcular.
// Gasta 2 de lo gratis del mes (1 casa y 1 camino) y cuenta en lo usado como
// cualquier otra; si ya no queda, no la hace. Ninguna lleva datos de personas:
// una dirección pública y un camino corto en Bogotá.

export const PROBE_ADDRESS = 'Plaza de Bolívar, Bogotá, Colombia';
// De la Plaza de Bolívar al Museo del Oro (unos 600 m a pie)
export const PROBE_FROM: LatLng = { lat: 4.598, lng: -74.0761 };
export const PROBE_TO: LatLng = { lat: 4.6019, lng: -74.0721 };

export type CheckOutcome =
  'ok' | 'key' | 'quota' | 'rate' | 'other' | 'limit' | 'nokey';
export interface CheckLine {
  service: GoogleKind;
  name: string;
  ok: boolean;
  outcome: CheckOutcome;
  text: string;
}

const NAME: Record<GoogleKind, string> = {
  geocode: 'Ubicar las casas y los puestos («Geocoding API»)',
  route: 'Medir el camino a pie («Routes API»)',
};
const API: Record<GoogleKind, string> = {
  geocode: '«Geocoding API»',
  route: '«Routes API»',
};

export function checkText(service: GoogleKind, outcome: CheckOutcome): string {
  switch (outcome) {
    case 'ok':
      return service === 'geocode'
        ? 'Funciona: Google ubicó una dirección de prueba.'
        : 'Funciona: Google midió un camino a pie de prueba.';
    case 'nokey':
      return 'No hay clave de Google Maps en Railway (la variable GOOGLE_MAPS_API_KEY).';
    case 'key':
      return `Google rechazó la consulta: en Google Cloud, prende ${API[service]} (Biblioteca) y márcala en «Restricciones de API» de la clave. Después espera 5 a 10 minutos y vuelve a probar.`;
    case 'quota':
      return 'Google no dejó: se acabó el cupo o falta activar la facturación de Google Maps en Google Cloud.';
    case 'rate':
      return 'Google pidió esperar (muchas consultas seguidas). Vuelve a probar en un minuto.';
    case 'limit':
      return 'No se probó: este mes ya se usó todo lo que se puede (lo gratis o el tope). Sube el tope o espera al 1.º del mes.';
    default:
      return 'Google no respondió. Vuelve a probar en un rato; el motivo queda en el registro de Railway.';
  }
}

const line = (service: GoogleKind, outcome: CheckOutcome): CheckLine => ({
  service,
  name: NAME[service],
  ok: outcome === 'ok',
  outcome,
  text: checkText(service, outcome),
});

export interface CheckDeps {
  hasKey: boolean;
  // Aparta n de este mes (lo gratis o el tope): cuántas se pueden hacer
  take: (kind: GoogleKind, n: number) => Promise<number>;
  // Las que no llegó a contestar Google vuelven a quedar libres
  giveBack: (kind: GoogleKind, n: number) => Promise<void>;
  geocode?: (query: string) => Promise<GeocodeResult>;
  walk?: (origins: LatLng[], destination: LatLng) => Promise<WalkResult>;
}

export async function runGoogleCheck(
  deps: CheckDeps,
): Promise<{ lines: CheckLine[]; geocodes: number; routes: number }> {
  if (!deps.hasKey)
    return {
      lines: [line('geocode', 'nokey'), line('route', 'nokey')],
      geocodes: 0,
      routes: 0,
    };
  const geocode = deps.geocode ?? geocodeAddress;
  const walk = deps.walk ?? walkMatrix;
  let geocodes = 0;
  let routes = 0;

  let geo: CheckOutcome = 'limit';
  if ((await deps.take('geocode', 1)) > 0) {
    const r = await geocode(PROBE_ADDRESS);
    // «No existe» también es una respuesta: el servicio funciona
    geo = r.kind === 'error' ? r.reason : 'ok';
    if (r.kind === 'error') await deps.giveBack('geocode', 1);
    else geocodes = 1;
  }

  let route: CheckOutcome = 'limit';
  if ((await deps.take('route', 1)) > 0) {
    const r = await walk([PROBE_FROM], PROBE_TO);
    route = r.kind === 'error' ? r.reason : 'ok';
    if (r.kind === 'error') await deps.giveBack('route', 1);
    else routes = 1;
  }

  return {
    lines: [line('geocode', geo), line('route', route)],
    geocodes,
    routes,
  };
}
