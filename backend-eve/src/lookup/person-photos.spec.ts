import { describe, it, expect } from 'vitest';
import { buildPersonPhotos, PersonPhotoRows } from './person-photos.js';

// Firma de prueba: solo las fotos de Amazon (c<campaña>/...) tienen dirección
const sign = (path: string, uploadedAt?: string | Date | null) =>
  /^c\d+\//.test(path) ? `signed:${path}@${String(uploadedAt)}` : null;
const thumb = (path: string) => `thumb:${path}`;
const rows = (): PersonPhotoRows => ({
  affiliate: {
    photoPath: 'c1/afiliados/100.jpg',
    photoStatus: 'approved',
    uploadedAt: '2026-10-01',
  },
  notes: [
    {
      id: 7,
      createdAt: '2026-10-03',
      status: 'flagged',
      leaderPhotoPath: 'c1/pedagogia-lideres/100/2026-10-03_visita-7_lider.jpg',
      housePhotoPath: 'c1/pedagogia-lideres/100/2026-10-03_visita-7_casa.jpg',
      pedagogoName: 'PEDRO',
    },
    {
      id: 5,
      createdAt: '2026-09-20',
      status: 'ok',
      leaderPhotoPath: null,
      housePhotoPath: 'c1/pedagogia-lideres/100/2026-09-20_visita-5_casa.jpg',
      pedagogoName: 'MARTA',
    },
  ],
  rounds: [
    {
      id: 3,
      photoPath: 'c1/pedagogia-afiliados/ronda-3/100.jpg',
      uploadedAt: '2026-09-15',
      roundName: 'RONDA 1',
      pedagogoName: 'LUIS',
    },
  ],
});

describe('fotos de una persona para la ficha', () => {
  it('el Admin ve todas, en orden: la del afiliado, las visitas y las rondas', () => {
    const photos = buildPersonPhotos(rows(), sign, true);
    expect(photos.map((p) => [p.kind, p.url])).toEqual([
      ['affiliate', 'signed:c1/afiliados/100.jpg@2026-10-01'],
      [
        'leaderVisit',
        'signed:c1/pedagogia-lideres/100/2026-10-03_visita-7_lider.jpg@2026-10-03',
      ],
      [
        'house',
        'signed:c1/pedagogia-lideres/100/2026-10-03_visita-7_casa.jpg@2026-10-03',
      ],
      [
        'house',
        'signed:c1/pedagogia-lideres/100/2026-09-20_visita-5_casa.jpg@2026-09-20',
      ],
      // cada una va con cuándo se subió (la dirección cambia si se reemplaza: no sale la vieja)
      [
        'affiliateRound',
        'signed:c1/pedagogia-afiliados/ronda-3/100.jpg@2026-09-15',
      ],
    ]);
    expect(photos[1]).toMatchObject({
      pedagogoName: 'PEDRO',
      status: 'flagged',
      date: '2026-10-03',
    });
    expect(photos[4]).toMatchObject({
      roundName: 'RONDA 1',
      pedagogoName: 'LUIS',
    });
    expect(new Set(photos.map((p) => p.key)).size).toBe(5);
  });

  it('Supervisor y Visor no ven la foto del afiliado (solo las de pedagogía)', () => {
    const photos = buildPersonPhotos(rows(), sign, false);
    expect(photos.some((p) => p.kind === 'affiliate')).toBe(false);
    expect(photos.length).toBe(4);
  });

  it('sin fotos, lista vacía', () => {
    expect(
      buildPersonPhotos(
        {
          affiliate: { photoPath: null, photoStatus: null, uploadedAt: null },
          notes: [],
          rounds: [],
        },
        sign,
        true,
      ),
    ).toEqual([]);
    expect(
      buildPersonPhotos({ affiliate: null, notes: [], rounds: [] }, sign, true),
    ).toEqual([]);
  });

  it('trae la miniatura de cada una para la grilla', () => {
    const photos = buildPersonPhotos(rows(), sign, true, thumb);
    expect(photos[0].thumbUrl).toBe('thumb:c1/afiliados/100.jpg');
    expect(buildPersonPhotos(rows(), sign, true)[0].thumbUrl).toBeNull();
  });

  it('una foto vieja que no está en Amazon no se muestra', () => {
    const r = rows();
    r.affiliate = {
      photoPath: 'eve-afiliados/100',
      photoStatus: 'approved',
      uploadedAt: '2026-10-01',
    };
    r.rounds = [];
    const photos = buildPersonPhotos(r, sign, true);
    expect(photos.map((p) => p.kind)).toEqual([
      'leaderVisit',
      'house',
      'house',
    ]);
  });
});

describe('la foto de registro en la ficha', () => {
  it('va primero (la que tomó el coordinador al digitarlo), y la ve también quien no ve la del volante', () => {
    const withRegistry = { ...rows(), registry: [{ id: 41, photoPath: 'c1/planillas/registro-41.jpg', photoAt: '2026-10-30', byName: 'ADRIANA RAMOS' }] };
    const photos = buildPersonPhotos(withRegistry, sign, false, thumb);
    expect(photos[0]).toMatchObject({
      key: 'registry-41',
      kind: 'registry',
      url: 'signed:c1/planillas/registro-41.jpg@2026-10-30',
      thumbUrl: 'thumb:c1/planillas/registro-41.jpg',
      pedagogoName: 'ADRIANA RAMOS',
    });
    expect(photos.some((p) => p.kind === 'affiliate')).toBe(false);
  });
});
