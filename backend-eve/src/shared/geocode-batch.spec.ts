import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  geocodeBatch,
  GEOCODE_STOP,
  stopCode,
  stopFromProgress,
  tallyText,
  type GeocodeTarget,
} from './geocode-batch.js';
import { geocodeAddress, type GeocodeResult } from './google-geocoding.util.js';

const target = (
  cedula: string,
  query: string,
  formatOnly = false,
): GeocodeTarget => ({ cedula, address: `dir ${cedula}`, query, formatOnly });

function saver() {
  const saved = new Map<string, { lat: number; lng: number } | null>();
  const formatOnly: string[] = [];
  return {
    saved,
    formatOnly,
    save: {
      coords: vi.fn(
        (t: GeocodeTarget, coords: { lat: number; lng: number } | null) => {
          saved.set(t.cedula, coords);
          return Promise.resolve();
        },
      ),
      formatOnly: vi.fn((t: GeocodeTarget) => {
        formatOnly.push(t.cedula);
        return Promise.resolve();
      }),
    },
  };
}
const noPause = () => Promise.resolve();

describe('Ubicar un lote de direcciones', () => {
  it('varias a la vez (hasta 10), no de a una', async () => {
    let inFlight = 0;
    let most = 0;
    const geocode = async (): Promise<GeocodeResult> => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return { kind: 'found', lat: 1, lng: 2 };
    };
    const s = saver();
    const tally = await geocodeBatch(
      Array.from({ length: 40 }, (_, i) => target(`c${i}`, `calle ${i}`)),
      s.save,
      { geocode },
    );
    expect(most).toBe(10);
    expect(tally).toMatchObject({ located: 40, notFound: 0, pending: 0 });
  });

  it('la misma dirección se le pregunta a Google una sola vez y sirve para todos', async () => {
    const geocode = vi
      .fn()
      .mockResolvedValue({ kind: 'found', lat: 10.9, lng: -74.8 });
    const s = saver();
    const tally = await geocodeBatch(
      [
        target('a', 'Calle 45 # 23-10, Barranquilla'),
        target('b', '  calle 45 #  23-10,  BARRANQUILLA '),
        target('c', 'Carrera 8'),
      ],
      s.save,
      { geocode },
    );
    expect(geocode).toHaveBeenCalledTimes(2);
    expect(tally.saved).toBe(1);
    expect(s.saved.get('a')).toEqual({ lat: 10.9, lng: -74.8 });
    expect(s.saved.get('b')).toEqual({ lat: 10.9, lng: -74.8 });
  });

  it('"no existe" queda intentada (sin coordenadas); si Google falla, queda pendiente', async () => {
    const answers: Record<string, GeocodeResult> = {
      existe: { kind: 'found', lat: 1, lng: 1 },
      'no existe': { kind: 'not_found' },
      'google caido': { kind: 'error', reason: 'other' },
    };
    const s = saver();
    const tally = await geocodeBatch(
      [
        target('a', 'existe'),
        target('b', 'no existe'),
        target('c', 'google caido'),
      ],
      s.save,
      {
        geocode: (q) => Promise.resolve(answers[q]),
      },
    );
    expect(tally).toMatchObject({
      located: 1,
      notFound: 1,
      pending: 1,
      stoppedBy: null,
    });
    expect(s.saved.get('b')).toBeNull();
    expect(s.saved.has('c')).toBe(false);
  });

  it('si la clave falla, se detiene: no gasta ni marca mal las que faltan, y dice por qué', async () => {
    let calls = 0;
    const geocode = (): Promise<GeocodeResult> => {
      calls++;
      return Promise.resolve(
        calls <= 3
          ? { kind: 'found', lat: 1, lng: 1 }
          : { kind: 'error', reason: 'key' },
      );
    };
    const s = saver();
    const tally = await geocodeBatch(
      Array.from({ length: 100 }, (_, i) => target(`c${i}`, `calle ${i}`)),
      s.save,
      { geocode, concurrency: 1 },
    );
    expect(tally.stoppedBy).toBe('key');
    expect(calls).toBe(4);
    expect(tally.located).toBe(3);
    expect(tally.pending).toBe(97);
    expect(s.saved.size).toBe(3);
  });

  it('muchas por segundo: espera y reintenta; si sigue igual, es el cupo y se detiene', async () => {
    const pause = vi.fn(noPause);
    const once = vi
      .fn<(q: string) => Promise<GeocodeResult>>()
      .mockResolvedValueOnce({ kind: 'error', reason: 'rate' })
      .mockResolvedValue({ kind: 'found', lat: 1, lng: 1 });
    expect(
      (
        await geocodeBatch([target('a', 'x')], saver().save, {
          geocode: once,
          pause,
        })
      ).located,
    ).toBe(1);
    expect(pause).toHaveBeenCalledWith(2000);

    const always = vi.fn().mockResolvedValue({ kind: 'error', reason: 'rate' });
    const tally = await geocodeBatch(
      [target('a', 'x'), target('b', 'y')],
      saver().save,
      { geocode: always, pause, concurrency: 1 },
    );
    expect(tally.stoppedBy).toBe('quota');
    expect(tally.pending).toBe(2);
  });

  it('al llegar a lo que se puede usar este mes, se detiene: lo que falta queda pendiente y dice por qué', async () => {
    const { save } = saver();
    let left = 2;
    const take = vi.fn((n: number) => {
      const got = Math.min(n, left);
      left -= got;
      return Promise.resolve(got);
    });
    const geocode = vi.fn(() => Promise.resolve<GeocodeResult>({ kind: 'found', lat: 1, lng: 2, precision: 'exact' }));
    const tally = await geocodeBatch(
      [target('1', 'a'), target('2', 'b'), target('3', 'c'), target('4', 'd')],
      save,
      { geocode, pause: noPause, concurrency: 1, take },
    );
    expect(geocode).toHaveBeenCalledTimes(2);
    expect(tally).toMatchObject({ located: 2, pending: 2, stoppedBy: 'limit' });
    expect(stopFromProgress({ stoppedBy: stopCode('limit') })).toBe(GEOCODE_STOP.limit);
    expect(save.coords).toHaveBeenCalledWith(expect.anything(), { lat: 1, lng: 2 }, 'exact');
  });

  it('si Google no responde, lo apartado vuelve a quedar libre', async () => {
    const { save } = saver();
    const giveBack = vi.fn();
    const geocode = vi.fn(() => Promise.resolve<GeocodeResult>({ kind: 'error', reason: 'other' }));
    await geocodeBatch([target('1', 'a')], save, { geocode, pause: noPause, take: () => Promise.resolve(1), giveBack });
    expect(giveBack).toHaveBeenCalledWith(1);
  });

  it('si solo cambió la forma de escribirla, no se le pregunta a Google', async () => {
    const geocode = vi.fn();
    const s = saver();
    await geocodeBatch([target('a', 'calle 1', true)], s.save, { geocode });
    expect(geocode).not.toHaveBeenCalled();
    expect(s.formatOnly).toEqual(['a']);
  });

  it('si la base falla al guardar una, esa queda pendiente y sigue con las demás', async () => {
    const s = saver();
    s.save.coords.mockRejectedValueOnce(new Error('base caída'));
    const tally = await geocodeBatch(
      [target('a', 'x'), target('b', 'y')],
      s.save,
      {
        geocode: () => Promise.resolve({ kind: 'found', lat: 1, lng: 1 }),
        concurrency: 1,
      },
    );
    expect(tally).toMatchObject({ located: 1, pending: 1 });
  });

  it('el aviso para la pantalla y los registros: sin direcciones', () => {
    expect(stopFromProgress({ stoppedBy: stopCode('key') })).toBe(
      GEOCODE_STOP.key,
    );
    expect(stopFromProgress({ stoppedBy: stopCode('quota') })).toBe(
      GEOCODE_STOP.quota,
    );
    expect(stopFromProgress(null)).toBeNull();
    expect(
      tallyText({
        located: 3,
        notFound: 1,
        pending: 97,
        saved: 2,
        stoppedBy: 'key',
      }),
    ).toBe(
      '3 ubicado(s), 1 no encontrado(s), 97 pendiente(s), 2 consulta(s) ahorrada(s) por dirección repetida — se detuvo: la clave de Google.',
    );
  });
});

