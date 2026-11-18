import { describe, it, expect, vi } from 'vitest';
import { gunzipSync } from 'node:zlib';
import type { Request, Response } from 'express';
import {
  SHARED_CACHE_TTL_MS,
  SharedJsonCache,
  sendGzippedJson,
} from './shared-json-cache.js';

const unzip = (gz: Buffer) => JSON.parse(gunzipSync(gz).toString()) as unknown;

function clock() {
  let now = 1_000_000;
  return { now: () => now, pass: (ms: number) => (now += ms) };
}

describe('Listas grandes armadas una vez para todos', () => {
  it('varios a la vez: se arma una sola vez y todos reciben lo mismo', async () => {
    const cache = new SharedJsonCache();
    let release: () => void = () => undefined;
    const build = vi.fn(
      () =>
        new Promise<unknown>(
          (resolve) => (release = () => resolve({ rows: [[1, 'ANA']] })),
        ),
    );
    const waiting = Array.from({ length: 10 }, () => cache.get(1, '7', build));
    release();
    const results = await Promise.all(waiting);
    expect(build).toHaveBeenCalledTimes(1);
    for (const gz of results) expect(unzip(gz)).toEqual({ rows: [[1, 'ANA']] });
  });

  it('se guarda hasta 30 s mientras no cambie nada; después se arma de nuevo', async () => {
    const t = clock();
    const cache = new SharedJsonCache(t.now);
    const build = vi.fn().mockResolvedValue({ n: 1 });
    await cache.get(1, '7', build);
    t.pass(SHARED_CACHE_TTL_MS - 1);
    await cache.get(1, '7', build);
    expect(build).toHaveBeenCalledTimes(1);
    t.pass(1);
    await cache.get(1, '7', build);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('apenas cambia algo (otra versión), se arma de nuevo con lo nuevo', async () => {
    const cache = new SharedJsonCache();
    await cache.get(1, '7', () => Promise.resolve({ name: 'ANA' }));
    expect(
      unzip(
        await cache.get(1, '8', () => Promise.resolve({ name: 'ANA MARÍA' })),
      ),
    ).toEqual({ name: 'ANA MARÍA' });
  });

  it('cada campaña tiene lo suyo', async () => {
    const cache = new SharedJsonCache();
    await cache.get(1, '7', () => Promise.resolve({ campaign: 1 }));
    expect(
      unzip(await cache.get(2, '7', () => Promise.resolve({ campaign: 2 }))),
    ).toEqual({ campaign: 2 });
    expect(
      unzip(
        await cache.get(1, '7', () =>
          Promise.reject(new Error('no debería armar')),
        ),
      ),
    ).toEqual({ campaign: 1 });
  });

  it('si falla, todos los que esperaban reciben el error y la próxima vez se intenta de nuevo', async () => {
    const cache = new SharedJsonCache();
    const failing = vi.fn().mockRejectedValue(new Error('base caída'));
    const results = await Promise.allSettled([
      cache.get(1, '7', failing),
      cache.get(1, '7', failing),
    ]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(failing).toHaveBeenCalledTimes(1);
    expect(
      unzip(await cache.get(1, '7', () => Promise.resolve({ ok: true }))),
    ).toEqual({ ok: true });
  });
});

describe('Informes: lo armado hace un rato, aunque haya cambios', () => {
  const STALE = 120_000;

  it('con allowStale sirve lo guardado aunque cambie la versión, hasta maxStaleMs', async () => {
    const t = clock();
    const cache = new SharedJsonCache(t.now, STALE);
    const build = vi.fn().mockResolvedValue({ n: 1 });
    await cache.get(1, '7', build, true);
    t.pass(STALE - 1);
    await cache.get(1, '9', build, true);
    expect(build).toHaveBeenCalledTimes(1);
    t.pass(1);
    await cache.get(1, '10', build, true);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('sin allowStale (Exportar) se arma de nuevo apenas cambia la versión', async () => {
    const t = clock();
    const cache = new SharedJsonCache(t.now, STALE);
    await cache.get(1, '7', () => Promise.resolve({ name: 'ANA' }), true);
    t.pass(1_000);
    expect(
      unzip(
        await cache.get(1, '8', () => Promise.resolve({ name: 'ANA MARÍA' })),
      ),
    ).toEqual({ name: 'ANA MARÍA' });
    // Y lo nuevo es lo que reciben después los de Informes
    expect(
      unzip(
        await cache.get(
          1,
          '9',
          () => Promise.reject(new Error('no debería armar')),
          true,
        ),
      ),
    ).toEqual({ name: 'ANA MARÍA' });
  });

  it('mientras se arma, los que aceptan algo de hace un rato esperan ese mismo (aunque la versión ya sea otra)', async () => {
    const cache = new SharedJsonCache(Date.now, STALE);
    let release: () => void = () => undefined;
    const build = vi.fn(
      () => new Promise<unknown>((resolve) => (release = () => resolve({ n: 1 }))),
    );
    const first = cache.get(1, '7', build, true);
    const second = cache.get(1, '8', build, true);
    release();
    await Promise.all([first, second]);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('sin maxStaleMs, allowStale no cambia nada', async () => {
    const cache = new SharedJsonCache();
    const build = vi.fn().mockResolvedValue({ n: 1 });
    await cache.get(1, '7', build, true);
    await cache.get(1, '8', build, true);
    expect(build).toHaveBeenCalledTimes(2);
  });
});

describe('Informes: lo de hace unos minutos ya, lo nuevo por detrás', () => {
  const STALE = 120_000;
  const REFRESH = 15 * 60_000;

  it('entre maxStaleMs y refreshMs: responde lo guardado enseguida y arma lo nuevo para el siguiente', async () => {
    const t = clock();
    const cache = new SharedJsonCache(t.now, STALE, REFRESH);
    await cache.get(1, '7', () => Promise.resolve({ n: 'viejo' }), true);
    t.pass(5 * 60_000);
    let release: () => void = () => undefined;
    const build = vi.fn(() => new Promise<unknown>((resolve) => (release = () => resolve({ n: 'nuevo' }))));
    // No espera a que se arme: le llega lo de hace 5 minutos
    expect(unzip(await cache.get(1, '9', build, true))).toEqual({ n: 'viejo' });
    // Mientras se arma, otro tampoco espera ni lo arma otra vez
    expect(unzip(await cache.get(1, '9', build, true))).toEqual({ n: 'viejo' });
    expect(build).toHaveBeenCalledTimes(1);
    // Se espera a que termine de armarlo y guardarlo (con la máquina cargada, comprimir tarda más
    // de unos milisegundos: antes se esperaban 10 ms fijos y en la QA a veces no alcanzaba)
    const pending = (cache as unknown as { building: Map<string, Promise<unknown>> }).building.get('1:9');
    release();
    await pending;
    expect(unzip(await cache.get(1, '9', () => Promise.reject(new Error('no debería armar')), true))).toEqual({ n: 'nuevo' });
  });

  it('más viejo que refreshMs, o sin allowStale (Exportar): se espera a lo nuevo', async () => {
    const t = clock();
    const cache = new SharedJsonCache(t.now, STALE, REFRESH);
    await cache.get(1, '7', () => Promise.resolve({ n: 'viejo' }), true);
    t.pass(REFRESH);
    expect(unzip(await cache.get(1, '8', () => Promise.resolve({ n: 'nuevo' }), true))).toEqual({ n: 'nuevo' });
    t.pass(5 * 60_000);
    expect(unzip(await cache.get(1, '9', () => Promise.resolve({ n: 'al día' })))).toEqual({ n: 'al día' });
  });
});

describe('Responder el JSON ya comprimido', () => {
  function response() {
    const headers: Record<string, string> = {};
    let body: Buffer | null = null;
    const res = {
      setHeader: (k: string, v: string) => (headers[k.toLowerCase()] = v),
      end: (b: Buffer) => (body = b),
    } as unknown as Response;
    return { res, headers, body: () => body as Buffer | null };
  }
  const gz = (value: unknown) =>
    new SharedJsonCache().get(1, '1', () => Promise.resolve(value));

  it('al navegador (acepta gzip): comprimido, tal cual', async () => {
    const data = await gz({ a: 1 });
    const r = response();
    sendGzippedJson(
      { headers: { 'accept-encoding': 'gzip, deflate, br' } } as Request,
      r.res,
      data,
    );
    expect(r.headers['content-encoding']).toBe('gzip');
    expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(r.body()).toBe(data);
  });

  it('a quien no acepta gzip: el JSON descomprimido', async () => {
    const r = response();
    sendGzippedJson({ headers: {} } as Request, r.res, await gz({ a: 1 }));
    expect(r.headers['content-encoding']).toBeUndefined();
    expect(JSON.parse(String(r.body()))).toEqual({ a: 1 });
  });
});
