import { describe, expect, it } from 'vitest';
import { dropForeignPhotos, foreignPhotoWhere } from './foreign-photos.js';

// Hallazgo n.º 4: al restaurar, una campaña no se queda con caminos de fotos de otra
type Column = { t: string; c: string; nullable: boolean; siblings: string[] };

function fakeQr(columns: Column[], changedPerQuery = 1) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  return {
    calls,
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes('information_schema.columns')) return columns;
      return [{ n: changedPerQuery }];
    },
  };
}

describe('Restaurar: solo fotos de la misma campaña', () => {
  it('el camino es de una campaña (c<número>/) pero no de esta', () => {
    const where = foreignPhotoWhere('photoPath');
    expect(where).toContain(`"photoPath" ~ '^c[0-9]+/'`);
    expect(where).toContain(`left("photoPath", length($1)) <> $1`);
  });

  it('busca las columnas de fotos de la campaña que se restaura (las que terminan en photoPath)', async () => {
    const qr = fakeQr([]);
    expect(await dropForeignPhotos(qr, 'campaign_3', 3)).toBe(0);
    expect(qr.calls[0].params).toEqual(['campaign_3']);
    expect(qr.calls[0].sql).toContain(`column_name ~* 'photopath$'`);
  });

  it('el afiliado y la persona vuelven sin foto (y sin lo que va con ella); las filas que son solo una foto se borran', async () => {
    const qr = fakeQr([
      { t: 'affiliates', c: 'photoPath', nullable: true, siblings: ['photoPath', 'photoStatus', 'uploadedAt', 'reviewedAt', 'reviewedByCedula'] },
      { t: 'persons', c: 'photoPath', nullable: true, siblings: ['photoPath', 'photoAt', 'photoByName'] },
      { t: 'pedagogy_notes', c: 'leaderPhotoPath', nullable: true, siblings: ['leaderPhotoPath', 'housePhotoPath'] },
      { t: 'meeting_photos', c: 'photoPath', nullable: false, siblings: ['photoPath'] },
    ]);
    expect(await dropForeignPhotos(qr, 'campaign_3', 3)).toBe(4);
    const [, affiliates, persons, notes, meetings] = qr.calls;
    expect(affiliates.sql).toContain(`UPDATE "campaign_3"."affiliates" SET "photoPath" = NULL, "photoStatus" = 'pending', "uploadedAt" = NULL`);
    expect(affiliates.params).toEqual(['c3/']);
    // Solo las columnas que existen hoy
    expect(persons.sql).toContain(`SET "photoPath" = NULL, "photoAt" = NULL, "photoByName" = NULL WHERE`);
    expect(persons.sql).not.toContain('photoByRole');
    expect(notes.sql).toContain(`SET "leaderPhotoPath" = NULL WHERE`);
    expect(meetings.sql).toContain(`DELETE FROM "campaign_3"."meeting_photos" WHERE`);
    for (const call of qr.calls.slice(1)) expect(call.sql).toMatch(/^WITH x AS \(.* RETURNING 1\) SELECT count\(\*\)::int AS n FROM x$/s);
  });
});
