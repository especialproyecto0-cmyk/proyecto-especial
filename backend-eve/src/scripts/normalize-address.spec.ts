import { barrioHint, normalizeAddress, streetOnly } from './normalize-address.js';

describe('normalizeAddress', () => {
  it.each([
    ['KR 31 #64-55', 'Carrera 31 64-55'],
    ['CALLE 63B N°28 87', 'Calle 63B 28-87'],
    ['CLL 57 No 30-23', 'Calle 57 30-23'],
    ['CARRERA 38 No. 74 -179', 'Carrera 38 74-179'],
    ['CL 43 No. 46-98', 'Calle 43 46-98'],
    ['CRA 27 No 47-141', 'Carrera 27 47-141'],
    ['CALLE 47 No 32 -72', 'Calle 47 32-72'],
    ['CARRERA 35 No. 51B - 37', 'Carrera 35 51B-37'],
    ['CLL 74 No 24C-30', 'Calle 74 24C-30'],
    ['DG 54 # 20-10', 'Diagonal 54 20-10'],
    ['TV 8 No 45-12', 'Transversal 8 45-12'],
    ['AV MURILLO No 43-20', 'Avenida MURILLO 43-20'],
    ['  KR  8   #  10 - 20  ', 'Carrera 8 10-20'],
    // casos reales que fallaban en divipol
    ['CL 70 B #27-36', 'Calle 70B 27-36'],
    ['KR 25-B #68-20', 'Carrera 25B 68-20'],
    ['CL 53-D- #21B-181', 'Calle 53D 21B-181'],
    ['CALE 116 No. 12 - 24', 'Calle 116 12-24'],
    ['Carera 3B No 52B 28', 'Carrera 3B 52B-28'],
    ['Cl. 46 No. 2E-11', 'Calle 46 2E-11'],
    ['KR 4A #54C-06 ESQ', 'Carrera 4A 54C-06'],
    ['CRA 21B No 39 ESQUINA', 'Carrera 21B 39'],
    ['CLL 30 No 36-28 BARRIO SAN ROQUE', 'Calle 30 36-28'],
    ['CRA 4A No 53-15 LAS AMERICAS', 'Carrera 4A 53-15'],
    ['KR 5 SUR #78B-80', 'Carrera 5 Sur 78B-80'],
    ['calle 98 N 2 sur 05', 'Calle 98 2 Sur-05'],
    ['CL 17 KR 8 ESQ', 'Calle 17 con Carrera 8'],
    ['CALLE 44 CARRERA 5B ESQUINA', 'Calle 44 con Carrera 5B'],
    // el formato con que ahora se guarda lo digitado a mano (ver shared/address-format.ts)
    ['CARRERA 7A BIS #12-04', 'Carrera 7A Bis 12-04'],
    ['CALLE 45 BIS #23-10, APTO 301', 'Calle 45 Bis 23-10'],
    ['CALLE 45B #23-10, APTO 301', 'Calle 45B 23-10'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeAddress(input)).toBe(expected);
  });

  it('leaves an address it cannot parse mostly untouched', () => {
    expect(normalizeAddress('VIA AL MAR KM 5')).toBe('VIA AL MAR KM 5');
  });
});

describe('streetOnly', () => {
  it.each([
    ['Calle 70B 27-36', 'Calle 70B'],
    ['Carrera 5 Sur 78B-80', 'Carrera 5 Sur'],
    ['Calle 17 con Carrera 8', 'Calle 17'],
    ['Avenida MURILLO 43-20', 'Avenida MURILLO'],
  ])('%s -> %s', (input, expected) => {
    expect(streetOnly(input)).toBe(expected);
  });
});

describe('barrioHint', () => {
  it('el barrio que viene después del número', () => {
    expect(barrioHint('KR 2F #50D-27 CARRIZAL BLOQUE 1')).toBe('CARRIZAL');
    expect(barrioHint('CL 45 # 23-10 B/ LAS NIEVES')).toBe('LAS NIEVES');
    expect(barrioHint('CRA 38 NO 74-179 BARRIO EL PRADO')).toBe('EL PRADO');
  });

  it('sin barrio: solo el número, una esquina o palabras de bloque y piso', () => {
    expect(barrioHint('KR 31 #64-55')).toBeNull();
    expect(barrioHint('CL 17 KR 8 ESQ')).toBeNull();
    expect(barrioHint('CL 70 B #27-36 PISO 2')).toBeNull();
    expect(barrioHint('COLEGIO SIN DIRECCION')).toBeNull();
  });
});
