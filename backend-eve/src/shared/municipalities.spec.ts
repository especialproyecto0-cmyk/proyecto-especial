import { describe, it, expect } from 'vitest';
import { COLOMBIA_DEPARTMENTS, COLOMBIA_MUNICIPALITIES } from './colombia-municipalities.js';
import {
  addedMunicipalities,
  chosenMunicipality,
  isOfficialMunicipality,
  loadAddedMunicipalities,
  municipalityKey,
  municipalityValue,
  officialMunicipality,
  parseCityChoices,
  suggestMunicipality,
} from './municipalities.js';

describe('Ciudad: el nombre oficial del municipio', () => {
  it('la lista es la misma de las pantallas (frontend-eve/src/utils/colombiaCities.js)', async () => {
    const app = (await import('../../../frontend-eve/src/utils/colombiaCities.js')) as {
      allColombianCities: string[];
      colombiaDepartments: Array<{ name: string }>;
    };
    expect(COLOMBIA_MUNICIPALITIES).toEqual(app.allColombianCities);
    expect(COLOMBIA_DEPARTMENTS).toEqual(app.colombiaDepartments.map((d) => d.name));
    // Sin tildes solo se confunden CHIMA (Santander) y CHIMÁ (Córdoba): escritas tal cual, cada una es la suya
    expect(new Set(COLOMBIA_MUNICIPALITIES.map(municipalityKey)).size).toBe(COLOMBIA_MUNICIPALITIES.length - 1);
    expect(officialMunicipality('CHIMA')).toBe('CHIMA');
    expect(officialMunicipality('chimá')).toBe('CHIMÁ');
  });

  it('sin importar tildes, mayúsculas ni espacios', () => {
    expect(officialMunicipality('bogota')).toBe('BOGOTÁ');
    expect(officialMunicipality('  Medellin ')).toBe('MEDELLÍN');
    expect(officialMunicipality('cucuta')).toBe('CÚCUTA');
    expect(officialMunicipality('PUERTO   COLOMBIA')).toBe('PUERTO COLOMBIA');
    expect(officialMunicipality('Puerto Nariño')).toBe('PUERTO NARIÑO');
  });

  it('variantes comunes: distrito, abreviaturas, departamento al final y alias', () => {
    expect(officialMunicipality('Bogotá D.C.')).toBe('BOGOTÁ');
    expect(officialMunicipality('BOGOTA, D.C.')).toBe('BOGOTÁ');
    expect(officialMunicipality('Barranquilla D.E.')).toBe('BARRANQUILLA');
    expect(officialMunicipality('Barranquilla Distrito Especial Industrial y Portuario')).toBe('BARRANQUILLA');
    expect(officialMunicipality('B/QUILLA')).toBe('BARRANQUILLA');
    expect(officialMunicipality('Cartagena')).toBe('CARTAGENA DE INDIAS');
    expect(officialMunicipality('Cartagena D.T. y C.')).toBe('CARTAGENA DE INDIAS');
    expect(officialMunicipality('Pto Colombia')).toBe('PUERTO COLOMBIA');
    expect(officialMunicipality('Sta Marta')).toBe('SANTA MARTA');
    expect(officialMunicipality('Soledad, Atlántico')).toBe('SOLEDAD');
    expect(officialMunicipality('SOLEDAD ATLANTICO')).toBe('SOLEDAD');
    expect(officialMunicipality('Santa Marta (Magdalena)')).toBe('SANTA MARTA');
    expect(officialMunicipality('Santiago de Cali')).toBe('CALI');
  });

  it('lo que no es una ciudad no se reconoce', () => {
    expect(officialMunicipality('una ciudad cualquiera')).toBeUndefined();
    expect(officialMunicipality('BARANQUILLA')).toBeUndefined();
    expect(officialMunicipality('')).toBeUndefined();
    expect(officialMunicipality(null)).toBeUndefined();
    expect(isOfficialMunicipality('BOGOTÁ')).toBe(true);
    expect(isOfficialMunicipality('BOGOTA')).toBe(false);
  });

  it('lo que se guarda: el nombre oficial, o lo escrito en mayúsculas para revisarlo después', () => {
    expect(municipalityValue('barranquilla')).toBe('BARRANQUILLA');
    expect(municipalityValue('una  ciudad cualquiera')).toBe('UNA CIUDAD CUALQUIERA');
    expect(municipalityValue('   ')).toBeUndefined();
    expect(municipalityValue(undefined)).toBeUndefined();
  });

  it('sugiere la más parecida si se escribió mal', () => {
    expect(suggestMunicipality('BARANQUILLA')).toBe('BARRANQUILLA');
    expect(suggestMunicipality('baranquila')).toBe('BARRANQUILLA');
    expect(suggestMunicipality('Soleda')).toBe('SOLEDAD');
    expect(suggestMunicipality('una ciudad cualquiera')).toBeUndefined();
    expect(suggestMunicipality('xy')).toBeUndefined();
  });
});

