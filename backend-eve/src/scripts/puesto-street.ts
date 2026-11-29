// La carga inicial de puestos (geocode-puestos.ts), cuando OpenStreetMap solo encuentra la vía
// («Carrera 2F, Barranquilla»): esa vía puede ser otra con un nombre parecido, a kilómetros del
// colegio (punto 80). Si la dirección trae el barrio y OpenStreetMap lo encuentra, la vía solo se
// acepta cerca de él; si no hay con qué revisarlo, se acepta como antes.

export const STREET_NEAR_BARRIO_KM = 1.5;

type Point = { lat: string | number; lon: string | number };

export function distanceKm(a: Point, b: Point): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(Number(b.lat) - Number(a.lat));
  const dLon = toRad(Number(b.lon) - Number(a.lon));
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(Number(a.lat))) * Math.cos(toRad(Number(b.lat))) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export function streetNearBarrio(street: Point, barrio: Point | null, maxKm = STREET_NEAR_BARRIO_KM): boolean {
  return !barrio || distanceKm(street, barrio) <= maxKm;
}
