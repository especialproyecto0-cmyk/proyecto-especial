import { describe, it, expect } from 'vitest';
import { normalizePlaceText, derivedVotingPlaceKey, matchPlaceKey, isDerivedKey } from './place-match.js';

describe('normalizePlaceText', () => {
  it('pasa a mayúsculas y recorta', () => {
    expect(normalizePlaceText('  Colegio Bolívar ')).toBe('COLEGIO BOLIVAR');
  });

  it('quita tildes — es lo que separa a los 609 afiliados que no empataban en SQL crudo', () => {
    expect(normalizePlaceText('I.E.D. NUESTRA SEÑORA DEL ROSARIO')).toBe('I.E.D. NUESTRA SENORA DEL ROSARIO');
    expect(normalizePlaceText('INSTITUCIÓN ANDRÉS BELLO')).toBe('INSTITUCION ANDRES BELLO');
  });

  it('colapsa espacios repetidos', () => {
    expect(normalizePlaceText('I E D   NUESTRA    SEÑORA')).toBe('I E D NUESTRA SENORA');
  });

  it('trata null y undefined como cadena vacía', () => {
    expect(normalizePlaceText(null)).toBe('');
    expect(normalizePlaceText(undefined)).toBe('');
  });
});

describe('derivedVotingPlaceKey', () => {
  it('arma una llave estable a partir de municipio y nombre', () => {
    expect(derivedVotingPlaceKey('Galapa', 'IE Megacolegio Mundo Feliz')).toBe('X|GALAPA|IE MEGACOLEGIO MUNDO FELIZ');
  });

  it('da la MISMA llave aunque cambien tildes, mayúsculas o espacios', () => {
    expect(derivedVotingPlaceKey('BARRANQUILLA', 'Colegio Bolívar')).toBe(
      derivedVotingPlaceKey('  barranquilla ', 'COLEGIO   BOLIVAR'),
    );
  });

  it('se distingue de una llave divipol real por el prefijo X|', () => {
    expect(derivedVotingPlaceKey('SOLEDAD', 'X').startsWith('X|')).toBe(true);
  });
});

describe('matchPlaceKey', () => {
  const catalogo = [
    { key: '03-001-01-01', municipality: 'BARRANQUILLA', name: 'INS.DIS.DESAR.INT.NVA GRANADA' },
    { key: '03-001-30-05', municipality: 'BARRANQUILLA', name: 'I E D NUESTRA SEÑORA DEL ROSARIO' },
  ];

  it('devuelve la llave divipol cuando el puesto está en el catálogo', () => {
    expect(matchPlaceKey(catalogo, 'Barranquilla', 'ins.dis.desar.int.nva granada')).toBe('03-001-01-01');
  });

  it('empata aunque el afiliado traiga el nombre con tilde y el catálogo sin ella', () => {
    expect(matchPlaceKey(catalogo, 'BARRANQUILLA', 'I E D NUESTRA SENORA DEL ROSARIO')).toBe('03-001-30-05');
  });

  it('cae a la llave derivada cuando el puesto no está en el catálogo', () => {
    expect(matchPlaceKey(catalogo, 'GALAPA', 'IE MUNDO FELIZ')).toBe('X|GALAPA|IE MUNDO FELIZ');
  });

  it('no inventa llave si no hay nombre de puesto', () => {
    expect(matchPlaceKey(catalogo, 'BARRANQUILLA', null)).toBeNull();
  });

  // n.º 61: «Cruzar» lo llama una vez por afiliado. Antes armaba el índice de todo el catálogo en cada llamada
  // (con 287 mil afiliados y 180 puestos, un minuto con el servidor sin atender a nadie).
  it('con un catálogo grande y muchos afiliados, arma el índice una sola vez', () => {
    const grande = Array.from({ length: 600 }, (_, i) => ({ key: `k${i}`, municipality: 'BARRANQUILLA', name: `INSTITUCIÓN NÚMERO ${i}` }));
    const desde = Date.now();
    let encontrados = 0;
    for (let i = 0; i < 20_000; i++) if (matchPlaceKey(grande, 'Barranquilla', `institucion numero ${i % 600}`) === `k${i % 600}`) encontrados++;
    expect(encontrados).toBe(20_000);
    expect(Date.now() - desde).toBeLessThan(2_000);
  });

  it('si al catálogo se le agrega un puesto después, también lo encuentra', () => {
    const lista = [...catalogo];
    expect(matchPlaceKey(lista, 'GALAPA', 'IE MUNDO FELIZ')).toBe('X|GALAPA|IE MUNDO FELIZ');
    lista.push({ key: '08-296-01-01', municipality: 'GALAPA', name: 'IE MUNDO FELIZ' });
    expect(matchPlaceKey(lista, 'GALAPA', 'IE MUNDO FELIZ')).toBe('08-296-01-01');
  });
});

describe('isDerivedKey', () => {
  it('reconoce una llave derivada por su prefijo', () => {
    expect(isDerivedKey('X|GALAPA|IE MUNDO FELIZ')).toBe(true);
  });

  it('no confunde una llave divipol real', () => {
    expect(isDerivedKey('03-001-01-01')).toBe(false);
  });
});
