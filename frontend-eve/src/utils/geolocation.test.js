import { describe, it, expect } from 'vitest'
import { classifyGeoError, freshCoords, MAX_POSITION_AGE_MS } from './geolocation.js'

describe('classifyGeoError', () => {
  it('solo el código 1 es permiso negado', () => {
    expect(classifyGeoError({ code: 1 })).toBe('denied')
  })

  it('timeout o posición no disponible NO son falta de permiso (el GPS del iPhone tardó)', () => {
    expect(classifyGeoError({ code: 2 })).toBe('unavailable')
    expect(classifyGeoError({ code: 3 })).toBe('unavailable')
    expect(classifyGeoError(undefined)).toBe('unavailable')
  })
})

describe('freshCoords', () => {
  const position = (timestamp) => ({ timestamp, coords: { latitude: 10.98, longitude: -74.8 } })
  const now = 1_000_000_000

  it('devuelve lat/lng de una posición reciente', () => {
    expect(freshCoords(position(now - 30_000), now)).toEqual({ lat: 10.98, lng: -74.8 })
  })

  it('no manda una posición vieja', () => {
    expect(freshCoords(position(now - MAX_POSITION_AGE_MS - 1), now)).toBeNull()
  })

  it('sin posición todavía, nada', () => {
    expect(freshCoords(null, now)).toBeNull()
  })
})
