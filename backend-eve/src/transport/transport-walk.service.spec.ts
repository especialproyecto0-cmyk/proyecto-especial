import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { GEOCODE_STOP } from '../shared/geocode-batch.js';

const geocodeAddress = vi.fn();
const walkMatrix = vi.fn();
vi.mock('../shared/google-geocoding.util.js', async (orig) => ({ ...(await orig<object>()), geocodeAddress: (q: string) => geocodeAddress(q) }));
vi.mock('../shared/google-routes.util.js', () => ({ walkMatrix: (o: unknown, d: unknown) => walkMatrix(o, d) }));

const { TransportWalkService, cleanScope, STOP_TEXT, PLACES_STOP_TEXT } = await import('./transport-walk.service.js');

// Lo apartado de Google: n disponibles en total
function fakeGoogle({ enabled = true, geocodes = 100, routes = 100 } = {}) {
  const left = { geocode: geocodes, route: routes };
  const used = { geocode: 0, route: 0 };
  const record = vi.fn(() => Promise.resolve());
  return {
    record,
    used,
    service: {
      campaign: vi.fn(() => Promise.resolve({ enabled, nightly: false, lastNightlyDay: null })),
      spentUsd: vi.fn(() => Promise.resolve(0)),
      record,
      outlook: vi.fn(() => Promise.resolve({})),
      pool: (kind: 'geocode' | 'route') => ({
        take: (n: number) => {
          const got = Math.min(n, left[kind]);
          left[kind] -= got;
          used[kind] += got;
          return Promise.resolve(got);
        },
        giveBack: (n: number) => {
          left[kind] += n;
          used[kind] -= n;
        },
        finish: () => Promise.resolve(),
        get used() {
          return used[kind];
        },
      }),
    },
  };
}

// La base de mentira: responde según lo que se pregunta
function fakeDb(answers: { geo?: unknown[]; walk?: unknown[]; affiliate?: boolean }) {
  const updates: Array<{ sql: string; params: unknown[] }> = [];
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    if (sql.includes('DISTINCT ON (p.cedula)')) return Promise.resolve(answers.geo ?? []);
    if (sql.includes('AS "walkKey"')) return Promise.resolve(answers.walk ?? []);
    if (sql.startsWith('SELECT p.address FROM affiliates')) return Promise.resolve(answers.affiliate ? [{ address: 'CALLE 1' }] : []);
    if (sql.startsWith('UPDATE')) updates.push({ sql, params });
    return Promise.resolve([]);
  });
  return { repo: { query }, updates };
}

async function settled(service: InstanceType<typeof TransportWalkService>) {
  for (let i = 0; i < 50 && (await service.status()).running; i++) await new Promise((r) => setTimeout(r, 5));
}

afterEach(() => {
  vi.restoreAllMocks();
  geocodeAddress.mockReset();
  walkMatrix.mockReset();
});

describe('de quién se calcula', () => {
  it('unos coordinadores o toda la campaña', () => {
    expect(cleanScope(['52123418', ' 80111222 ', 'x', '52123418'])).toEqual({ coordinators: ['52123418', '80111222'] });
    expect(cleanScope('52123418,80111222')).toEqual({ coordinators: ['52123418', '80111222'] });
    expect(cleanScope(undefined)).toEqual({ coordinators: null });
    expect(cleanScope([])).toEqual({ coordinators: null });
  });
});

