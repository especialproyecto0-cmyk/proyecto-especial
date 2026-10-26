import { promisify } from 'node:util';
import { gzip, gunzipSync } from 'node:zlib';
import type { Request, Response } from 'express';
import { tenantStorage } from '../tenancy/tenant-context.js';
import type { DataVersions } from '../tenancy/data-versions.js';

const gzipAsync = promisify(gzip);

// Lo armado se guarda hasta 30 s (lo que cambie en segundo plano, ej. un
// cruce con el censo, tarda a lo sumo eso en verse)
export const SHARED_CACHE_TTL_MS = 30_000;

interface Entry {
  version: string;
  at: number;
  gz: Buffer;
}

// Listas grandes que varios piden a la vez y que son iguales para todos los
// de una campaña (los datos de Informes y Gráficas, la lista de líderes),
// armadas una sola vez. Con 100 mil afiliados, armar y comprimir los datos de
// Informes toma ~1–2 s y mucha memoria; antes, 10 abriendo Informes a la vez
// los armaban 10 veces (10 s cada uno, el servidor a más de 1 GB). Ahora:
// - si varios piden a la vez, se arma una vez y todos reciben lo mismo;
// - lo armado se guarda comprimido hasta 30 s, mientras la versión de los
//   datos de la campaña no cambie (ver DataVersions): apenas alguien cambia
//   algo, lo siguiente que se pida se arma de nuevo.
export class SharedJsonCache {
  private readonly entries = new Map<number, Entry>();
  private readonly building = new Map<string, Promise<Buffer>>();

  constructor(private readonly now: () => number = Date.now) {}

  get(
    campaignId: number,
    version: string,
    build: () => Promise<unknown>,
  ): Promise<Buffer> {
    const hit = this.entries.get(campaignId);
    if (
      hit &&
      hit.version === version &&
      this.now() - hit.at < SHARED_CACHE_TTL_MS
    )
      return Promise.resolve(hit.gz);

    const key = `${campaignId}:${version}`;
    let pending = this.building.get(key);
    if (!pending) {
      const at = this.now();
      pending = (async () => {
        const gz = await gzipAsync(Buffer.from(JSON.stringify(await build())));
        const entry = { version, at, gz };
        this.entries.set(campaignId, entry);
        // Que no quede ocupando memoria si nadie más la pide
        setTimeout(() => {
          if (this.entries.get(campaignId) === entry)
            this.entries.delete(campaignId);
        }, SHARED_CACHE_TTL_MS).unref();
        return gz;
      })().finally(() => this.building.delete(key));
      this.building.set(key, pending);
    }
    return pending;
  }
}

// Responde el JSON ya comprimido (el navegador lo descomprime solo); a quien
// no acepte gzip, descomprimido.
export function sendGzippedJson(req: Request, res: Response, gz: Buffer): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding');
  if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    res.setHeader('Content-Encoding', 'gzip');
    res.end(gz);
  } else {
    res.end(gunzipSync(gz));
  }
}

// Responde lo armado para la campaña de la petición (o lo arma). Sin campaña
// o sin DataVersions (ej. en las pruebas), lo arma y lo responde como siempre.
export async function sendShared(
  req: Request,
  res: Response,
  cache: SharedJsonCache,
  versions: DataVersions | undefined,
  build: () => Promise<unknown>,
): Promise<void> {
  const campaignId = tenantStorage.getStore()?.campaignId;
  if (campaignId === undefined || !versions) {
    res.json(await build());
    return;
  }
  const version = await versions.current(campaignId);
  sendGzippedJson(req, res, await cache.get(campaignId, version, build));
}
