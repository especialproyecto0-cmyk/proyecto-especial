import { describe, expect, it } from 'vitest';
import { CAMPAIGN_PLACES_SQL } from './campaign-places.js';

// Hallazgo n.º 9: el punto puesto a mano en un puesto es de la campaña que lo puso
describe('Los puestos como los ve una campaña', () => {
  it('el punto de la campaña va encima del de la tabla de puestos', () => {
    expect(CAMPAIGN_PLACES_SQL).toContain('FROM public.voting_places v LEFT JOIN voting_place_marks pm ON pm."placeKey" = v.key');
    expect(CAMPAIGN_PLACES_SQL).toContain('COALESCE(pm.lat, v.lat) AS lat');
    expect(CAMPAIGN_PLACES_SQL).toContain('COALESCE(pm.lng, v.lng) AS lng');
    expect(CAMPAIGN_PLACES_SQL).toContain(`CASE WHEN pm.lat IS NOT NULL THEN 'manual' ELSE v.precision END AS precision`);
  });

  it('nunca el nombre de quien movió el puesto en otra campaña: el de antes, movido a mano en la tabla de todas, va sin nombre', () => {
    expect(CAMPAIGN_PLACES_SQL).toContain(
      `CASE WHEN pm.lat IS NOT NULL THEN pm."placedBy" WHEN v.precision = 'manual' THEN NULL ELSE v."placedBy" END AS "placedBy"`,
    );
    expect(CAMPAIGN_PLACES_SQL).toContain('pm.lat IS NOT NULL AS "placedHere"');
  });

  it('trae las columnas que usan el mapa y Transporte', () => {
    for (const col of ['v.key', 'v.name', 'v.address', 'v.municipality', 'v.locality', 'v."registeredVoters"', 'v."googleTriedAt"', '"placedAt"'])
      expect(CAMPAIGN_PLACES_SQL).toContain(col);
  });
});
