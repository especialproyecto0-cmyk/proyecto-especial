import { describe, expect, it } from 'vitest'
import { filterBySearch, foldText, matchesWords, searchMatcher, searchText, searchWords } from './search.js'

describe('searchWords', () => {
  it('sin tildes ni mayúsculas, palabra por palabra', () => {
    expect(searchWords('  Ana  ROBLES ')).toEqual(['ana', 'robles'])
    expect(searchWords('Gómez Peña')).toEqual(['gomez', 'pena'])
  })

  it('una cédula o un celular con puntos, guiones o espacios va junta', () => {
    expect(searchWords('1.045.685')).toEqual(['1045685'])
    expect(searchWords('1 045 685')).toEqual(['1045685'])
    expect(searchWords('300-123-4567')).toEqual(['3001234567'])
  })

  it('un número con puntos junto a un nombre; con guion se busca como está (direcciones, nombres)', () => {
    expect(searchWords('ana 1.045')).toEqual(['ana', '1045'])
    expect(searchWords('Calle 72-15')).toEqual(['calle', '72-15'])
    expect(matchesWords('punto 49-1', 'Punto QA 49-1 X')).toBe(true)
    expect(matchesWords('72-15 calle', 'Calle 68 # 72-15')).toBe(true)
  })

  it('«de», «la», «del»… no cuentan si hay otras palabras', () => {
    expect(searchWords('maria de la cruz')).toEqual(['maria', 'cruz'])
    expect(searchWords('de la')).toEqual(['de', 'la'])
  })

  it('como mucho 8 palabras', () => {
    expect(searchWords('a1 b2 c3 d4 e5 f6 g7 h8 i9 j10')).toEqual(['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8'])
  })

  it('vacío', () => {
    expect(searchWords('   ')).toEqual([])
    expect(searchWords(null)).toEqual([])
  })
})

describe('matchesWords', () => {
  const ana = ['Ana Patricia Robles', '1045685']

  it('las palabras en cualquier orden y salteadas', () => {
    expect(matchesWords('ana robles', ...ana)).toBe(true)
    expect(matchesWords('robles ana', ...ana)).toBe(true)
    expect(matchesWords('patri rob', ...ana)).toBe(true)
    expect(matchesWords('ana gomez', ...ana)).toBe(false)
  })

  it('sin tildes en los dos sentidos', () => {
    expect(matchesWords('gomez', 'María Gómez')).toBe(true)
    expect(matchesWords('Gómez', 'MARIA GOMEZ')).toBe(true)
    expect(matchesWords('pena', 'Luis Peña')).toBe(true)
    expect(matchesWords('maría', 'maria')).toBe(true)
  })

  it('la cédula con o sin puntos, o un pedazo', () => {
    expect(matchesWords('1.045.685', ...ana)).toBe(true)
    expect(matchesWords('1045685', 'Ana', '1.045.685')).toBe(true)
    expect(matchesWords('4568', ...ana)).toBe(true)
    expect(matchesWords('ana 1045', ...ana)).toBe(true)
  })

  it('cada palabra en cualquiera de los datos', () => {
    expect(matchesWords('ana.robles 1045', 'Ana Robles', '1045685', 'ana.robles')).toBe(true)
    expect(matchesWords('maria delicias', 'María Cruz', 'Las Delicias')).toBe(true)
  })

  it('con conectores', () => {
    expect(matchesWords('maria de la cruz', 'María de la Cruz')).toBe(true)
    expect(matchesWords('maria de la cruz', 'María Cruz')).toBe(true)
  })

  it('sin nada buscado, todo coincide; datos vacíos no rompen', () => {
    expect(matchesWords('', 'Ana')).toBe(true)
    expect(matchesWords('ana', null, undefined, '')).toBe(false)
  })
})

describe('searchMatcher y filterBySearch', () => {
  const rows = [
    { name: 'Ana Patricia Robles', cedula: '1045685' },
    { name: 'Luis Peña', cedula: '79111222' },
    { name: 'Ana Gómez', cedula: '52333444' },
  ]

  it('null sin búsqueda', () => {
    expect(searchMatcher('  ')).toBe(null)
  })

  it('filtra con uno o varios datos por fila', () => {
    expect(filterBySearch(rows, 'ana', (r) => [r.name, r.cedula]).map((r) => r.cedula)).toEqual(['1045685', '52333444'])
    expect(filterBySearch(rows, 'robles ana', (r) => r.name)).toEqual([rows[0]])
    expect(filterBySearch(rows, '79.111', (r) => [r.name, r.cedula])).toEqual([rows[1]])
    expect(filterBySearch(rows, '', (r) => r.name)).toBe(rows)
  })
})

describe('foldText y searchText', () => {
  it('quita tildes y junta los números con puntos', () => {
    expect(foldText('ÁÉÍÓÚ Ñ ü')).toBe('aeiou n u')
    expect(searchText('Ana', null, '1.045.685')).toBe('ana 1045685')
  })
})
