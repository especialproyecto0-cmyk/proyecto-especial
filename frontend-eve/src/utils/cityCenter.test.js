import { describe, expect, it } from 'vitest'
import { BARRANQUILLA, cityCenter, cityKey, startingCity } from './cityCenter.js'

describe('cityKey', () => {
  it('es la misma ciudad aunque se escriba distinto', () => {
    expect(cityKey('Barranquilla')).toBe(cityKey('BARRANQUILLA'))
    expect(cityKey('  barranquilla ')).toBe(cityKey('BARRANQUILLA'))
    expect(cityKey('Bogota')).toBe(cityKey('BOGOTÁ'))
  })

  it('vacía no es ninguna ciudad', () => {
    expect(cityKey('')).toBe('')
    expect(cityKey(null)).toBe('')
  })
})

describe('cityCenter', () => {
  const cities = [
    { city: 'BARRANQUILLA', count: 12, lat: 10.97, lng: -74.8 },
    { city: 'SOLEDAD', count: 3, lat: null, lng: null },
  ]

  it('arranca donde ya hay puntos de esa ciudad', () => {
    expect(cityCenter('Barranquilla', cities)).toEqual({ center: [10.97, -74.8], zoom: 13 })
  })

  it('sin puntos ubicados en la ciudad, usa el centro conocido', () => {
    const { center, zoom } = cityCenter('Soledad', cities)
    expect(zoom).toBe(12)
    expect(center[0]).toBeCloseTo(10.918, 2)
  })

  it('Bogotá solo cuando el punto es de Bogotá', () => {
    expect(cityCenter('Bogotá D.C.').center).toEqual([4.65, -74.1])
    expect(cityCenter('Barranquilla').center).not.toEqual([4.65, -74.1])
  })

  it('una ciudad que no conoce, o ninguna, arranca en Barranquilla', () => {
    expect(cityCenter('Pueblo Inventado', cities)).toEqual({ center: BARRANQUILLA, zoom: 11 })
    expect(cityCenter('', cities)).toEqual({ center: BARRANQUILLA, zoom: 11 })
  })
})

describe('startingCity', () => {
  it('la del filtro, si se está mirando una', () => {
    expect(startingCity('SOLEDAD', [{ city: 'BARRANQUILLA', count: 9 }])).toBe('SOLEDAD')
  })

  it('si no, la que más puntos tiene', () => {
    expect(
      startingCity('', [
        { city: 'GALAPA', count: 2 },
        { city: 'BARRANQUILLA', count: 9 },
      ]),
    ).toBe('BARRANQUILLA')
  })

  it('sin ninguna, Barranquilla', () => {
    expect(startingCity('', [])).toBe('BARRANQUILLA')
  })
})