describe('calcular la distancia a pie', () => {
  it('con Google apagado para la campaña no arranca', async () => {
    const g = fakeGoogle({ enabled: false });
    const db = fakeDb({});
    const service = new TransportWalkService(db.repo as never, g.service as never, { query: vi.fn() } as never);
    await expect(service.start(undefined, 'Ana (Admin)')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('se detiene al llegar a lo gratis: lo que falta queda pendiente, dice por qué y se anota lo usado', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log = vi.spyOn((await import('@nestjs/common')).Logger.prototype, 'log').mockImplementation(() => undefined);
    const g = fakeGoogle({ geocodes: 2 });
    const geo = ['111', '222', '333'].map((cedula, i) => ({ cedula, address: `CALLE ${i}`, neighborhood: null, municipality: 'BARRANQUILLA', geocodedAt: null, geocodedAddress: null, geoPrecision: null }));
    const db = fakeDb({ geo });
    geocodeAddress.mockResolvedValue({ kind: 'found', lat: 10.9, lng: -74.8, precision: 'exact' });
    const service = new TransportWalkService(db.repo as never, g.service as never, { query: vi.fn() } as never);
    expect(await service.start(['52123418'], 'Ana (Admin)')).toEqual({ started: true });
    await settled(service);
    expect(geocodeAddress).toHaveBeenCalledTimes(2);
    const status = await service.status();
    expect(status).toMatchObject({ running: false, stoppedBy: 'limit', problem: GEOCODE_STOP.limit, geoTotal: 3 });
    expect(g.record).toHaveBeenCalledWith(expect.objectContaining({ who: 'Ana (Admin)', kind: 'manual', geocodes: 2, routes: 0 }));
    // Los registros no llevan cédulas ni direcciones
    for (const call of log.mock.calls) expect(String(call[0])).not.toMatch(/111|222|CALLE/);
  });

  it('mide a pie de a varias casas por puesto, una sola vez por casa repetida, y guarda a todos', async () => {
    vi.spyOn((await import('@nestjs/common')).Logger.prototype, 'log').mockImplementation(() => undefined);
    const g = fakeGoogle();
    const walk = [
      { cedula: '111', lat: 10.9, lng: -74.8, placeKey: 'P1', placeLat: 10.95, placeLng: -74.79, walkKey: '10.90000,-74.80000|10.95000,-74.79000' },
      { cedula: '222', lat: 10.9, lng: -74.8, placeKey: 'P1', placeLat: 10.95, placeLng: -74.79, walkKey: '10.90000,-74.80000|10.95000,-74.79000' },
      { cedula: '333', lat: 10.91, lng: -74.81, placeKey: 'P1', placeLat: 10.95, placeLng: -74.79, walkKey: '10.91000,-74.81000|10.95000,-74.79000' },
    ];
    const db = fakeDb({ walk });
    walkMatrix.mockResolvedValue({ kind: 'ok', items: [{ meters: 800, seconds: 720 }, { meters: null, seconds: null }] });
    const service = new TransportWalkService(db.repo as never, g.service as never, { query: vi.fn() } as never);
    await service.start(undefined, 'Ana (Admin)');
    await settled(service);
    expect(walkMatrix).toHaveBeenCalledTimes(1);
    expect(walkMatrix.mock.calls[0][0]).toHaveLength(2);
    expect(g.used.route).toBe(2);
    const update = db.updates.find((u) => u.sql.includes('"walkMeters" = v.m'));
    expect(update?.params).toEqual([
      '111', 800, 720, '10.90000,-74.80000|10.95000,-74.79000',
      '222', 800, 720, '10.90000,-74.80000|10.95000,-74.79000',
      '333', null, null, '10.91000,-74.81000|10.95000,-74.79000',
    ]);
    expect(await service.status()).toMatchObject({ walkTotal: 3, walkDone: 3, stoppedBy: null });
  });

  it('si Google no deja medir el camino (la clave), se detiene, dice que es «Routes API» y lo apartado no se cuenta', async () => {
    vi.spyOn((await import('@nestjs/common')).Logger.prototype, 'log').mockImplementation(() => undefined);
    const g = fakeGoogle();
    const db = fakeDb({ walk: [{ cedula: '111', lat: 10.9, lng: -74.8, placeKey: 'P1', placeLat: 10.95, placeLng: -74.79, walkKey: 'k' }] });
    walkMatrix.mockResolvedValue({ kind: 'error', reason: 'key' });
    const service = new TransportWalkService(db.repo as never, g.service as never, { query: vi.fn() } as never);
    await service.start(undefined, 'Ana (Admin)');
    await settled(service);
    const status = await service.status();
    expect(status).toMatchObject({ stoppedBy: 'route_key', problem: STOP_TEXT.route_key });
    expect(status.problem).toContain('«Routes API»');
    expect(status.problem).toContain('Las casas ya ubicadas quedaron guardadas');
    expect(g.used.route).toBe(0);
  });

  it('cada paso de Google dice cuál falló: ubicar las casas, medir el camino, buscar los puestos', async () => {
    vi.spyOn((await import('@nestjs/common')).Logger.prototype, 'log').mockImplementation(() => undefined);
    expect(STOP_TEXT.key).toContain('ubicar las casas');
    expect(STOP_TEXT.key).toContain('«Geocoding API»');
    expect(STOP_TEXT.route_quota).toContain('midiendo caminos');
    expect(PLACES_STOP_TEXT.key).toContain('buscar los puestos');
    for (const text of [...Object.values(STOP_TEXT), ...Object.values(PLACES_STOP_TEXT)]) expect(text).not.toMatch(/AIza|GOOGLE_MAPS_API_KEY/);

    // Sin cupo al medir: route_quota
    const g = fakeGoogle();
    const db = fakeDb({ walk: [{ cedula: '111', lat: 10.9, lng: -74.8, placeKey: 'P1', placeLat: 10.95, placeLng: -74.79, walkKey: 'k' }] });
    walkMatrix.mockResolvedValue({ kind: 'error', reason: 'quota' });
    const service = new TransportWalkService(db.repo as never, g.service as never, { query: vi.fn() } as never);
    await service.start(undefined, 'Ana (Admin)');
    await settled(service);
    expect(await service.status()).toMatchObject({ stoppedBy: 'route_quota', problem: STOP_TEXT.route_quota });
  });

  it('no deja arrancar otra mientras una sigue', async () => {
    const g = fakeGoogle();
    const db = fakeDb({});
    let release: () => void = () => undefined;
    db.repo.query.mockImplementationOnce(() => new Promise((r) => (release = () => r([]))));
    const service = new TransportWalkService(db.repo as never, g.service as never, { query: vi.fn() } as never);
    expect(await service.start(undefined, 'Ana')).toEqual({ started: true });
    expect(await service.start(undefined, 'Ana')).toEqual({ started: false });
    release();
    await settled(service);
  });
});

describe('poner la casa en el mapa', () => {
  it('solo un punto de Colombia, y de un afiliado de la campaña', async () => {
    const g = fakeGoogle();
    const service = new TransportWalkService(fakeDb({}).repo as never, g.service as never, { query: vi.fn() } as never);
    await expect(service.setHome('111', { lat: 40.4, lng: -3.7 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setHome('111', { lat: 10.9, lng: -74.8 })).rejects.toBeInstanceOf(NotFoundException);
    const db = fakeDb({ affiliate: true });
    const ok = new TransportWalkService(db.repo as never, g.service as never, { query: vi.fn() } as never);
    expect(await ok.setHome('111', { lat: 10.9, lng: -74.8 })).toMatchObject({ ok: true, precision: 'manual' });
    expect(db.updates[0].sql).toContain(`"geoPrecision" = 'manual'`);
  });
});

// Buscar los puestos con Google (punto 80): primero la dirección, después el nombre; solo si queda en su municipio
describe('buscar los puestos con Google', () => {
  const COLEGIO = { key: 'P1', name: 'COL. MIGUEL ANGEL BUILES', address: 'KR 2F #50D-27 CARRIZAL', municipality: 'BARRANQUILLA' };
  function placesDb(places: unknown[]) {
    const repo = {
      query: vi.fn((sql: string) => {
        if (sql.includes('SELECT DISTINCT vp.key') || sql.includes('WHERE vp.key = $1')) return Promise.resolve(places);
        return Promise.resolve([]);
      }),
    };
    const main = { query: vi.fn(() => Promise.resolve([])) };
    return { repo, main };
  }
  const found = (lat: number, precision: string, towns?: string[]) => ({ kind: 'found', lat, lng: -74.8, precision, ...(towns ? { towns } : {}) });

  it('pregunta primero por la dirección con el municipio y, si no sale exacta, por el nombre', async () => {
    const g = fakeGoogle();
    const db = placesDb([COLEGIO]);
    geocodeAddress.mockResolvedValueOnce(found(10.9, 'street', ['Barranquilla'])).mockResolvedValueOnce(found(10.95, 'exact', ['Barranquilla']));
    const service = new TransportWalkService(db.repo as never, g.service as never, db.main as never);
    expect(await service.locatePlaces('admin')).toEqual({ tried: 1, located: 1, problem: null });
    expect(geocodeAddress.mock.calls.map((c) => c[0])).toEqual([
      'KR 2F #50D-27 CARRIZAL, BARRANQUILLA, Colombia',
      'COL. MIGUEL ANGEL BUILES, BARRANQUILLA, Colombia',
    ]);
    expect(g.used.geocode).toBe(2);
    const saved = db.main.query.mock.calls.find((c) => String(c[0]).includes("precision = 'exacto'")) as unknown as [string, unknown[]];
    expect(saved[1]).toEqual(['P1', 10.95, -74.8]);
  });

  it('con la dirección exacta no gasta la segunda búsqueda', async () => {
    const g = fakeGoogle();
    const db = placesDb([COLEGIO]);
    geocodeAddress.mockResolvedValueOnce(found(10.95, 'exact', ['Barranquilla']));
    const service = new TransportWalkService(db.repo as never, g.service as never, db.main as never);
    expect(await service.locatePlaces('admin')).toMatchObject({ located: 1 });
    expect(geocodeAddress).toHaveBeenCalledTimes(1);
    expect(g.used.geocode).toBe(1);
  });

  it('exacto pero en otro municipio no se guarda: queda como intentado', async () => {
    const g = fakeGoogle();
    const db = placesDb([COLEGIO]);
    geocodeAddress.mockResolvedValue(found(10.92, 'exact', ['Soledad']));
    const service = new TransportWalkService(db.repo as never, g.service as never, db.main as never);
    expect(await service.locatePlaces('admin')).toEqual({ tried: 1, located: 0, problem: null });
    const sqls = db.main.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((q) => q.includes("precision = 'exacto'"))).toBe(false);
    expect(sqls.some((q) => q.includes('"googleTriedAt" = now() WHERE key'))).toBe(true);
  });

  it('se detiene en el tope del mes, sin marcar el puesto como intentado', async () => {
    const g = fakeGoogle({ geocodes: 1 });
    const db = placesDb([COLEGIO]);
    geocodeAddress.mockResolvedValue(found(10.9, 'street', ['Barranquilla']));
    const service = new TransportWalkService(db.repo as never, g.service as never, db.main as never);
    expect(await service.locatePlaces('admin')).toMatchObject({ located: 0, problem: GEOCODE_STOP.limit });
    expect(db.main.query.mock.calls.some((c) => String(c[0]).includes('googleTriedAt'))).toBe(false);
  });
});

describe('preguntarle a Google por un puesto', () => {
  const COLEGIO = { key: 'P1', name: 'IE SAN JOSE', address: null, municipality: 'SOLEDAD' };
  function oneDb(place: unknown) {
    const repo = { query: vi.fn(() => Promise.resolve(place ? [place] : [])) };
    const main = { query: vi.fn(() => Promise.resolve([])) };
    return { repo, main };
  }

  it('devuelve dónde lo encontró, sin guardar nada (lo guarda el admin después de revisarlo)', async () => {
    const g = fakeGoogle();
    const db = oneDb(COLEGIO);
    geocodeAddress.mockResolvedValue({ kind: 'found', lat: 10.91, lng: -74.77, precision: 'exact', towns: ['Soledad'] });
    const service = new TransportWalkService(db.repo as never, g.service as never, db.main as never);
    expect(await service.askPlace('P1', 'admin')).toEqual({ point: { lat: 10.91, lng: -74.77 }, problem: null });
    expect(geocodeAddress).toHaveBeenCalledWith('IE SAN JOSE, SOLEDAD, Colombia');
    expect(db.main.query).not.toHaveBeenCalled();
    expect(g.record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'places', geocodes: 1 }));
  });

  it('sin resultado exacto en su municipio, sin punto', async () => {
    const g = fakeGoogle();
    const db = oneDb(COLEGIO);
    geocodeAddress.mockResolvedValue({ kind: 'found', lat: 10.97, lng: -74.8, precision: 'exact', towns: ['Barranquilla'] });
    const service = new TransportWalkService(db.repo as never, g.service as never, db.main as never);
    expect(await service.askPlace('P1', 'admin')).toEqual({ point: null, problem: null });
  });

  it('solo puestos de la campaña, y no con Google apagado', async () => {
    const g = fakeGoogle();
    const service = new TransportWalkService(oneDb(null).repo as never, g.service as never, { query: vi.fn() } as never);
    await expect(service.askPlace('OTRO', 'admin')).rejects.toBeInstanceOf(NotFoundException);
    const off = fakeGoogle({ enabled: false });
    const closed = new TransportWalkService(oneDb(COLEGIO).repo as never, off.service as never, { query: vi.fn() } as never);
    await expect(closed.askPlace('P1', 'admin')).rejects.toBeInstanceOf(ForbiddenException);
    expect(geocodeAddress).not.toHaveBeenCalled();
  });
});

// Hallazgos n.º 154 y 181: la «Distancia a pie» de cada noche corría también para campañas suspendidas (gastando el
// cupo de Google de todas y mandándole sus direcciones), y si la de una fallaba, las siguientes se quedaban sin correr
describe('la distancia a pie de cada noche', () => {
  it('salta las campañas suspendidas y, si una falla, sigue con las demás', async () => {
    const at2am = new Date('2026-10-20T07:10:00Z'); // 2:10 a. m. en Colombia
    const campaigns = [
      { id: 1, active: true },
      { id: 2, active: false },
      { id: 3, active: true },
    ];
    const ran: number[] = [];
    const tenancy = {
      listCampaigns: () => campaigns,
      findCampaign: (id: number) => campaigns.find((c) => c.id === id),
      run: async (id: number, fn: () => Promise<void>) => {
        ran.push(id);
        if (id === 1) throw new Error('falla la campaña 1');
        return fn();
      },
    };
    const qr = { connect: vi.fn(), release: vi.fn(async () => undefined), query: vi.fn(async (sql: string) => (sql.includes('try_advisory') ? [{ ok: true }] : [])) };
    const google = {
      campaign: vi.fn(async () => ({ enabled: true, nightly: true, lastNightlyDay: null })),
      saveCampaign: vi.fn(async () => undefined),
    };
    const service = new TransportWalkService({ query: vi.fn() } as never, google as never, { createQueryRunner: () => qr } as never, tenancy as never);
    (service as unknown as { run: unknown }).run = vi.fn(async () => undefined);
    await service.tick(at2am);
    expect(ran).toEqual([1, 3]);
    expect(google.campaign).not.toHaveBeenCalledWith(2);
  });

  it('una corrida empezada se detiene si suspenden la campaña', async () => {
    const google = { campaign: vi.fn(async () => ({ enabled: true })) };
    const tenancy = { findCampaign: () => ({ id: 4, active: false }) };
    const service = new TransportWalkService({ query: vi.fn() } as never, google as never, {} as never, tenancy as never);
    const paused = (service as unknown as { paused: (k: string, id: number) => Promise<string | null> }).paused.bind(service);
    expect(await paused('k', 4)).toBe('suspended');
    expect(STOP_TEXT.suspended).toContain('suspendida');
  });
});
