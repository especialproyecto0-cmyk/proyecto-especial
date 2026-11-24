// Los puestos de votación como los ve la campaña de la petición (hallazgo n.º 9 de docs/seguridad/hallazgos.md).
//
// La tabla de puestos (public.voting_places) es una sola para toda la plataforma. Antes, mover un puesto en
// Transporte › Puestos lo cambiaba ahí: el mapa y las distancias a pie de las demás campañas cambiaban, y veían
// «Puesto a mano por <el Admin de otra campaña>». Ahora el punto puesto a mano queda en la tabla de cada campaña
// (voting_place_marks: lat, lng, placedBy, placedAt) y vale solo para ella. Lo que ubica Google sigue en la tabla de
// puestos para todas (es un dato del puesto, sin personas). Los que ya se habían movido a mano antes quedan como
// punto de todas, pero sin el nombre de quien los movió.
//
// Va en lugar de `public.voting_places vp` en las consultas de una campaña (su search_path encuentra su
// voting_place_marks): mismas columnas que usan el mapa y Transporte, con el punto de la campaña encima.
export const CAMPAIGN_PLACES_SQL = `(SELECT v.key, v.name, v.address, v.municipality, v.locality, v."registeredVoters", v."googleTriedAt",
    COALESCE(pm.lat, v.lat) AS lat,
    COALESCE(pm.lng, v.lng) AS lng,
    CASE WHEN pm.lat IS NOT NULL THEN 'manual' ELSE v.precision END AS precision,
    CASE WHEN pm.lat IS NOT NULL THEN pm."placedBy" WHEN v.precision = 'manual' THEN NULL ELSE v."placedBy" END AS "placedBy",
    CASE WHEN pm.lat IS NOT NULL THEN pm."placedAt" ELSE v."placedAt" END AS "placedAt",
    pm.lat IS NOT NULL AS "placedHere"
  FROM public.voting_places v LEFT JOIN voting_place_marks pm ON pm."placeKey" = v.key)`;
