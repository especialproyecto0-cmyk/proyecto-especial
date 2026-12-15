import { describe, expect, it } from 'vitest';
import { trimTrailingSlashes } from './trailing-slash.js';
import { isRouteAllowedForCampaign } from '../tenancy/campaign-features.js';
import { auxRouteAllowed, pointRouteAllowed } from '../auth/roles.guard.js';
import { coordinatorRouteAllowed } from '../digitizers/coordinator-digit.rules.js';

describe('trimTrailingSlashes', () => {
  it('quita solo las barras del final', () => {
    expect(trimTrailingSlashes('/affiliates///')).toBe('/affiliates');
    expect(trimTrailingSlashes('/affiliates')).toBe('/affiliates');
    expect(trimTrailingSlashes('/a//b')).toBe('/a//b');
    expect(trimTrailingSlashes('///')).toBe('');
    expect(trimTrailingSlashes('')).toBe('');
  });
});

// Hallazgo n.º 174: un camino con muchas barras seguidas que no van al final tardaba con el cuadrado del largo, antes de
// revisar los permisos y en cada pedido (la Edil, el Encargado de punto, el Auxiliar del Visor y el coordinador con
// «Mis Líderes» apagado)
describe('un camino armado con muchas barras seguidas', () => {
  const path = `/${'/'.repeat(32_000)}a`;
  it.each([
    ['Edil', () => isRouteAllowedForCampaign('edil', 'GET', path)],
    ['Encargado de punto', () => pointRouteAllowed('GET', path)],
    ['Auxiliar del Visor', () => auxRouteAllowed('GET', path)],
    [
      'coordinador sin «Mis Líderes»',
      () => coordinatorRouteAllowed('GET', path, { showLeaders: false }),
    ],
  ])('%s: se revisa enseguida y no pasa', (_who, check) => {
    const t = performance.now();
    expect(check()).toBe(false);
    expect(performance.now() - t).toBeLessThan(50);
  });
  it('lo de siempre sigue igual', () => {
    expect(isRouteAllowedForCampaign('edil', 'GET', '/affiliates/')).toBe(true);
    expect(pointRouteAllowed('GET', '/transport/point/')).toBe(true);
    expect(auxRouteAllowed('PATCH', '/users/heartbeat/')).toBe(true);
  });
});