describe('Lo que responde Google', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.unstubAllEnvs();
  });
  const google = (body: unknown, status = 200) => {
    vi.stubEnv('GOOGLE_MAPS_API_KEY', 'clave');
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(body), { status }),
      ) as typeof fetch;
  };
  const quiet = () =>
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  it('dice en qué ciudad y municipio quedó (no el departamento), para revisar los puestos', async () => {
    google({
      status: 'OK',
      results: [
        {
          types: ['school', 'establishment'],
          geometry: { location: { lat: 10.92, lng: -74.76 }, location_type: 'ROOFTOP' },
          address_components: [
            { long_name: 'Carrera 2F', types: ['route'] },
            { long_name: 'Soledad', types: ['locality', 'political'] },
            { long_name: 'Soledad', types: ['administrative_area_level_2', 'political'] },
            { long_name: 'Atlántico', types: ['administrative_area_level_1', 'political'] },
          ],
        },
      ],
    });
    expect(await geocodeAddress('x')).toEqual({ kind: 'found', lat: 10.92, lng: -74.76, precision: 'exact', towns: ['Soledad', 'Soledad'] });
  });

  it('la encontró, no existe, o el problema es la clave / el cupo / muchas por segundo', async () => {
    const warn = quiet();
    google({
      status: 'OK',
      results: [{ types: ['street_address'], geometry: { location: { lat: 10.9, lng: -74.8 }, location_type: 'RANGE_INTERPOLATED' } }],
    });
    expect(await geocodeAddress('x')).toEqual({
      kind: 'found',
      lat: 10.9,
      lng: -74.8,
      precision: 'exact',
    });
    // Solo encontró la calle: también dice qué tan exacta quedó
    google({
      status: 'OK',
      results: [{ types: ['route'], geometry: { location: { lat: 10.9, lng: -74.8 }, location_type: 'GEOMETRIC_CENTER' } }],
    });
    expect(await geocodeAddress('x')).toMatchObject({ kind: 'found', precision: 'street' });
    google({ status: 'ZERO_RESULTS', results: [] });
    expect(await geocodeAddress('x')).toEqual({ kind: 'not_found' });
    google({
      status: 'REQUEST_DENIED',
      error_message: 'The provided API key is invalid.',
    });
    expect(await geocodeAddress('x')).toEqual({ kind: 'error', reason: 'key' });
    google({ status: 'OVER_DAILY_LIMIT' });
    expect(await geocodeAddress('x')).toEqual({
      kind: 'error',
      reason: 'quota',
    });
    google({ status: 'OVER_QUERY_LIMIT' });
    expect(await geocodeAddress('x')).toEqual({
      kind: 'error',
      reason: 'rate',
    });
    google({ status: 'UNKNOWN_ERROR' });
    expect(await geocodeAddress('x')).toEqual({
      kind: 'error',
      reason: 'other',
    });
    google({}, 500);
    expect(await geocodeAddress('x')).toEqual({
      kind: 'error',
      reason: 'other',
    });
    warn.mockRestore();
  });

  it('sin clave configurada: es un problema de clave (antes marcaba todo como "no encontrada")', async () => {
    vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
    expect(await geocodeAddress('x')).toEqual({ kind: 'error', reason: 'key' });
  });

  it('si no responde: queda pendiente', async () => {
    const warn = quiet();
    vi.stubEnv('GOOGLE_MAPS_API_KEY', 'clave');
    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new Error('timeout')) as typeof fetch;
    expect(await geocodeAddress('x')).toEqual({
      kind: 'error',
      reason: 'other',
    });
    warn.mockRestore();
  });
});