describe('Las ciudades que agrega el Super Admin', () => {
  it('cuentan igual que las de la lista, y se pueden quitar', () => {
    expect(officialMunicipality('barrancominas nuevo')).toBeUndefined();
    loadAddedMunicipalities(['BARRANCOMINAS NUEVO']);
    expect(officialMunicipality('Barrancominas  Nuevo')).toBe('BARRANCOMINAS NUEVO');
    expect(isOfficialMunicipality('BARRANCOMINAS NUEVO')).toBe(true);
    expect(municipalityValue('barrancominas nuevo')).toBe('BARRANCOMINAS NUEVO');
    expect(suggestMunicipality('BARANCOMINAS NUEVO')).toBe('BARRANCOMINAS NUEVO');
    expect(addedMunicipalities()).toEqual(['BARRANCOMINAS NUEVO']);
    loadAddedMunicipalities([]);
    expect(officialMunicipality('barrancominas nuevo')).toBeUndefined();
    expect(addedMunicipalities()).toEqual([]);
  });
});

describe('Excel: la ciudad que se decidió antes de subir', () => {
  it('solo acepta ciudades de la lista o «sin ciudad»', () => {
    const choices = parseCityChoices(JSON.stringify({ BARANQUILLA: 'BARRANQUILLA', 'san juan x': null, OTRA: 'NO EXISTE', '': 'SOLEDAD' }));
    expect([...choices]).toEqual([
      ['BARANQUILLA', 'BARRANQUILLA'],
      ['SAN JUAN X', null],
    ]);
    expect(parseCityChoices('no es json').size).toBe(0);
    expect(parseCityChoices(undefined).size).toBe(0);
    expect(parseCityChoices('[1,2]').size).toBe(0);
  });

  it('cambia lo escrito por lo decidido; lo de la lista y lo no decidido siguen igual', () => {
    const choices = parseCityChoices({ BARANQUILLA: 'BARRANQUILLA', 'SAN JUAN X': null });
    expect(chosenMunicipality('baranquilla', choices)).toBe('BARRANQUILLA');
    expect(chosenMunicipality(' Baranquilla ', choices)).toBe('BARRANQUILLA');
    expect(chosenMunicipality('San Juan X', choices)).toBeUndefined();
    expect(chosenMunicipality('Soledad', choices)).toBe('Soledad');
    expect(chosenMunicipality('OTRA COSA', choices)).toBe('OTRA COSA');
    expect(chosenMunicipality(undefined, choices)).toBeUndefined();
  });
});

// Hallazgo n.º 168: con un texto largo armado a propósito, leer la ciudad tardaba con el cuadrado del largo
describe('ciudad muy larga', () => {
  it('no se demora y no se confunde con una ciudad', () => {
    for (const text of [`X${' D'.repeat(20_000)} 1`, `X${' DISTRITO'.repeat(4_000)} 1`]) {
      const t = performance.now();
      expect(officialMunicipality(text)).toBeUndefined();
      // Se guarda sin leer como ciudad, recortada a su tope (tanda A2, n.º 175)
      expect(municipalityValue(text)).toBe(text.slice(0, 100));
      expect(performance.now() - t).toBeLessThan(300);
    }
  });
  it('las formas de siempre se siguen leyendo', () => {
    expect(officialMunicipality('BOGOTA D.C.')).toBe('BOGOTÁ');
    expect(officialMunicipality('Bogotá, Distrito Capital')).toBe('BOGOTÁ');
  });
});
