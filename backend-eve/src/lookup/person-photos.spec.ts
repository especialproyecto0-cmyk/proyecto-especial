import { describe, it, expect } from 'vitest';
import { buildPersonPhotos, PersonPhotoRows } from './person-photos.js';

const sign = (path: string, uploadedAt?: string | Date) => `signed:${path}${uploadedAt ? `@${String(uploadedAt)}` : ''}`;
const rows = (): PersonPhotoRows => ({
  affiliate: { photoPath: 'eve-afiliados/100', photoStatus: 'approved', uploadedAt: '2026-10-01' },
  notes: [
    { id: 7, createdAt: '2026-10-03', status: 'flagged', leaderPhotoPath: 'eve-pedagogia/7-l', housePhotoPath: 'eve-pedagogia/7-h', pedagogoName: 'PEDRO' },
    { id: 5, createdAt: '2026-09-20', status: 'ok', leaderPhotoPath: null, housePhotoPath: 'eve-pedagogia/5-h', pedagogoName: 'MARTA' },
  ],
  rounds: [{ id: 3, photoPath: 'eve-pedagogia-afiliados/3', uploadedAt: '2026-09-15', roundName: 'RONDA 1', pedagogoName: 'LUIS' }],
});

describe('fotos de una persona para la ficha', () => {
  it('el Admin ve todas, en orden: la del afiliado, las visitas y las rondas', () => {
    const photos = buildPersonPhotos(rows(), sign, true);
    expect(photos.map((p) => [p.kind, p.url])).toEqual([
      ['affiliate', 'signed:eve-afiliados/100'],
      ['leaderVisit', 'signed:eve-pedagogia/7-l'],
      ['house', 'signed:eve-pedagogia/7-h'],
      ['house', 'signed:eve-pedagogia/5-h'],
      // la de ronda va con cuándo se subió (versión de la URL: una foto reemplazada no sale vieja)
      ['affiliateRound', 'signed:eve-pedagogia-afiliados/3@2026-09-15'],
    ]);
    expect(photos[1]).toMatchObject({ pedagogoName: 'PEDRO', status: 'flagged', date: '2026-10-03' });
    expect(photos[4]).toMatchObject({ roundName: 'RONDA 1', pedagogoName: 'LUIS' });
    expect(new Set(photos.map((p) => p.key)).size).toBe(5);
  });

  it('Supervisor y Visor no ven la foto del afiliado (solo las de pedagogía)', () => {
    const photos = buildPersonPhotos(rows(), sign, false);
    expect(photos.some((p) => p.kind === 'affiliate')).toBe(false);
    expect(photos.length).toBe(4);
  });

  it('sin fotos, lista vacía', () => {
    expect(buildPersonPhotos({ affiliate: { photoPath: null, photoStatus: null, uploadedAt: null }, notes: [], rounds: [] }, sign, true)).toEqual([]);
    expect(buildPersonPhotos({ affiliate: null, notes: [], rounds: [] }, sign, true)).toEqual([]);
  });
});
