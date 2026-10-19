import { describe, it, expect, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import {
  INITIAL_NEIGHBORHOODS,
  neighborhoodKey,
  neighborhoodName,
} from './neighborhood-names.js';
import {
  loadNeighborhoodRegistry,
  neighborhoodValue,
  onNewNeighborhood,
  removeRegistryName,
  setRegistryName,
  type NewNeighborhood,
} from './neighborhood-registry.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

describe('cómo se escribe un barrio', () => {
  it('en mayúscula, sin tildes y sin espacios de más; la Ñ se queda', () => {
    expect(neighborhoodName('  el  Hipódromo ')).toBe('EL HIPODROMO');
    expect(neighborhoodName('Villa María')).toBe('VILLA MARIA');
    expect(neighborhoodName('la cañada')).toBe('LA CAÑADA');
    expect(neighborhoodName('   ')).toBeUndefined();
    expect(neighborhoodName(null)).toBeUndefined();
    expect(neighborhoodName('x'.repeat(200))).toHaveLength(80);
  });

  it('para comparar: sin signos, y la Ñ como N', () => {
    expect(neighborhoodKey('El Hipódromo.')).toBe(
      neighborhoodKey('el  hipodromo'),
    );
    expect(neighborhoodKey('7 de Agosto')).toBe('7 DE AGOSTO');
    expect(neighborhoodKey('La Cañada')).toBe('LA CANADA');
    expect(neighborhoodKey('Los Ángeles - II')).toBe('LOS ANGELES II');
    expect(neighborhoodKey('...')).toBe('');
  });

  it('la lista inicial: 121, ya sin tildes y sin repetidos', () => {
    expect(INITIAL_NEIGHBORHOODS).toHaveLength(121);
    expect(INITIAL_NEIGHBORHOODS.every((n) => neighborhoodName(n) === n)).toBe(
      true,
    );
    expect(new Set(INITIAL_NEIGHBORHOODS.map(neighborhoodKey)).size).toBe(121);
    expect(INITIAL_NEIGHBORHOODS).toContain('CIUDAD BOLIVAR');
  });
});

describe('al guardar un barrio', () => {
  const added: NewNeighborhood[] = [];
  beforeEach(() => {
    added.length = 0;
    loadNeighborhoodRegistry([
      { key: 'EL HIPODROMO', name: 'EL HIPODROMO' },
      { key: 'HIPODROMO', name: 'EL HIPODROMO' }, // un alias
      { key: '20 DE JULIO', name: '20 DE JULIO' },
    ]);
    onNewNeighborhood((e) => added.push(e));
  });

  it('el de la lista, como está en la lista', () => {
    expect(neighborhoodValue('el hipódromo')).toBe('EL HIPODROMO');
    expect(neighborhoodValue(' 20 de julio ')).toBe('20 DE JULIO');
    expect(added).toHaveLength(0);
  });

  it('un nombre que se unió a otro se corrige solo', () => {
    expect(neighborhoodValue('Hipodromo')).toBe('EL HIPODROMO');
    expect(added).toHaveLength(0);
  });

  it('uno nuevo se guarda igual y queda anotado una vez, con la campaña y quién', () => {
    const store = {
      campaignId: 3,
      dataSource: {} as DataSource,
      user: { username: 'dig.ana', role: 'digitador' },
    };
    tenantStorage.run(store, () => {
      expect(neighborhoodValue('la pradera')).toBe('LA PRADERA');
      expect(neighborhoodValue('LA  PRADERA', 'excel')).toBe('LA PRADERA');
    });
    expect(added).toEqual([
      {
        name: 'LA PRADERA',
        key: 'LA PRADERA',
        source: 'form',
        campaignId: 3,
        username: 'dig.ana',
        role: 'digitador',
      },
    ]);
  });

  it('vacío o solo signos: sin barrio', () => {
    expect(neighborhoodValue('')).toBeUndefined();
    expect(neighborhoodValue(' - ')).toBeUndefined();
    expect(added).toHaveLength(0);
  });

  it('los cambios del Super Admin se ven de una', () => {
    setRegistryName('LA PRADRA', 'LA PRADERA');
    expect(neighborhoodValue('La Pradra')).toBe('LA PRADERA');
    removeRegistryName('20 DE JULIO');
    expect(neighborhoodValue('20 de julio')).toBe('20 DE JULIO');
    expect(added.map((e) => e.name)).toEqual(['20 DE JULIO']);
  });
});
