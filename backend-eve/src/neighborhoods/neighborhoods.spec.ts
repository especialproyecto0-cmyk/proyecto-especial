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
// Arriba y no dentro de la prueba: cargarlo tarda (1–2 s) y dentro de la
// prueba se comía su límite de 5 s cuando la máquina estaba ocupada
import { NeighborhoodsService } from './neighborhoods.service.js';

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

describe('«Cargar una lista» (Super Admin)', () => {
  async function plan(names: unknown) {
    const rows = [
      { id: 1, key: 'EL HIPODROMO', name: 'EL HIPODROMO', status: 'ok', aliasOf: null },
      { id: 2, key: 'HIPODROMO', name: 'HIPODROMO', status: 'alias', aliasOf: 1 },
      { id: 3, key: 'LA PRADERA', name: 'LA PRADERA', status: 'ok', aliasOf: null },
      { id: 4, key: 'NUEVO X', name: 'NUEVO X', status: 'new', aliasOf: null },
      { id: 5, key: 'VIEJO', name: 'VIEJO', status: 'ok', aliasOf: null },
      { id: 6, key: 'SIN NADIE', name: 'SIN NADIE', status: 'ok', aliasOf: null },
    ];
    const repo = { find: async () => rows };
    const main = {
      query: async () => [
        { key: 'EL HIPODROMO', n: 10 },
        { key: 'HIPODROMO', n: 2 },
        { key: 'VIEJO', n: 5 },
      ],
    } as unknown as DataSource;
    const tenancy = { listCampaigns: () => [{ id: 1, name: 'Campaña X' }] };
    const service = new NeighborhoodsService(repo as never, main, tenancy as never, {} as never);
    return service.replacePlan(names);
  }

  it('dice cuántos quedan, cuáles se agregan y cuáles se quitan (con cuántas personas), sin cambiar nada', async () => {
    expect(await plan(['el hipódromo', 'La Pradera', 'Nuevo X', 'Hipodromo', 'Barrio Nuevo', 'la pradera', ''])).toEqual({
      total: 5,
      keep: 3,
      // Una corrección que viene en el archivo queda como barrio aparte
      add: ['HIPODROMO', 'BARRIO NUEVO'],
      remove: [
        { id: 5, name: 'VIEJO', people: 5 },
        { id: 6, name: 'SIN NADIE', people: 0 },
      ],
    });
  });

  it('un archivo sin barrios, o demasiado grande, no sirve', async () => {
    await expect(plan([])).rejects.toThrow('El archivo no trae barrios');
    await expect(plan(['', '  '])).rejects.toThrow('El archivo no trae barrios');
    await expect(plan(Array.from({ length: 20001 }, (_, i) => `B ${i}`))).rejects.toThrow('máximo 20.000');
  });
});
