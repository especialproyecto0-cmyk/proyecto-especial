// Postgres acepta como máximo 65.535 datos en una consulta: cada valor de un
// In(...) cuenta uno, y al guardar varias filas, cada columna de cada fila.
// Pasado eso, la consulta entera falla. Las listas que pueden crecer sin tope
// (las cédulas de toda una campaña o de un archivo subido) se mandan por partes.
export const PART_SIZE = 10_000;

// Filas por cada INSERT/upsert de varias filas (hasta ~30 columnas por fila)
export const ROWS_PER_INSERT = 2_000;

// [1…25.000] → [1…10.000], [10.001…20.000], [20.001…25.000]
export function inParts<T>(items: readonly T[], size = PART_SIZE): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size));
  return parts;
}

// La misma consulta con cada parte de la lista, y todo lo que devuelve junto
export async function findInParts<T, R>(items: readonly T[], query: (part: T[]) => Promise<R[]>, size = PART_SIZE): Promise<R[]> {
  const found: R[] = [];
  for (const part of inParts(items, size)) for (const row of await query(part)) found.push(row);
  return found;
}

// Para contar, borrar o actualizar por partes: la suma de lo que dé cada una
export async function sumInParts<T>(items: readonly T[], query: (part: T[]) => Promise<number | null | undefined>, size = PART_SIZE): Promise<number> {
  let total = 0;
  for (const part of inParts(items, size)) total += (await query(part)) ?? 0;
  return total;
}
