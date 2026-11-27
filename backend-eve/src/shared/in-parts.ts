import type { DataSource } from 'typeorm';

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

// Filas por cada parte al leer una consulta grande
export const READ_PART = 5_000;

// Una consulta grande, leída de a partes (punto 58): un cursor de Postgres dentro de una
// transacción de solo lectura. La memoria no crece con lo que devuelve la consulta, y si
// quien la pidió deja de leer (se canceló la descarga), el cursor se cierra y la conexión
// vuelve a quedar libre.
// whole: se va a leer todo (un Excel): que la base planee para el total y no para dar rápido las
// primeras filas (con un cursor, Postgres a veces escoge un plan que es lento leído entero).
export async function* readInParts<T>(
  dataSource: DataSource,
  sql: string,
  params: unknown[] = [],
  size = READ_PART,
  { whole = false }: { whole?: boolean } = {},
): AsyncGenerator<T[]> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    await runner.query('BEGIN READ ONLY');
    if (whole) await runner.query('SET LOCAL cursor_tuple_fraction = 1');
    await runner.query(`DECLARE eve_parts NO SCROLL CURSOR FOR ${sql}`, params);
    for (;;) {
      const rows: T[] = await runner.query(`FETCH ${Math.max(1, Math.floor(size))} FROM eve_parts`);
      if (rows.length) yield rows;
      if (rows.length < size) break;
    }
  } finally {
    await runner.query('ROLLBACK').catch(() => undefined);
    await runner.release();
  }
}
