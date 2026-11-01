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
// - con maxStaleMs (Informes y Gráficas), quien pide con allowStale recibe lo
//   armado aunque los datos hayan cambiado, mientras tenga menos de
//   maxStaleMs. En plena jornada (digitadores y coordinadores guardando cada
//   segundo) la versión cambia todo el tiempo y, sin esto, cada admin que
//   abre Informes lo arma de nuevo (con 250 mil afiliados: 4–9 s y ~60 MB
//   cada vez). Lo que no puede salir viejo (Exportar) pide sin allowStale.
// - con refreshMs (más largo que maxStaleMs), lo que tiene entre maxStaleMs
//   y refreshMs se sirve enseguida y se arma lo nuevo por detrás, para el
//   siguiente: nadie se queda esperando los segundos que toma armarlo. Más
//   viejo que refreshMs (o si no hay nada), se espera a que se arme.
export class SharedJsonCache {
  private readonly entries = new Map<number, Entry>();
  private readonly building = new Map<string, Promise<Buffer>>();
  // Lo que se está armando ahora por campaña (cualquier versión), para los que aceptan algo de hace un rato
  private readonly buildingAny = new Map<number, Promise<Buffer>>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxStaleMs = 0,
    private readonly refreshMs = 0,
  ) {}

  get(
    campaignId: number,
    version: string,
    build: () => Promise<unknown>,
    allowStale = false,
  ): Promise<Buffer> {
    const hit = this.entries.get(campaignId);
    const age = hit ? this.now() - hit.at : Infinity;
    if (hit && hit.version === version && age < SHARED_CACHE_TTL_MS)
      return Promise.resolve(hit.gz);
    if (hit && allowStale && age < this.maxStaleMs)
      return Promise.resolve(hit.gz);
    if (hit && allowStale && age < this.refreshMs) {
      // Lo de hace un rato, ya; lo nuevo, por detrás (una sola vez a la vez)
      if (!this.buildingAny.has(campaignId))
        this.startBuild(campaignId, version, build).catch(() => undefined);
      return Promise.resolve(hit.gz);
    }
    if (allowStale && this.maxStaleMs > 0) {
      const any = this.buildingAny.get(campaignId);
      if (any) return any;
    }
    return this.building.get(`${campaignId}:${version}`) ?? this.startBuild(campaignId, version, build);
  }

  private startBuild(campaignId: number, version: string, build: () => Promise<unknown>): Promise<Buffer> {
    const key = `${campaignId}:${version}`;
    const at = this.now();
    const keep = Math.max(SHARED_CACHE_TTL_MS, this.maxStaleMs, this.refreshMs);
    const pending: Promise<Buffer> = (async () => {
      const gz = await gzipAsync(Buffer.from(JSON.stringify(await build())));
      const entry = { version, at, gz };
      // Si mientras tanto quedó guardado algo más nuevo, se deja ese
      const current = this.entries.get(campaignId);
      if (!current || current.at <= at) this.entries.set(campaignId, entry);
      // Que no quede ocupando memoria si nadie más la pide
      setTimeout(() => {
        if (this.entries.get(campaignId) === entry)
          this.entries.delete(campaignId);
      }, keep).unref();
      return gz;
    })().finally(() => {
      this.building.delete(key);
      if (this.buildingAny.get(campaignId) === pending)
        this.buildingAny.delete(campaignId);
    });
    this.building.set(key, pending);
    this.buildingAny.set(campaignId, pending);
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
// allowStale: sirve lo armado hace un rato aunque haya cambios (ver arriba).
export async function sendShared(
  req: Request,
  res: Response,
  cache: SharedJsonCache,
  versions: DataVersions | undefined,
  build: () => Promise<unknown>,
  allowStale = false,
): Promise<void> {
  const campaignId = tenantStorage.getStore()?.campaignId;
  if (campaignId === undefined || !versions) {
    res.json(await build());
    return;
  }
  const version = await versions.current(campaignId);
  sendGzippedJson(
    req,
    res,
    await cache.get(campaignId, version, build, allowStale),
  );
}
