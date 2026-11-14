import { describe, expect, it, vi } from 'vitest';
import { PROBE_ADDRESS, checkText, runGoogleCheck } from './google-check.js';

function deps(
  left: { geocode: number; route: number },
  geo: unknown,
  walk: unknown,
) {
  const used = { geocode: 0, route: 0 };
  return {
    used,
    deps: {
      hasKey: true,
      take: vi.fn((kind: 'geocode' | 'route', n: number) => {
        const got = Math.min(n, left[kind]);
        left[kind] -= got;
        used[kind] += got;
        return Promise.resolve(got);
      }),
      giveBack: vi.fn((kind: 'geocode' | 'route', n: number) => {
        left[kind] += n;
        used[kind] -= n;
        return Promise.resolve();
      }),
      geocode: vi.fn(() => Promise.resolve(geo)),
      walk: vi.fn(() => Promise.resolve(walk)),
    },
  };
}

describe('Probar Google (Super Admin › Google Maps)', () => {
  it('los dos funcionan: una consulta de cada uno, con una dirección pública', async () => {
    const t = deps(
      { geocode: 10, route: 10 },
      { kind: 'found', lat: 4.6, lng: -74.07, precision: 'exact' },
      { kind: 'ok', items: [{ meters: 600, seconds: 480 }] },
    );
    const r = await runGoogleCheck(t.deps as never);
    expect(r.lines.map((l) => [l.service, l.ok])).toEqual([
      ['geocode', true],
      ['route', true],
    ]);
    expect(t.deps.geocode).toHaveBeenCalledWith(PROBE_ADDRESS);
    expect(t.used).toEqual({ geocode: 1, route: 1 });
    expect(r).toMatchObject({ geocodes: 1, routes: 1 });
  });

  it('el caso del 12 nov: ubicar funciona, medir el camino no (Routes API sin permiso); lo que falló no cuenta', async () => {
    const t = deps(
      { geocode: 10, route: 10 },
      { kind: 'not_found' },
      { kind: 'error', reason: 'key' },
    );
    const r = await runGoogleCheck(t.deps as never);
    expect(r.lines[0]).toMatchObject({ ok: true, outcome: 'ok' });
    expect(r.lines[1]).toMatchObject({ ok: false, outcome: 'key' });
    expect(r.lines[1].text).toContain('«Routes API»');
    expect(t.used).toEqual({ geocode: 1, route: 0 });
  });

  it('sin clave no consulta nada; sin cupo del mes no prueba ese', async () => {
    const t = deps({ geocode: 10, route: 10 }, null, null);
    const none = await runGoogleCheck({ ...t.deps, hasKey: false } as never);
    expect(none.lines.map((l) => l.outcome)).toEqual(['nokey', 'nokey']);
    expect(t.deps.take).not.toHaveBeenCalled();

    const u = deps({ geocode: 0, route: 5 }, null, {
      kind: 'error',
      reason: 'quota',
    });
    const r = await runGoogleCheck(u.deps as never);
    expect(r.lines.map((l) => l.outcome)).toEqual(['limit', 'quota']);
    expect(u.deps.geocode).not.toHaveBeenCalled();
  });

  it('cada resultado dice qué hacer, sin la clave', () => {
    for (const outcome of [
      'ok',
      'key',
      'quota',
      'rate',
      'other',
      'limit',
      'nokey',
    ] as const)
      for (const service of ['geocode', 'route'] as const)
        expect(checkText(service, outcome)).not.toMatch(/AIza/);
    expect(checkText('geocode', 'key')).toContain('«Geocoding API»');
  });
});
