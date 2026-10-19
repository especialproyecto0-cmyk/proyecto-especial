import { describe, it, expect } from 'vitest'
import {
  neighborhoodName,
  neighborhoodKey,
  matchNeighborhoods,
  listedNeighborhood,
  highlightParts,
  similarNeighborhood,
  excelNeighborhoods,
} from './neighborhoods.js'

const LIST = [
  '20 DE JULIO',
  'CIUDADELA 20 DE JULIO',
  'EL HIPODROMO',
  'LA PRADERA',
  '7 DE AGOSTO',
  'VILLA MARIA',
  'MIRAMAR',
  'VILLA DEL ESTE',
]

describe('cómo se escribe un barrio (igual que el servidor)', () => {
  it('mayúscula y sin tildes; la Ñ se queda', () => {
    expect(neighborhoodName('  el  Hipódromo ')).toBe('EL HIPODROMO')
    expect(neighborhoodName('la cañada')).toBe('LA CAÑADA')
    expect(neighborhoodName(null)).toBe('')
  })
  it('para comparar: sin signos y la Ñ como N', () => {
    expect(neighborhoodKey('El Hipódromo.')).toBe('EL HIPODROMO')
    expect(neighborhoodKey('La Cañada')).toBe('LA CANADA')
    expect(neighborhoodKey('Los Ángeles - II')).toBe('LOS ANGELES II')
  })
})

describe('buscar mientras se escribe', () => {
  it('por pedazos de palabra, sin tildes ni mayúsculas', () => {
    expect(matchNeighborhoods('20 jul', LIST)).toEqual(['20 DE JULIO', 'CIUDADELA 20 DE JULIO'])
    expect(matchNeighborhoods('hipó', LIST)).toEqual(['EL HIPODROMO'])
    expect(matchNeighborhoods('villa', LIST)).toEqual(['VILLA DEL ESTE', 'VILLA MARIA'])
    expect(matchNeighborhoods('maria vil', LIST)).toEqual(['VILLA MARIA'])
  })
  it('el igual primero, después los que empiezan así', () => {
    expect(matchNeighborhoods('20 de julio', LIST)).toEqual(['20 DE JULIO', 'CIUDADELA 20 DE JULIO'])
  })
  it('no busca en mitad de una palabra; vacío no busca', () => {
    expect(matchNeighborhoods('dromo', LIST)).toEqual([])
    expect(matchNeighborhoods('  ', LIST)).toEqual([])
  })
  it('un nombre que se unió a otro trae el bueno primero', () => {
    expect(matchNeighborhoods('hipodromo', LIST, { HIPODROMO: 'EL HIPODROMO' })).toEqual(['EL HIPODROMO'])
  })
  it('¿ya está en la lista?', () => {
    expect(listedNeighborhood('el hipódromo', LIST)).toBe('EL HIPODROMO')
    expect(listedNeighborhood('Hipodromo', LIST, { HIPODROMO: 'EL HIPODROMO' })).toBe('EL HIPODROMO')
    expect(listedNeighborhood('la pradra', LIST)).toBeNull()
  })
  it('resalta el comienzo de las palabras que coinciden', () => {
    expect(highlightParts('CIUDADELA 20 DE JULIO', '20 jul')).toEqual([
      { text: 'CIUDADELA', hit: false },
      { text: ' ', hit: false },
      { text: '20', hit: true },
      { text: ' DE', hit: false },
      { text: ' ', hit: false },
      { text: 'JUL', hit: true },
      { text: 'IO', hit: false },
    ])
  })
})

describe('para el Super Admin: ¿a cuál se parece?', () => {
  it('uno dentro del otro, o unas pocas letras', () => {
    expect(similarNeighborhood('HIPODROMO', LIST)).toBe('EL HIPODROMO')
    expect(similarNeighborhood('LA PRADRA', LIST)).toBe('LA PRADERA')
    expect(similarNeighborhood('VILLA MARIAA', LIST)).toBe('VILLA MARIA')
    expect(similarNeighborhood('20 JUL', LIST)).toBe('20 DE JULIO')
    expect(similarNeighborhood('7 AGOST', LIST)).toBe('7 DE AGOSTO')
    expect(similarNeighborhood('EL HIPODORMO', LIST)).toBe('EL HIPODROMO')
  })
  it('nada parecido, o muy corto', () => {
    expect(similarNeighborhood('ASDF', LIST)).toBeNull()
    expect(similarNeighborhood('EL', LIST)).toBeNull()
    expect(similarNeighborhood('MIRAMAR', LIST)).toBeNull()
    expect(similarNeighborhood('LAS PALMAS', ['LAS PALMERAS'])).toBeNull()
  })
  it('si cambia un número, son barrios distintos', () => {
    expect(similarNeighborhood('BLOQUE 2', ['BLOQUE 1'])).toBeNull()
    expect(similarNeighborhood('LOS ANGELES III', ['LOS ANGELES II'])).toBeNull()
    expect(similarNeighborhood('EL EDEN', ['EL EDEN I', 'EL EDEN 2000'])).toBeNull()
    expect(similarNeighborhood('31 DE MAYO', ['13 DE MAYO'])).toBeNull()
    expect(similarNeighborhood('LOS ANGELES 11', ['LOS ANGELES II'])).toBeNull()
    expect(similarNeighborhood('LOS ANJELES II', ['LOS ANGELES II', 'LOS ANGELES I'])).toBe('LOS ANGELES II')
  })
})

describe('la vista previa del Excel', () => {
  it('cuántos de la lista y cuáles no están', () => {
    const rows = [
      { BARRIO: 'el hipódromo' },
      { BARRIO: '20 de julio' },
      { BARRIO: 'Hipodromo' },
      { BARRIO: 'hipodromo' },
      { BARRIO: '' },
      {},
      { BARRIO: 'La Pradra' },
    ]
    expect(excelNeighborhoods(rows, LIST)).toEqual({
      listed: 2,
      unknown: [
        { name: 'HIPODROMO', count: 2 },
        { name: 'LA PRADRA', count: 1 },
      ],
      unknownRows: 3,
    })
    expect(excelNeighborhoods(rows, LIST, { HIPODROMO: 'EL HIPODROMO' }).listed).toBe(4)
  })
})
