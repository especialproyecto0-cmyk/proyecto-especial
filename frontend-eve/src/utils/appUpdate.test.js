import { describe, it, expect } from 'vitest'
import { shouldReload } from './appUpdate.js'

// Cuándo se recarga sola la app tras una pieza que no cargó: solo con una
// versión nueva confirmada por el servidor, y nunca en bucle.

describe('shouldReload', () => {
  const now = 1_000_000
  it('recarga si el servidor tiene otra versión', () => {
    expect(shouldReload({ published: 'b', current: 'a', lastReloadAt: 0, now })).toBe(true)
  })
  it('no recarga sin señal (el servidor no respondió) ni con la misma versión', () => {
    expect(shouldReload({ published: null, current: 'a', lastReloadAt: 0, now })).toBe(false)
    expect(shouldReload({ published: 'a', current: 'a', lastReloadAt: 0, now })).toBe(false)
  })
  it('no recarga dos veces seguidas por lo mismo (menos de un minuto)', () => {
    expect(shouldReload({ published: 'b', current: 'a', lastReloadAt: now - 20_000, now })).toBe(false)
    expect(shouldReload({ published: 'b', current: 'a', lastReloadAt: now - 90_000, now })).toBe(true)
  })
})
