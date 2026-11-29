import { describe, it, expect } from 'vitest'
import { isApproximate, PRECISION_LABELS } from './pedagogyUtils.js'

describe('qué tan exacta quedó la ubicación (punto 81)', () => {
  it('la calle, el barrio y la ciudad son aproximadas; la casa y la puesta a mano, no', () => {
    expect(['street', 'barrio', 'city'].every((p) => isApproximate({ geoPrecision: p }))).toBe(true)
    expect(isApproximate({ geoPrecision: 'exact' })).toBe(false)
    expect(isApproximate({ geoPrecision: 'manual' })).toBe(false)
    expect(isApproximate({ geoPrecision: null })).toBe(false)
    expect(isApproximate(null)).toBe(false)
  })

  it('cada una con su texto, como en Transporte', () => {
    expect(PRECISION_LABELS.street).toBe('Solo la calle')
    expect(PRECISION_LABELS.manual).toBe('Puesta en el mapa')
  })
})
