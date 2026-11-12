import { describe, expect, it } from 'vitest';
import { chunks, costUsd, dayOf, estimate, grant, hourOf, inColombia, limitsFrom, monthOf, precisionOf, seconds } from './google-maps.rules.js';

const limits = limitsFrom({});
const free = { mode: 'free' as const, budgetUsd: 0 };

describe('lo gratis y el tope del mes', () => {
  it('por defecto: 10.000 gratis de cada uno y US$5 por cada 1.000', () => {
    expect(limits).toEqual({ free: { geocode: 10_000, route: 10_000 }, price: 5 });
    expect(limitsFrom({ GOOGLE_FREE_ROUTES: '5000', GOOGLE_PRICE_PER_1000: '10' })).toEqual({ free: { geocode: 10_000, route: 5000 }, price: 10 });
    expect(limitsFrom({ GOOGLE_FREE_ROUTES: 'mucho' }).free.route).toBe(10_000);
  });
  it('solo lo gratis: hasta 10.000 de cada uno, por separado', () => {
    expect(grant('route', 3000, { route: 8500 }, free, limits)).toBe(1500);
    expect(grant('route', 3000, { route: 10_000 }, free, limits)).toBe(0);
    expect(grant('geocode', 3000, { route: 10_000 }, free, limits)).toBe(3000);
    expect(grant('geocode', 0, {}, free, limits)).toBe(0);
  });
  it('con tope en dólares: lo gratis y después hasta el tope', () => {
    const budget = { mode: 'budget' as const, budgetUsd: 10 };
    // 10 dólares = 2.000 más, después de lo gratis
    expect(grant('route', 5000, { route: 9000 }, budget, limits)).toBe(3000);
    // lo que ya se gastó en ubicar casas cuenta
    expect(grant('route', 5000, { route: 10_000, geocode: 11_000 }, budget, limits)).toBe(1000);
    expect(grant('route', 5000, { route: 12_000 }, budget, limits)).toBe(0);
  });
  it('lo que cuesta y lo que costaría', () => {
    expect(costUsd({ route: 9000 }, limits)).toBe(0);
    expect(costUsd({ route: 12_000, geocode: 10_500 }, limits)).toBe(12.5);
    expect(estimate({ route: 5500, geocode: 640 }, { route: 2150, geocode: 656 }, limits)).toEqual({ usd: 0, free: { geocode: 9344, route: 7850 } });
    expect(estimate({ route: 236_900 }, {}, limits).usd).toBe(1134.5);
  });
});

describe('fechas de Colombia', () => {
  it('el mes, el día y la hora', () => {
    expect(monthOf(new Date('2026-12-01T03:00:00Z'))).toBe('2026-11');
    expect(dayOf(new Date('2026-11-13T02:00:00Z'))).toBe('2026-11-12');
    expect(hourOf(new Date('2026-11-12T07:30:00Z'))).toBe(2);
  });
});

describe('qué tan exacta quedó la dirección', () => {
  it('la casa o la esquina', () => {
    expect(precisionOf({ types: ['street_address'], geometry: { location_type: 'RANGE_INTERPOLATED' } })).toBe('exact');
    expect(precisionOf({ types: ['premise'], geometry: { location_type: 'ROOFTOP' } })).toBe('exact');
    expect(precisionOf({ types: ['intersection'], geometry: { location_type: 'GEOMETRIC_CENTER' } })).toBe('exact');
    expect(precisionOf({ types: ['school', 'establishment', 'point_of_interest'], geometry: { location_type: 'GEOMETRIC_CENTER' } })).toBe('exact');
  });
  it('solo la calle, el barrio o la ciudad', () => {
    expect(precisionOf({ types: ['route'], geometry: { location_type: 'GEOMETRIC_CENTER' } })).toBe('street');
    expect(precisionOf({ types: ['neighborhood', 'political'], geometry: { location_type: 'APPROXIMATE' } })).toBe('barrio');
    expect(precisionOf({ types: ['locality', 'political'], geometry: { location_type: 'APPROXIMATE' } })).toBe('city');
    expect(precisionOf({ types: ['establishment'], geometry: { location_type: 'APPROXIMATE' } })).toBe('city');
    expect(precisionOf(null)).toBe('city');
  });
});

describe('el camino a pie', () => {
  it('los segundos de Google', () => {
    expect(seconds('720s')).toBe(720);
    expect(seconds('12.6s')).toBe(13);
    expect(seconds(90)).toBe(90);
    expect(seconds('doce')).toBeNull();
    expect(seconds(undefined)).toBeNull();
  });
  it('un punto en Colombia', () => {
    expect(inColombia('10.98', '-74.80')).toEqual({ lat: 10.98, lng: -74.8 });
    expect(inColombia(40.4, -3.7)).toBeNull();
    expect(inColombia('x', 1)).toBeNull();
  });
  it('de a tantos', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 25)).toEqual([]);
  });
});
