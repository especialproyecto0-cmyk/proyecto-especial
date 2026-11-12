import {
  geocodeAddress,
  type GeocodeResult,
  type GeocodeStop,
} from './google-geocoding.util.js';
import type { HousePrecision } from '../google-maps/google-maps.rules.js';

// Ubicar un lote de direcciones (Transporte: afiliados; Pedagogía: líderes).
//
// - Varias a la vez (GEOCODE_CONCURRENCY): Google aguanta hasta 50 por
//   segundo, y de a una, 100 mil direcciones tomaban horas.
// - Una sola consulta por dirección repetida (ej. una familia en la misma
//   casa): cada consulta a Google se paga.
// - "No existe" queda intentada; si Google falla, la dirección queda
//   pendiente para la próxima vez; y si el problema es la clave o el cupo,
//   se detiene (no tiene sentido seguir) y dice por qué (ver GEOCODE_STOP).

export const GEOCODE_CONCURRENCY = 10;
const RATE_PAUSE_MS = 2_000;

export interface GeocodeTarget {
  cedula: string;
  // La dirección guardada (queda como "la que se ubicó")
  address: string;
  // Lo que se le pregunta a Google
  query: string;
  // Solo cambió la forma de escribirla (ver onlyFormatChanged): se reusa
  formatOnly: boolean;
}

export interface GeocodeSave {
  // coords null: Google no la encontró. precision: qué tan exacta quedó
  coords(
    target: GeocodeTarget,
    coords: { lat: number; lng: number } | null,
    precision?: Exclude<HousePrecision, 'manual'> | null,
  ): Promise<void>;
  formatOnly(target: GeocodeTarget): Promise<void>;
}

export interface GeocodeTally {
  located: number;
  notFound: number;
  // Quedaron pendientes (Google o la base fallaron): se intentan la próxima vez
  pending: number;
  // Consultas a Google que no se hicieron por ser la misma dirección
  saved: number;
  stoppedBy: GeocodeStop | null;
}

// Por qué se detuvo, para la pantalla (lo guarda la corrida como número: ver
// stopCode / stopFromProgress)
export const GEOCODE_STOP: Record<GeocodeStop, string> = {
  key: 'Google rechazó la consulta: revisa la clave de Google Maps (GOOGLE_MAPS_API_KEY) en Railway. Las direcciones que faltaban quedaron pendientes.',
  quota:
    'Google no dejó seguir: se acabó el cupo o falta activar la facturación de Google Maps. Las direcciones que faltaban quedaron pendientes.',
  limit:
    'Se llegó a lo que se puede usar de Google Maps este mes (lo gratis o el tope del Super Admin). Lo que faltaba quedó pendiente: sigue el 1.º del mes siguiente, o cuando el Super Admin suba el tope.',
};
const STOP_CODES: GeocodeStop[] = ['key', 'quota', 'limit'];
export const stopCode = (stop: GeocodeStop) => STOP_CODES.indexOf(stop) + 1;
export function stopFromProgress(
  progress: Record<string, number> | null | undefined,
): string | null {
  const stop = STOP_CODES[(progress?.stoppedBy ?? 0) - 1];
  return stop ? GEOCODE_STOP[stop] : null;
}

// La misma dirección escrita igual (sin importar mayúsculas ni espacios)
const sameQuery = (query: string) =>
  query.trim().replace(/\s+/g, ' ').toLowerCase();

export async function geocodeBatch(
  targets: GeocodeTarget[],
  save: GeocodeSave,
  options: {
    concurrency?: number;
    geocode?: (query: string) => Promise<GeocodeResult>;
    pause?: (ms: number) => Promise<void>;
    // Antes de cada consulta a Google: cuántas se pueden hacer todavía este mes (ver GoogleUsageService.pool)
    take?: (n: number) => Promise<number>;
    // Las que se apartaron y Google no alcanzó a contestar (falló): vuelven a quedar libres
    giveBack?: (n: number) => void;
  } = {},
): Promise<GeocodeTally> {
  const geocode = options.geocode ?? geocodeAddress;
  const pause =
    options.pause ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const tally: GeocodeTally = {
    located: 0,
    notFound: 0,
    pending: 0,
    saved: 0,
    stoppedBy: null,
  };

  for (const target of targets.filter((t) => t.formatOnly)) {
    try {
      await save.formatOnly(target);
    } catch {
      tally.pending++;
    }
  }

  const groups = new Map<string, GeocodeTarget[]>();
  for (const target of targets.filter((t) => !t.formatOnly)) {
    const key = sameQuery(target.query);
    const group = groups.get(key);
    if (group) group.push(target);
    else groups.set(key, [target]);
  }
  const queue = [...groups.values()];
  tally.saved = targets.filter((t) => !t.formatOnly).length - queue.length;

  // Muchas por segundo: una pausa y otra vez; si sigue igual, es el cupo
  const ask = async (query: string): Promise<GeocodeResult> => {
    const first = await geocode(query);
    if (first.kind !== 'error' || first.reason !== 'rate') return first;
    await pause(RATE_PAUSE_MS);
    const again = await geocode(query);
    return again.kind === 'error' && again.reason === 'rate'
      ? { kind: 'error', reason: 'quota' }
      : again;
  };

  let next = 0;
  const worker = async () => {
    while (next < queue.length && !tally.stoppedBy) {
      const group = queue[next++];
      if (options.take && (await options.take(1)) < 1) {
        tally.pending += group.length;
        tally.stoppedBy ??= 'limit';
        break;
      }
      const result = await ask(group[0].query);
      if (result.kind === 'error') {
        // Google no contestó: esa no se cobra
        if (result.reason === 'other' || result.reason === 'key') options.giveBack?.(1);
        tally.pending += group.length;
        if (result.reason === 'key' || result.reason === 'quota')
          tally.stoppedBy ??= result.reason;
        continue;
      }
      const coords =
        result.kind === 'found' ? { lat: result.lat, lng: result.lng } : null;
      const precision = result.kind === 'found' ? result.precision : null;
      for (const target of group) {
        try {
          await save.coords(target, coords, precision);
          if (coords) tally.located++;
          else tally.notFound++;
        } catch {
          tally.pending++;
        }
      }
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.max(1, options.concurrency ?? GEOCODE_CONCURRENCY) },
      worker,
    ),
  );
  // Lo que no alcanzó a preguntarse porque se detuvo
  if (tally.stoppedBy)
    for (const group of queue.slice(next)) tally.pending += group.length;
  return tally;
}

// Para los registros: solo cuántos, nunca a quién ni dónde
export function tallyText(tally: GeocodeTally): string {
  const parts = [
    `${tally.located} ubicado(s)`,
    `${tally.notFound} no encontrado(s)`,
    `${tally.pending} pendiente(s)`,
  ];
  if (tally.saved)
    parts.push(`${tally.saved} consulta(s) ahorrada(s) por dirección repetida`);
  const stop = { key: 'la clave de Google', quota: 'el cupo de Google', limit: 'lo que se puede usar este mes' };
  return `${parts.join(', ')}${tally.stoppedBy ? ` — se detuvo: ${stop[tally.stoppedBy]}` : ''}.`;
}
