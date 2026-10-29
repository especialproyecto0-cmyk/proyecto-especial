import { describe, it, expect } from 'vitest';
import { addedCityName, cityReview } from './city-review.js';

const names: Record<number, string> = { 1: 'Campaña X', 2: 'Campaña Y' };

describe('Super Admin › Ciudades por revisar', () => {
  it('solo las que no son de la lista, sumando todas las campañas, de la más usada a la menos', () => {
    const items = cityReview(
      [
        { campaignId: 1, value: 'BARRANQUILLA', people: 900 },
        { campaignId: 1, value: 'BARANQUILLA', people: 30 },
        { campaignId: 2, value: 'BARANQUILLA', people: 7 },
        { campaignId: 2, value: 'BOGOTA', people: 12 },
        { campaignId: 1, value: 'UNA CIUDAD CUALQUIERA', people: 1 },
      ],
      (id) => names[id],
    );
    expect(items).toEqual([
      {
        value: 'BARANQUILLA',
        people: 37,
        campaigns: [
          { id: 1, name: 'Campaña X', people: 30 },
          { id: 2, name: 'Campaña Y', people: 7 },
        ],
        suggestion: 'BARRANQUILLA',
        known: false,
      },
      { value: 'BOGOTA', people: 12, campaigns: [{ id: 2, name: 'Campaña Y', people: 12 }], suggestion: 'BOGOTÁ', known: true },
      { value: 'UNA CIUDAD CUALQUIERA', people: 1, campaigns: [{ id: 1, name: 'Campaña X', people: 1 }], suggestion: null, known: false },
    ]);
  });

  it('el nombre de una ciudad nueva: en mayúscula, con sus tildes, sin espacios de más', () => {
    expect(addedCityName('  San José   del Norte ')).toBe('SAN JOSÉ DEL NORTE');
    expect(addedCityName(null)).toBe('');
  });
});
