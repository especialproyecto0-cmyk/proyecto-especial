import { isOfficialMunicipality, officialMunicipality, suggestMunicipality } from '../shared/municipalities.js';

// Una ciudad escrita que no es de la lista (la oficial más las agregadas), con
// cuántas personas la tienen, en qué campañas, y la que se le sugiere (la de
// la lista si es una variante, o la más parecida)
export interface CityToReview {
  value: string;
  people: number;
  campaigns: Array<{ id: number; name: string; people: number }>;
  suggestion: string | null;
  // La sugerencia es segura: es la misma ciudad escrita distinto («BOGOTA» → «BOGOTÁ»)
  known: boolean;
}

// Lo escrito en cada campaña (una fila por ciudad y campaña) → por revisar,
// de la más usada a la menos
export function cityReview(
  usage: ReadonlyArray<{ campaignId: number; value: string; people: number }>,
  campaignName: (id: number) => string,
): CityToReview[] {
  const byValue = new Map<string, CityToReview>();
  for (const u of usage) {
    if (isOfficialMunicipality(u.value)) continue;
    let item = byValue.get(u.value);
    if (!item) {
      const official = officialMunicipality(u.value);
      item = { value: u.value, people: 0, campaigns: [], suggestion: official ?? suggestMunicipality(u.value) ?? null, known: !!official };
      byValue.set(u.value, item);
    }
    item.people += u.people;
    item.campaigns.push({ id: u.campaignId, name: campaignName(u.campaignId), people: u.people });
  }
  const items = [...byValue.values()];
  for (const item of items) item.campaigns.sort((a, b) => b.people - a.people || a.name.localeCompare(b.name, 'es'));
  return items.sort((a, b) => b.people - a.people || a.value.localeCompare(b.value, 'es'));
}

// El nombre de una ciudad nueva: sin espacios de más y en mayúscula (con sus tildes)
export function addedCityName(input: unknown): string {
  return (typeof input === 'string' ? input : '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}
