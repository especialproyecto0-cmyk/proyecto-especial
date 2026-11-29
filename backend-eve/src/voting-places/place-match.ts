// Empate de un afiliado con su puesto de votación.
//
// El cruce contra el censo (CensusService) deja el puesto sobre el afiliado como
// TEXTO — municipio y nombre — pero no guarda la llave. El mapa, en cambio, une por
// llave contra voting_places. Estas funciones son el puente entre las dos formas.
//
// El empate se hace sobre texto normalizado: sin tildes, en mayúsculas y con los
// espacios colapsados. Importa de verdad — comparando en crudo se pierden ~609
// afiliados cuyo puesto lleva tilde o eñe.

export interface PlaceCatalogEntry {
  key: string;
  municipality: string | null;
  name: string | null;
}

export function normalizePlaceText(value: string | null | undefined): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Llave para los puestos que NO están en el catálogo geocodificado (los de fuera de
// Barranquilla). El prefijo "X|" los deja distinguibles a simple vista de una llave
// divipol real (03-001-01-01), que es la que manda cuando existe.
export function derivedVotingPlaceKey(municipality: string | null | undefined, name: string | null | undefined): string {
  return `X|${normalizePlaceText(municipality)}|${normalizePlaceText(name)}`;
}

// Aparte de este helper, nada debería mirar el prefijo "X|" a mano — el dato
// real de qué es cada fila vive en voting_places.source (ver VotingPlace).
export function isDerivedKey(key: string): boolean {
  return key.startsWith('X|');
}

// El índice se arma una sola vez por catálogo (n.º 61): «Cruzar» busca el puesto de cada afiliado, y armarlo en cada
// búsqueda dejaba el servidor sin atender a nadie (un minuto con 287 mil afiliados y 180 puestos). Si al catálogo se
// le agregan puestos, cambia su largo y se vuelve a armar.
const indexes = new WeakMap<PlaceCatalogEntry[], { size: number; index: Map<string, string> }>();
const catalogIndex = (catalog: PlaceCatalogEntry[]) => {
  const saved = indexes.get(catalog);
  if (saved && saved.size === catalog.length) return saved.index;
  const index = new Map(catalog.map((p) => [`${normalizePlaceText(p.municipality)}|${normalizePlaceText(p.name)}`, p.key]));
  indexes.set(catalog, { size: catalog.length, index });
  return index;
};

// Llave divipol si el puesto está en el catálogo; si no, la derivada. Devuelve null
// cuando el afiliado no tiene puesto — ese no cruzó con el censo y no se le inventa nada.
export function matchPlaceKey(
  catalog: PlaceCatalogEntry[],
  municipality: string | null | undefined,
  name: string | null | undefined,
): string | null {
  if (!normalizePlaceText(name)) return null;
  const fromCatalog = catalogIndex(catalog).get(`${normalizePlaceText(municipality)}|${normalizePlaceText(name)}`);
  return fromCatalog ?? derivedVotingPlaceKey(municipality, name);
}
