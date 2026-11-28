import { describe, expect, it } from 'vitest';
import { inTown, placeQueries } from './place-search.js';

describe('lo que se le pregunta a Google por un puesto', () => {
  it('primero la dirección con el barrio y el municipio, sin el nombre; después el nombre', () => {
    expect(
      placeQueries({ name: 'COL. MIGUEL ANGEL BUILES BLQ 1', address: 'KR 2F #50D-27 CARRIZAL BLOQUE 1', municipality: 'BARRANQUILLA' }),
    ).toEqual(['KR 2F #50D-27 CARRIZAL BLOQUE 1, BARRANQUILLA, Colombia', 'COL. MIGUEL ANGEL BUILES BLQ 1, BARRANQUILLA, Colombia']);
  });

  it('sin dirección, solo el nombre (1 búsqueda)', () => {
    expect(placeQueries({ name: 'IE SAN JOSE', address: null, municipality: 'SOLEDAD' })).toEqual(['IE SAN JOSE, SOLEDAD, Colombia']);
    expect(placeQueries({ name: 'IE SAN JOSE', address: '  ', municipality: 'SOLEDAD' })).toEqual(['IE SAN JOSE, SOLEDAD, Colombia']);
  });

  it('sin nada para buscar, ninguna búsqueda', () => {
    expect(placeQueries({ name: null, address: null, municipality: 'SOLEDAD' })).toEqual([]);
  });

  it('nunca más de 2 búsquedas, y no repite la misma', () => {
    expect(placeQueries({ name: 'CALLE 30', address: 'CALLE 30', municipality: null })).toEqual(['CALLE 30, Colombia']);
  });
});

describe('si lo que encontró Google queda en el municipio del puesto', () => {
  it('en el mismo municipio, aunque se escriba distinto', () => {
    expect(inTown(['Barranquilla', 'Atlántico'], 'BARRANQUILLA')).toBe(true);
    expect(inTown(['Cartagena', 'Bolívar'], 'CARTAGENA DE INDIAS')).toBe(true);
    expect(inTown(['Bogotá'], 'BOGOTA. D.C.')).toBe(true);
  });

  it('en otro municipio, no: así no queda en otra ciudad con una calle parecida', () => {
    expect(inTown(['Soledad', 'Atlántico'], 'BARRANQUILLA')).toBe(false);
    expect(inTown(['Malambo'], 'SOLEDAD')).toBe(false);
  });

  it('sin con qué revisarlo, vale', () => {
    expect(inTown(undefined, 'BARRANQUILLA')).toBe(true);
    expect(inTown([], 'BARRANQUILLA')).toBe(true);
    expect(inTown(['Soledad'], null)).toBe(true);
  });
});
