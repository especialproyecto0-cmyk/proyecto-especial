import { describe, it, expect } from 'vitest'
import { isInstalled, isIos } from './installApp.js'

describe('instalar EVE', () => {
  it('¿ya está instalada? (abierta desde el ícono)', () => {
    expect(isInstalled({ matchMedia: () => ({ matches: true }), navigator: {} })).toBe(true)
    expect(isInstalled({ matchMedia: () => ({ matches: false }), navigator: { standalone: true } })).toBe(true)
    expect(isInstalled({ matchMedia: () => ({ matches: false }), navigator: {} })).toBe(false)
  })
  it('iPhone y iPad (que se presenta como Mac con pantalla táctil)', () => {
    expect(isIos({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' })).toBe(true)
    expect(isIos({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true)
    expect(isIos({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false)
    expect(isIos({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' })).toBe(false)
  })
})
