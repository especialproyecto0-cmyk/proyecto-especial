import { describe, it, expect, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import {
  clearLegacyPhotoPaths,
  countLegacyPhotoPaths,
} from './legacy-photo-paths.js';
import { isS3Key } from './photo-storage.js';

// Un manager de mentira: el conteo devuelve lo que se le diga y anota el resto
function fakeManager(counts: {
  affiliates: number;
  visits: number;
  rounds: number;
}) {
  const writes: string[] = [];
  const count = vi.fn(async () => [
    {
      affiliates: String(counts.affiliates),
      visits: String(counts.visits),
      rounds: String(counts.rounds),
    },
  ]);
  const manager = {
    query: count,
    transaction: vi.fn(async (fn: (t: unknown) => Promise<void>) =>
      fn({
        query: async (sql: string) =>
          void writes.push(sql.replace(/\s+/g, ' ')),
      }),
    ),
  };
  return {
    manager: manager as unknown as EntityManager,
    writes,
    transaction: manager.transaction,
  };
}

describe('rutas de fotos de Cloudinary en la base (paso a Amazon)', () => {
  it('cuenta las que no son de Amazon, por tipo', async () => {
    const { manager } = fakeManager({ affiliates: 2, visits: 1, rounds: 3 });
    expect(await countLegacyPhotoPaths(manager)).toEqual({
      affiliates: 2,
      visits: 1,
      rounds: 3,
    });
  });

  it('si no queda ninguna, no toca nada (ni las decisiones de Revisión de Fotos)', async () => {
    const { manager, writes, transaction } = fakeManager({
      affiliates: 0,
      visits: 0,
      rounds: 0,
    });
    expect(await clearLegacyPhotoPaths(manager)).toEqual({
      affiliates: 0,
      visits: 0,
      rounds: 0,
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('si quedan, las borra todas de una (afiliados, visitas, rondas y sus revisiones)', async () => {
    const { manager, writes, transaction } = fakeManager({
      affiliates: 2,
      visits: 1,
      rounds: 1,
    });
    expect(await clearLegacyPhotoPaths(manager)).toEqual({
      affiliates: 2,
      visits: 1,
      rounds: 1,
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(writes).toHaveLength(5);
    expect(writes[0]).toMatch(
      /^UPDATE affiliates SET "photoPath" = NULL, "photoStatus" = 'pending'/,
    );
    expect(writes[1]).toMatch(/^DELETE FROM affiliate_photo_reviews/);
    expect(writes[2]).toMatch(
      /^UPDATE pedagogy_notes SET "leaderPhotoPath" = NULL/,
    );
    expect(writes[3]).toMatch(
      /^UPDATE pedagogy_notes SET "housePhotoPath" = NULL/,
    );
    expect(writes[4]).toMatch(/^DELETE FROM affiliate_pedagogy_photos/);
    // Las de Amazon se quedan: todas las condiciones excluyen c<campaña>/…
    for (const sql of writes) expect(sql).toContain("'^c[0-9]+/'");
  });

  it('qué cuenta como foto de Amazon', () => {
    expect(isS3Key('c1/afiliados/100.jpg')).toBe(true);
    expect(isS3Key('c12/pedagogia-afiliados/ronda-3/100.jpg')).toBe(true);
    for (const old of [
      'eve-afiliados/100',
      'eve-afiliados-c2/100',
      'https://res.cloudinary.com/x/image/upload/v1/eve-afiliados/100.jpg',
      'c/afiliados/1.jpg',
      '',
    ])
      expect(isS3Key(old)).toBe(false);
  });
});
