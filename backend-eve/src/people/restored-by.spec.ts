import { describe, expect, it } from 'vitest';
import { getMetadataArgsStorage } from 'typeorm';
import { Person } from './person.entity.js';

// Hallazgos n.º 84 y 119: en lo restaurado antes del 27 nov, «restaurado por» guarda el usuario del Super Admin, y la
// búsqueda y las listas de líderes, coordinadores y afiliados lo devolvían tal cual (la ficha sí lo tapa)
describe('«restaurado por» de una persona', () => {
  it('no se lee de la base en ninguna respuesta (no sale ni en listas ni en la búsqueda)', () => {
    const column = getMetadataArgsStorage().columns.find(
      (c) => c.target === Person && c.propertyName === 'restoredBy',
    );
    expect(column?.options.select).toBe(false);
  });
});
