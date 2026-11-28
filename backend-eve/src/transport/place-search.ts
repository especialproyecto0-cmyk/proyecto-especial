import { municipalityKey, officialMunicipality } from '../shared/municipalities.js';

// Buscar un puesto de votación con Google (docs/contexto.md, punto 80): un puesto salía lejos porque la
// búsqueda llevaba el nombre del puesto (puede llevar a otra sede u otro colegio) o porque Google lo ponía en
// otra ciudad con una calle parecida. Ahora se busca primero por la dirección (que trae el barrio) y el
// municipio; si no sale exacto, por el nombre; y solo sirve si Google dice que queda en ese municipio.

export type PlaceToFind = { name: string | null; address: string | null; municipality: string | null };

// Lo que se le pregunta a Google, en orden: como mucho 2 búsquedas por puesto
export function placeQueries(place: PlaceToFind): string[] {
  const town = place.municipality?.trim() || null;
  const parts = (first: string | null | undefined) => (first?.trim() ? [first.trim(), town, 'Colombia'].filter(Boolean).join(', ') : null);
  const queries = [parts(place.address), parts(place.name)].filter((q): q is string => q !== null);
  return [...new Set(queries)];
}

// El mismo municipio aunque se escriba distinto («Cartagena» y «CARTAGENA DE INDIAS», «Bogotá, D.C.» y «BOGOTA»)
const townKey = (town: string | null | undefined): string => {
  const t = String(town ?? '').trim();
  return t ? municipalityKey(officialMunicipality(t) ?? t) : '';
};

// Si lo que encontró Google queda en el municipio del puesto. `found`: los nombres de la ciudad y el municipio
// que da Google en su respuesta. Sin municipio del puesto, o si Google no dice dónde queda, no hay con qué
// revisarlo: vale (Google siempre lo dice).
export function inTown(found: readonly string[] | undefined, municipality: string | null): boolean {
  const want = townKey(municipality);
  if (!want || !found || found.length === 0) return true;
  return found.some((name) => townKey(name) === want);
}
