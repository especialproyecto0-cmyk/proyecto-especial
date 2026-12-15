import { describe, it, expect } from 'vitest';
import { isRouteAllowedForCampaign } from './campaign-features.js';

const edil = (method: string, path: string) => isRouteAllowedForCampaign('edil', method, path);

describe('qué puede usar una campaña Edil (en el servidor)', () => {
  it('Concejal: todo', () => {
    for (const [m, p] of [['GET', '/users'], ['POST', '/census/cross'], ['GET', '/affiliates/for-review'], ['POST', '/pedagogy/notes']])
      expect(isRouteAllowedForCampaign('concejal', m, p)).toBe(true);
  });

  it('Edil: organización, cargas, exportes, informes, gráficas, buscar y ficha', () => {
    const allowed = [
      ['GET', '/affiliates'],
      ['GET', '/affiliates/page'],
      ['GET', '/affiliates/report-data'],
      ['GET', '/report-formats'],
      ['POST', '/report-formats'],
      ['DELETE', '/report-formats/5'],
      ['GET', '/affiliates/counts-by-leader'],
      ['GET', '/affiliates/claims'],
      ['GET', '/affiliates/claims/by-leader/123'],
      ['GET', '/affiliates/by-leader/123'],
      ['POST', '/affiliates'],
      ['POST', '/affiliates/bulk-upload'],
      ['PATCH', '/affiliates/123'],
      ['DELETE', '/affiliates/123'],
      ['GET', '/leaders'],
      ['GET', '/leaders/by-coordinator/9'],
      ['POST', '/leaders/bulk-upload'],
      ['PATCH', '/leaders/9'],
      ['GET', '/coordinators'],
      ['POST', '/coordinators/bulk-upload'],
      ['GET', '/groups'],
      ['POST', '/groups'],
      ['GET', '/lookup/search'],
      ['GET', '/lookup/summary'],
      ['GET', '/lookup/person/123'],
      ['PATCH', '/users/heartbeat'],
      // Cómo debe verse la app (modo discreto de toda la app): la app lo pregunta al abrir, con la sesión abierta
      ['GET', '/look'],
      ['GET', '/look/manifest.webmanifest'],
      // Dónde tiene abierta su sesión y salir
      ['GET', '/auth/sessions'],
      ['POST', '/auth/sessions/6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b/close'],
      ['POST', '/auth/sessions/close-others'],
      ['POST', '/auth/logout'],
      // Seguridad de tu cuenta: la verificación en dos pasos del Admin (punto 48)
      ['GET', '/auth/two-factor'],
      ['POST', '/auth/two-factor/phone'],
      ['POST', '/auth/two-factor/phone/confirm'],
      ['POST', '/auth/two-factor/recovery-codes'],
    ];
    for (const [m, p] of allowed) expect(edil(m, p), `${m} ${p}`).toBe(true);
  });

  it('Edil: mapa por prioridad y los borrados de Configuración', () => {
    for (const [m, p] of [
      ['GET', '/map/voting-places'],
      ['GET', '/map/voting-places/SC11/affiliates'],
      ['GET', '/map/unlocated/noCensus'],
      ['GET', '/map/export.xlsx'],
      ['PATCH', '/map/voting-places/SC11/covered'],
      ['GET', '/system/settings'],
      ['DELETE', '/system/wipe-all'],
      ['DELETE', '/system/wipe-coordinator/1'],
      ['GET', '/system/wipe-leader/1/preview'],
      ['POST', '/system/wipe-affiliates-by-cedulas/preview'],
      ['DELETE', '/system/wipe-leaders-by-cedulas'],
    ])
      expect(edil(m, p), `${m} ${p}`).toBe(true);
  });

  it('Edil: el historial de lo delicado (lo ve el Admin; la vista previa avisa de cada descarga)', () => {
    for (const [m, p] of [
      ['GET', '/history'],
      ['GET', '/history/alerts'],
      ['GET', '/history/export.xlsx'],
      ['POST', '/history/exports'],
      ['POST', '/history/alerts/seen'],
    ])
      expect(edil(m, p), `${m} ${p}`).toBe(true);
    expect(edil('DELETE', '/history')).toBe(false);
  });

  it('Edil: la foto de la persona (ficha, Manual y Fotos de personas en bloque)', () => {
    for (const [m, p] of [
      ['GET', '/person-photos/123'],
      ['GET', '/person-photos/123/image'],
      ['GET', '/person-photos/123/ticket'],
      ['POST', '/person-photos/123'],
      ['DELETE', '/person-photos/123'],
      ['GET', '/person-photos/recent'],
      ['POST', '/person-photos/bulk/check'],
      ['POST', '/person-photos/bulk/tickets'],
      ['POST', '/person-photos/bulk/save'],
      ['GET', '/person-photos/leaders-of/123'],
      ['POST', '/person-photos/batch/images'],
    ])
      expect(edil(m, p), `${m} ${p}`).toBe(true);
    // Ni más allá de esas rutas
    for (const [m, p] of [
      ['GET', '/person-photos/123/otra'],
      ['POST', '/person-photos/bulk/borrar'],
      ['DELETE', '/person-photos/bulk/save'],
    ])
      expect(edil(m, p), `${m} ${p}`).toBe(false);
  });

  it('Edil: «Verificación» (resumen, por corregir, no entraron, entraron) de la campaña donde va a entrar', () => {
    for (const [m, p] of [
      ['GET', '/verify-returns'],
      ['GET', '/verify-returns/list'],
      ['POST', '/verify-returns/123/correct'],
      ['POST', '/verify-returns/123/remove'],
      ['GET', '/verify-returns/summary'],
      ['GET', '/verify-returns/rejected'],
      ['GET', '/verify-returns/integrated'],
      ['GET', '/verify-returns/export.xlsx'],
      ['POST', '/verify-returns/123/review'],
    ])
      expect(edil(m, p), `${m} ${p}`).toBe(true);
    expect(edil('POST', '/verify-returns/123/otra')).toBe(false);
    // Verificar otra campaña (y repartirla) es de la campaña destino, no del Edil
    expect(edil('GET', '/campaign-verify/sources')).toBe(false);
    expect(edil('GET', '/campaign-verify-team')).toBe(false);
  });

  it('Edil: nada del volante (Revisión de fotos), credenciales, pedagogía, llamadas, transporte, censo ni comparar', () => {
    const denied = [
      ['GET', '/affiliates/123/upload-signature'],
      ['GET', '/affiliates/123/photo-url'],
      ['POST', '/affiliates/photo-urls'],
      ['GET', '/lookup/person/123/photos'],
      ['PATCH', '/affiliates/123/review'],
      ['PATCH', '/affiliates/123/upload-photo'],
      ['GET', '/affiliates/for-review'],
      ['GET', '/affiliates/review-summary'],
      ['DELETE', '/affiliates/photo-reviews'],
      ['PATCH', '/leaders/9/review-status'],
      ['GET', '/users'],
      ['POST', '/users/bulk-generate'],
      ['POST', '/users/visores'],
      ['DELETE', '/users/by-cedula/1'],
      ['GET', '/pedagogy/pedagogos'],
      ['GET', '/affiliate-pedagogy/rounds'],
      ['GET', '/calls'],
      ['POST', '/calls/bulk-upload'],
      ['GET', '/transport/report'],
      ['POST', '/census/cross'],
      ['POST', '/census/upload'],
      ['GET', '/census/status'],
      ['POST', '/external-cross'],
      ['GET', '/map/recent-uploads'],
      ['PATCH', '/system/settings'],
      ['DELETE', '/system/orphaned-persons'],
      ['GET', '/people'],
      ['GET', '/platform/campaigns'],
      ['GET', '/algo-nuevo'],
    ];
    for (const [m, p] of denied) expect(edil(m, p), `${m} ${p}`).toBe(false);
  });

  it('Edil: para escoger la ciudad (municipio de la campaña y las agregadas), pero no las personas en bloque', () => {
    expect(edil('GET', '/system/cities')).toBe(true);
    expect(edil('GET', '/people')).toBe(false);
    expect(edil('GET', '/people/cities')).toBe(false);
  });

  it('Edil: el rastro de los afiliados eliminados (Validación › Eliminados y la ficha)', () => {
    for (const [m, p] of [
      ['GET', '/affiliate-removals/count'],
      ['GET', '/affiliate-removals/list'],
      ['GET', '/affiliate-removals/export.xlsx'],
      ['POST', '/affiliate-removals/returns/12/keep'],
      ['POST', '/affiliate-removals/returns/12/remove'],
      ['POST', '/affiliate-removals/remove-again'],
      ['GET', '/affiliate-removals/person/123456'],
    ])
      expect(edil(m, p), `${m} ${p}`).toBe(true);
    expect(edil('POST', '/affiliate-removals/returns/12/otra')).toBe(false);
    expect(edil('GET', '/affiliate-removals/exportxlsx')).toBe(false);
    expect(edil('DELETE', '/affiliate-removals/remove-again')).toBe(false);
  });

  it('HEAD cuenta como GET; OPTIONS (CORS) pasa; la barra final no cambia nada', () => {
    expect(edil('HEAD', '/users')).toBe(false);
    expect(edil('HEAD', '/leaders')).toBe(true);
    expect(edil('OPTIONS', '/users')).toBe(true);
    expect(edil('GET', '/leaders/')).toBe(true);
    expect(edil('GET', '/users/')).toBe(false);
  });
});

// Hallazgo n.º 118: Express busca las rutas sin distinguir mayúsculas; la lista blanca las lee igual
describe('Edil: la lista blanca no se salta con otras mayúsculas', () => {
  it('«photo-reviews» queda fuera escrita como sea; lo permitido sigue permitido', () => {
    for (const path of ['/affiliates/photo-reviews', '/affiliates/Photo-Reviews', '/affiliates/PHOTO-REVIEWS'])
      expect(edil('DELETE', path), path).toBe(false);
    expect(edil('DELETE', '/affiliates/123')).toBe(true);
    expect(edil('DELETE', '/HISTORY')).toBe(false);
  });
});
