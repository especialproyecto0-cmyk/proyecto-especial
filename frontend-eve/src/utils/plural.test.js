import { describe, it, expect } from 'vitest'
import { plural } from './plural.js'

describe('plural', () => {
  it('uno en singular y los demás en plural, con puntos de mil', () => {
    expect(plural(1, 'líder', 'líderes')).toBe('1 líder')
    expect(plural(0, 'líder', 'líderes')).toBe('0 líderes')
    expect(plural(2, 'afiliado', 'afiliados')).toBe('2 afiliados')
    expect(plural(38405, 'afiliado', 'afiliados')).toBe('38.405 afiliados')
  })

  it('sin número cuenta como 0', () => {
    expect(plural(undefined, 'cruce', 'cruces')).toBe('0 cruces')
  })
})
