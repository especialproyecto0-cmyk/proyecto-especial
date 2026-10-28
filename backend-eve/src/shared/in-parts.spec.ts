import { describe, it, expect } from 'vitest';
import { findInParts, inParts, PART_SIZE, sumInParts } from './in-parts.js';

describe('Listas largas por partes (tope de 65.535 datos por consulta)', () => {
  it('parte la lista en pedazos del tamaño pedido, sin perder ni repetir', () => {
    const list = Array.from({ length: 25_001 }, (_, i) => i);
    const parts = inParts(list);
    expect(parts.map((p) => p.length)).toEqual([PART_SIZE, PART_SIZE, 5_001]);
    expect(parts.flat()).toEqual(list);
    expect(inParts([])).toEqual([]);
    expect(inParts([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });

  it('una lista de más de 65.535 nunca manda más de PART_SIZE por consulta', async () => {
    const list = Array.from({ length: 70_000 }, (_, i) => String(i));
    const sizes: number[] = [];
    const found = await findInParts(list, async (part) => {
      sizes.push(part.length);
      return part.filter((c) => Number(c) % 7 === 0);
    });
    expect(Math.max(...sizes)).toBeLessThanOrEqual(PART_SIZE);
    expect(found).toHaveLength(10_000);
    expect(await sumInParts(list, async (part) => part.length)).toBe(70_000);
    expect(await sumInParts(list, async () => null)).toBe(0);
  });
});
