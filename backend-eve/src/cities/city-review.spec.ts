import { describe, it, expect } from 'vitest';
import { addedCityName, cityReview, knownCityFixes, pendingCities } from './city-review.js';

const names: Record<number, string> = { 1: 'Campaña X', 2: 'Campaña Y' };

describe('Super Admin › Ciudades por revisar', () => {
  it('solo las que no son de la lista, sumando todas las campañas, de la más usada a la menos', async () => {
    const { items, total, known } = await cityReview(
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
    expect(total).toBe(3);
    expect(known).toEqual({ cities: 1, people: 12, examples: [{ value: 'BOGOTA', suggestion: 'BOGOTÁ' }] });
  });

  it('con decenas de miles inventadas: muestra las de más personas, cuenta todas y no frena el servidor (n.º 171)', async () => {
    const usage = Array.from({ length: 60_000 }, (_, i) => ({ campaignId: 1 + (i % 2), value: `CIUDAD INVENTADA ${i}`, people: 1 }));
    usage.push({ campaignId: 1, value: 'BARANQUILLA', people: 50 }, { campaignId: 2, value: 'Cartagena', people: 9 });
    // Mientras revisa, el servidor sigue atendiendo: un temporizador alcanza a correr antes de que termine
    let served = false;
    setTimeout(() => (served = true), 0);
    const started = Date.now();
    const review = await cityReview(usage, (id) => names[id]);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(served).toBe(true);
    expect(review.total).toBe(60_002);
    expect(review.items).toHaveLength(500);
    expect(review.items[0]).toMatchObject({ value: 'BARANQUILLA', suggestion: 'BARRANQUILLA', known: false });
    expect(review.items[1]).toMatchObject({ value: 'Cartagena', suggestion: 'CARTAGENA DE INDIAS', known: true });
    expect(review.known).toEqual({ cities: 1, people: 9, examples: [{ value: 'Cartagena', suggestion: 'CARTAGENA DE INDIAS' }] });
    // El número de la pestaña y «Corregirlas todas» cuentan todas, sin buscar sugerencias
    expect(pendingCities(usage.map((u) => u.value))).toBe(60_002);
    expect(await knownCityFixes(['BOGOTA', 'BOGOTÁ', 'NO EXISTE', 'BOGOTA'])).toEqual(new Map([['BOGOTA', 'BOGOTÁ']]));
  });

  it('el nombre de una ciudad nueva: en mayúscula, con sus tildes, sin espacios de más', () => {
    expect(addedCityName('  San José   del Norte ')).toBe('SAN JOSÉ DEL NORTE');
    expect(addedCityName(null)).toBe('');
  });
});
