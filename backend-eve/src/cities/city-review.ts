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

// Las que se muestran (las de más personas) con su sugerencia; las demás solo se cuentan. Buscar la más parecida
// recorre toda la lista de municipios: con decenas de miles de ciudades inventadas, el servidor dejaba de atender
// a todas las campañas cada vez que el Super Admin abría su panel (hallazgo n.º 171)
export const REVIEW_SHOWN = 500;
// Cada cuántas ciudades se deja atender a los demás mientras se revisa
const REVIEW_PART = 2000;

export interface CityReview {
  items: CityToReview[];
  // Todas las que están por revisar (items trae solo las primeras)
  total: number;
  // Las que son la misma ciudad escrita distinto, de todas (no solo las que se muestran)
  known: { cities: number; people: number; examples: Array<{ value: string; suggestion: string }> };
}

const pause = () => new Promise<void>((resolve) => setImmediate(resolve));
const collator = new Intl.Collator('es');

// Lo escrito en cada campaña (una fila por ciudad y campaña) → por revisar, de la más usada a la menos
export async function cityReview(
  usage: ReadonlyArray<{ campaignId: number; value: string; people: number }>,
  campaignName: (id: number) => string,
  shown = REVIEW_SHOWN,
): Promise<CityReview> {
  const byValue = new Map<string, { value: string; people: number; campaigns: CityToReview['campaigns'] }>();
  let i = 0;
  for (const u of usage) {
    if (++i % REVIEW_PART === 0) await pause();
    if (isOfficialMunicipality(u.value)) continue;
    let item = byValue.get(u.value);
    if (!item) {
      item = { value: u.value, people: 0, campaigns: [] };
      byValue.set(u.value, item);
    }
    item.people += u.people;
    item.campaigns.push({ id: u.campaignId, name: campaignName(u.campaignId), people: u.people });
  }
  const all = [...byValue.values()].sort((a, b) => b.people - a.people || collator.compare(a.value, b.value));
  const known: CityReview['known'] = { cities: 0, people: 0, examples: [] };
  const official = new Map<string, string>();
  i = 0;
  for (const item of all) {
    if (++i % REVIEW_PART === 0) await pause();
    const o = officialMunicipality(item.value);
    if (!o) continue;
    official.set(item.value, o);
    known.cities++;
    known.people += item.people;
    if (known.examples.length < 3) known.examples.push({ value: item.value, suggestion: o });
  }
  const items = all.slice(0, Math.max(0, shown)).map((item) => {
    item.campaigns.sort((a, b) => b.people - a.people || collator.compare(a.name, b.name));
    const o = official.get(item.value);
    return { ...item, suggestion: o ?? suggestMunicipality(item.value) ?? null, known: !!o };
  });
  return { items, total: all.length, known };
}

// Las que son la misma ciudad escrita distinto, todas (para «Corregirlas todas»): lo escrito → el de la lista
export async function knownCityFixes(values: Iterable<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let i = 0;
  for (const value of values) {
    if (++i % REVIEW_PART === 0) await pause();
    if (out.has(value) || isOfficialMunicipality(value)) continue;
    const o = officialMunicipality(value);
    if (o) out.set(value, o);
  }
  return out;
}

// Cuántas distintas están por revisar (el número de la pestaña), sin buscar sugerencias
export function pendingCities(values: Iterable<string>): number {
  const pending = new Set<string>();
  for (const value of values) if (!isOfficialMunicipality(value)) pending.add(value);
  return pending.size;
}

// El nombre de una ciudad nueva: sin espacios de más y en mayúscula (con sus tildes)
export function addedCityName(input: unknown): string {
  return (typeof input === 'string' ? input : '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}
