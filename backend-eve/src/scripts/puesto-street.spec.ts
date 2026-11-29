import { describe, expect, it } from 'vitest';
import { distanceKm, streetNearBarrio } from './puesto-street.js';

describe('la vía de un puesto, cerca de su barrio', () => {
  const carrizal = { lat: '10.9575', lon: '-74.8085' };

  it('cerca del barrio, se acepta', () => {
    expect(streetNearBarrio({ lat: '10.9600', lon: '-74.8050' }, carrizal)).toBe(true);
  });

  it('otra vía con el mismo nombre al otro lado de la ciudad, no', () => {
    const lejos = { lat: '11.0150', lon: '-74.8300' };
    expect(distanceKm(lejos, carrizal)).toBeGreaterThan(5);
    expect(streetNearBarrio(lejos, carrizal)).toBe(false);
  });

  it('sin barrio con qué revisarla, se acepta como antes', () => {
    expect(streetNearBarrio({ lat: '11.0150', lon: '-74.8300' }, null)).toBe(true);
  });
});
