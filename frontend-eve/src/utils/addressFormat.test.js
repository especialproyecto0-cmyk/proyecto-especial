import { describe, it, expect } from 'vitest'
import {
  addressProblem,
  addressText,
  cellphoneProblem,
  cleanPhone,
  EMPTY_PARTS,
  formatAddress,
  normalizePiece,
  parseAddress,
  partsFromText,
} from './addressFormat.js'

const fmt = (raw) => {
  const p = parseAddress(raw)
  return p ? formatAddress(p) : null
}

describe('dirección: de como la escribe la gente al formato único', () => {
  it.each([
    ['CL 45 # 23-10', 'CALLE 45 #23-10'],
    ['calle 45 no 23 10', 'CALLE 45 #23-10'],
    ['Cll 45 N° 23 - 10', 'CALLE 45 #23-10'],
    ['CALLE 45 #23-10', 'CALLE 45 #23-10'],
    ['KR 31 #64-55', 'CARRERA 31 #64-55'],
    ['Cra. 7a bis # 12-04', 'CARRERA 7A BIS #12-04'],
    ['K 45 23 10', 'CARRERA 45 #23-10'],
    ['carrera 7 sur # 23-10', 'CARRERA 7 SUR #23-10'],
    ['CL 70 B #27-36', 'CALLE 70B #27-36'],
    ['DG 25 B # 30-12', 'DIAGONAL 25B #30-12'],
    ['TV 5 NRO 8-90', 'TRANSVERSAL 5 #8-90'],
    ['CALLE 45 #23-10 APTO 301', 'CALLE 45 #23-10, APTO 301'],
    ['Calle 45 # 23 - 10, Torre 2 apto 504', 'CALLE 45 #23-10, TORRE 2 APTO 504'],
    ['AV CIRCUNVALAR # 45-10', 'AVENIDA CIRCUNVALAR #45-10'],
    ['Avenida 68 # 12-30', 'AVENIDA 68 #12-30'],
    ['CALLE 0 #0-39', 'CALLE 0 #0-39'],
    // direcciones reales de los puestos de votación (las mismas que prueba el servidor)
    ['KR 25-B #68-20', 'CARRERA 25B #68-20'],
    ['CL 53-D- #21B-181', 'CALLE 53D #21B-181'],
    ['CALLE 63B N°28 87', 'CALLE 63B #28-87'],
    ['calle 98 N 2 sur 05', 'CALLE 98 #2 SUR-05'],
    ['AV MURILLO No 43-20', 'AVENIDA MURILLO #43-20'],
    ['CLL 30 No 36-28 BARRIO SAN ROQUE', 'CALLE 30 #36-28, BARRIO SAN ROQUE'],
    // sin placa: una esquina (punto 70)
    ['Calle 68 #72', 'CALLE 68 #72'],
    ['CL 68 # 72', 'CALLE 68 #72'],
    ['cl 68 # 72 apto 3', 'CALLE 68 #72, APTO 3'],
    ['CRA 21B No 39 ESQUINA', 'CARRERA 21B #39, ESQUINA'],
    ['AV MURILLO No 43', 'AVENIDA MURILLO #43'],
  ])('%s → %s', (raw, expected) => {
    expect(fmt(raw)).toBe(expected)
  })

  it.each(['MZ 4 LT 12', 'CL 17 KR 8 ESQ', 'VEREDA LA PAZ FINCA EL ROSAL', 'Barrio Centro', '', 'CALLE 45'])(
    'no la reconoce (queda como venía): %s',
    (raw) => {
      expect(parseAddress(raw)).toBeNull()
    },
  )

  it('arregla las partes sueltas', () => {
    expect(normalizePiece(' 45 b ')).toBe('45B')
    expect(normalizePiece('7abis')).toBe('7A BIS')
    expect(normalizePiece('12   sur')).toBe('12 SUR')
  })
})

