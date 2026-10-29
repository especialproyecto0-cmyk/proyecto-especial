import { describe, it, expect } from 'vitest';
import { COLOMBIA_DEPARTMENTS, COLOMBIA_MUNICIPALITIES } from './colombia-municipalities.js';
import { isOfficialMunicipality, municipalityKey, municipalityValue, officialMunicipality, suggestMunicipality } from './municipalities.js';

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
