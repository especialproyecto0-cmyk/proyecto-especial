import { tenantStorage } from '../tenancy/tenant-context.js';
import { neighborhoodKey, neighborhoodName } from './neighborhood-names.js';

// La lista de barrios en memoria, para que cada lugar que guarda un barrio
// (Cargas › Manual, el digitador, las cargas por Excel, corregir una persona)
// lo deje igual que en la lista sin ir a la base por cada fila. La llena y la
// mantiene al día NeighborhoodsService.
//
// neighborhoodValue('el hipódromo') → 'EL HIPODROMO' (el de la lista). Si no
// está, se guarda como lo escribieron (en mayúscula y sin tildes) y queda en
// la lista como nuevo, para que los demás ya lo puedan escoger y el Super
// Admin lo revise.

export type NewNeighborhoodSource = 'form' | 'excel';

export interface NewNeighborhood {
  name: string;
  key: string;
  source: NewNeighborhoodSource;
  campaignId: number | null;
  username: string | null;
  role: string | null;
}

const names = new Map<string, string>(); // llave → nombre de la lista (los alias, al bueno)
let ready = false;
let listener: ((entry: NewNeighborhood) => void) | null = null;

export function loadNeighborhoodRegistry(
  entries: Array<{ key: string; name: string }>,
): void {
  names.clear();
  for (const e of entries) names.set(e.key, e.name);
  ready = true;
}

export function onNewNeighborhood(fn: (entry: NewNeighborhood) => void): void {
  listener = fn;
}

export function setRegistryName(key: string, name: string): void {
  names.set(key, name);
}

export function removeRegistryName(key: string): void {
  names.delete(key);
}

export function neighborhoodValue(
  text: string | number | null | undefined,
  source: NewNeighborhoodSource = 'form',
): string | undefined {
  const name = neighborhoodName(text);
  const key = neighborhoodKey(name);
  if (!name || !key) return undefined;
  const known = names.get(key);
  if (known) return known;
  // Antes de cargar la lista (al arrancar) no se registra: la revisión de
  // lo que ya está en la base lo encuentra después.
  if (ready) {
    names.set(key, name);
    const store = tenantStorage.getStore();
    listener?.({
      name,
      key,
      source,
      campaignId: store?.campaignId ?? null,
      username: store?.user?.username ?? null,
      role: store?.user?.role ?? null,
    });
  }
  return name;
}