describe('campo Dirección por partes', () => {
  const parts = (p) => ({ ...EMPTY_PARTS, ...p })

  it('completa: arma el texto', () => {
    const p = parts({ via: 'CARRERA', n1: '7a bis', n2: '12', n3: '04', complement: 'apto 2' })
    expect(addressProblem(p)).toBeNull()
    expect(addressText(p)).toBe('CARRERA 7A BIS #12-04, APTO 2')
  })

  it('vacía: no es obligatoria', () => {
    expect(addressProblem(parts({}))).toBeNull()
    expect(addressText(parts({}))).toBe('')
  })

  it('a medias: dice qué falta y no guarda nada', () => {
    const p = parts({ n1: '45' })
    expect(addressProblem(p)).toBe('Falta el número después del #')
    expect(addressText(p)).toBe('')
    expect(addressProblem(parts({ complement: 'apto 2' }))).toBe('Falta el N° de la vía, el número después del #')
  })

  // Punto 70: «no me deja poner Calle 68 #72… me dice que tengo que llenar el otro campo»
  it('sin placa (una esquina): se guarda sin el guion', () => {
    const corner = parts({ via: 'CALLE', n1: '68', n2: '72' })
    expect(addressProblem(corner)).toBeNull()
    expect(addressText(corner)).toBe('CALLE 68 #72')
    expect(addressText(parts({ via: 'CALLE', n1: '68', n2: '72', complement: 'apto 3' }))).toBe('CALLE 68 #72, APTO 3')
    // Al abrirla para editar: por partes, no como «Otra»
    expect(partsFromText('CALLE 68 #72')).toMatchObject({ mode: 'via', via: 'CALLE', n1: '68', n2: '72', n3: '' })
    // El número después del # sigue siendo obligatorio
    expect(addressProblem(parts({ via: 'CALLE', n1: '68' }))).toBe('Falta el número después del #')
  })

  it('números raros: avisa', () => {
    expect(addressProblem(parts({ n1: 'CENTRO', n2: '23', n3: '10' }))).toMatch(/no parece un N° de vía/)
    expect(addressProblem(parts({ via: 'AVENIDA', n1: 'CIRCUNVALAR', n2: '23', n3: '10' }))).toBeNull()
    expect(addressProblem(parts({ n1: '45', n2: 'x', n3: '10' }))).toMatch(/no parece un número/)
    expect(addressProblem(parts({ n1: '45', n2: '23', n3: '10-20' }))).toMatch(/placa/)
  })

  it('texto libre (rural, manzana…)', () => {
    const p = parts({ mode: 'other', other: '  mz 4   lt 12 ' })
    expect(addressProblem(p)).toBeNull()
    expect(addressText(p)).toBe('MZ 4 LT 12')
  })

  it('al editar: separa la guardada, o la deja como texto libre', () => {
    expect(partsFromText('CL 45 # 23-10 APTO 2')).toMatchObject({
      mode: 'via',
      via: 'CALLE',
      n1: '45',
      n2: '23',
      n3: '10',
      complement: 'APTO 2',
    })
    expect(partsFromText('MZ 4 LT 12')).toMatchObject({ mode: 'other', other: 'MZ 4 LT 12' })
    expect(partsFromText(null)).toEqual(EMPTY_PARTS)
  })
})

describe('celular', () => {
  it.each([
    ['300 123 4567', '3001234567'],
    ['300-123-4567', '3001234567'],
    ['+57 300 123 4567', '3001234567'],
    ['(300) 123.45.67', '3001234567'],
    ['573001234567', '3001234567'],
    ['3001234567 / 3109876543', '3001234567 / 3109876543'],
  ])('%s → %s', (raw, expected) => {
    expect(cleanPhone(raw)).toBe(expected)
  })

  it('avisa si no es un celular colombiano', () => {
    expect(cellphoneProblem('')).toBeNull()
    expect(cellphoneProblem('+57 300 123 4567')).toBeNull()
    expect(cellphoneProblem('3601234')).toMatch(/10 números/)
    expect(cellphoneProblem('2001234567')).toMatch(/empezar por 3/)
  })
})

// Hallazgos n.º 161 y 167: con un texto muy largo la lectura tardaba con el cuadrado del largo y la pantalla se pegaba
describe('dirección muy larga', () => {
  it('no se demora: queda como «otra»', () => {
    const text = `CALLE ${'1'.repeat(40000)}`
    const t = performance.now()
    expect(parseAddress(text)).toBeNull()
    expect(performance.now() - t).toBeLessThan(300)
  })
})
