import { describe, it, expect } from 'vitest';
import { ADDRESS_PARSE_MAX, cleanAddress, cleanPhone, parseAddress } from './address-format.js';
import { onlyFormatChanged } from './google-geocoding.util.js';

describe('dirección al guardar (manual, edición, Excel)', () => {
  it.each([
    // como la escribe la gente
    ['CL 45 # 23-10', 'CALLE 45 #23-10'],
    ['calle 45 no 23 10', 'CALLE 45 #23-10'],
    ['Cra. 7a bis # 12-04', 'CARRERA 7A BIS #12-04'],
    ['K 45 23 10', 'CARRERA 45 #23-10'],
    ['CALLE 45 #23-10 APTO 301', 'CALLE 45 #23-10, APTO 301'],
    ['CALLE 45 #23-10, APTO 301', 'CALLE 45 #23-10, APTO 301'],
    ['CALLE 45-23-10', 'CALLE 45 #23-10'],
    // direcciones reales de los puestos de votación (divipol)
    ['KR 31 #64-55', 'CARRERA 31 #64-55'],
    ['CALLE 63B N°28 87', 'CALLE 63B #28-87'],
    ['CLL 57 No 30-23', 'CALLE 57 #30-23'],
    ['CARRERA 38 No. 74 -179', 'CARRERA 38 #74-179'],
    ['CARRERA 35 No. 51B - 37', 'CARRERA 35 #51B-37'],
    ['DG 54 # 20-10', 'DIAGONAL 54 #20-10'],
    ['TV 8 No 45-12', 'TRANSVERSAL 8 #45-12'],
    ['AV MURILLO No 43-20', 'AVENIDA MURILLO #43-20'],
    ['  KR  8   #  10 - 20  ', 'CARRERA 8 #10-20'],
    ['CL 70 B #27-36', 'CALLE 70B #27-36'],
    ['KR 25-B #68-20', 'CARRERA 25B #68-20'],
    ['CL 53-D- #21B-181', 'CALLE 53D #21B-181'],
    ['CALE 116 No. 12 - 24', 'CALLE 116 #12-24'],
    ['Carera 3B No 52B 28', 'CARRERA 3B #52B-28'],
    ['Cl. 46 No. 2E-11', 'CALLE 46 #2E-11'],
    ['KR 4A #54C-06 ESQ', 'CARRERA 4A #54C-06, ESQ'],
    ['CLL 30 No 36-28 BARRIO SAN ROQUE', 'CALLE 30 #36-28, BARRIO SAN ROQUE'],
    ['KR 5 SUR #78B-80', 'CARRERA 5 SUR #78B-80'],
    ['calle 98 N 2 sur 05', 'CALLE 98 #2 SUR-05'],
    // sin placa: una esquina (punto 70)
    ['Calle 68 #72', 'CALLE 68 #72'],
    ['CL 68 # 72', 'CALLE 68 #72'],
    ['cl 68 # 72 apto 3', 'CALLE 68 #72, APTO 3'],
    ['CRA 21B No 39 ESQUINA', 'CARRERA 21B #39, ESQUINA'],
    ['AV MURILLO No 43', 'AVENIDA MURILLO #43'],
  ])('%s → %s', (raw, expected) => {
    expect(cleanAddress(raw)).toBe(expected);
  });

  it.each([
    ['CL 17 KR 8 ESQ', 'CL 17 KR 8 ESQ'],
    ['Calle 68', 'CALLE 68'],
    ['mz 4   lt 12', 'MZ 4 LT 12'],
    ['VIA AL MAR KM 5', 'VIA AL MAR KM 5'],
  ])('lo que no reconoce queda como venía: %s', (raw, expected) => {
    expect(cleanAddress(raw)).toBe(expected);
  });

  it('vacía: undefined (como antes)', () => {
    expect(cleanAddress('')).toBeUndefined();
    expect(cleanAddress('   ')).toBeUndefined();
    expect(cleanAddress(undefined)).toBeUndefined();
    expect(cleanAddress(null)).toBeUndefined();
  });
});

describe('celular al guardar', () => {
  it.each([
    ['300 123 4567', '3001234567'],
    ['300-123-4567', '3001234567'],
    ['+57 300 123 4567', '3001234567'],
    ['573001234567', '3001234567'],
    [3001234567, '3001234567'],
    ['3001234567 / 3109876543', '3001234567 / 3109876543'],
    ['601 345 6789', '6013456789'],
  ])('%s → %s', (raw, expected) => {
    expect(cleanPhone(raw)).toBe(expected);
  });

  it('vacío: undefined', () => {
    expect(cleanPhone('')).toBeUndefined();
    expect(cleanPhone(undefined)).toBeUndefined();
  });
});

describe('ubicación en el mapa: no se le vuelve a pagar a Google si solo cambió la forma', () => {
  it('misma dirección con otra forma: reusa', () => {
    const at = new Date();
    expect(
      onlyFormatChanged({
        geocodedAt: at,
        geocodedAddress: 'CL 45 # 23-10',
        address: 'CALLE 45 #23-10',
      }),
    ).toBe(true);
    expect(
      onlyFormatChanged({
        geocodedAt: at,
        geocodedAddress: 'KR 25-B #68-20 APTO 2',
        address: 'CARRERA 25B #68-20, APTO 2',
      }),
    ).toBe(true);
    // otra casa, o nunca ubicada: sí hay que ubicarla
    expect(
      onlyFormatChanged({
        geocodedAt: at,
        geocodedAddress: 'CL 45 # 23-10',
        address: 'CALLE 45 #23-12',
      }),
    ).toBe(false);
    expect(
      onlyFormatChanged({
        geocodedAt: null,
        geocodedAddress: null,
        address: 'CALLE 45 #23-10',
      }),
    ).toBe(false);
  });
});

// Hallazgos n.º 161 y 167: con un texto muy largo (miles de dígitos seguidos) la lectura tardaba con el cuadrado del
// largo, al guardar y cada vez que se relee
describe('dirección muy larga', () => {
  it('no se demora: se guarda sin leer, recortada a su tope (tanda A2, n.º 175)', () => {
    const text = `CALLE ${'1'.repeat(40_000)}`;
    const t = performance.now();
    expect(cleanAddress(text)).toBe(text.slice(0, ADDRESS_PARSE_MAX));
    expect(performance.now() - t).toBeLessThan(300);
  });
  it('una dirección de verdad, con complemento largo, se sigue leyendo', () => {
    const complement = 'APTO 301 TORRE 5 CONJUNTO RESIDENCIAL LOS ALMENDROS ETAPA 2 PORTERIA NORTE';
    expect(cleanAddress(`cl 45 # 23-10 ${complement}`)).toBe(`CALLE 45 #23-10, ${complement}`);
    expect(parseAddress(`CALLE 45 #23-10 ${'X'.repeat(ADDRESS_PARSE_MAX)}`)).toBeNull();
  });
});
