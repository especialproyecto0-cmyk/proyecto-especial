import { describe, it, expect } from 'vitest'
import { R_MAX, R_MIN, cleanLocality, groupByLocality, groupByMunicipality, photoTier, priorityTiers, radiusFor } from './mapEncoding.js'

// Cómo se pinta cada puesto en el Mapa de planeación.

describe('mapEncoding', () => {
  it('el radio crece con la gente, con tope, y nunca se sale del rango', () => {
    expect(radiusFor(0, 0)).toBe(R_MIN)
    expect(radiusFor(10, 0)).toBe(R_MIN)
    expect(radiusFor(1216, 1216)).toBe(R_MAX)
    expect(radiusFor(5000, 1216)).toBe(R_MAX)
    const small = radiusFor(10, 1000)
    const big = radiusFor(500, 1000)
    expect(small).toBeGreaterThan(R_MIN)
    expect(big).toBeGreaterThan(small)
    expect(big).toBeLessThan(R_MAX)
  })

  it('prioridad: los puestos que juntan la mitad de la gente son "alta"', () => {
    const tiers = priorityTiers([
      { key: 'a', count: 50 },
      { key: 'b', count: 30 },
      { key: 'c', count: 15 },
      { key: 'd', count: 5 },
    ])
    expect(Object.fromEntries(tiers)).toEqual({ a: 'alta', b: 'media', c: 'baja', d: 'baja' })
    expect(priorityTiers([]).size).toBe(0)
  })

  it('avance de fotos por puesto', () => {
    expect(photoTier({ count: 0, approved: 0 })).toBe('baja')
    expect(photoTier({ count: 3, approved: 2 })).toBe('alta')
    expect(photoTier({ count: 3, approved: 1 })).toBe('media')
    expect(photoTier({ count: 10, approved: 1 })).toBe('baja')
  })

  it('nombres de localidad legibles', () => {
    expect(cleanLocality('LOCALIDAD NO.1 SUR OCCIDENTE')).toBe('Suroccidente')
    expect(cleanLocality('LOCALIDAD 5 NORTE CENTRO HI')).toBe('Norte Centro Histórico')
    expect(cleanLocality('LOCALIDAD NORTE CENTRO HISTORICO')).toBe('Norte Centro Histórico')
    expect(cleanLocality('LOCALIDAD NO. 3 RIOMAR')).toBe('Riomar')
    expect(cleanLocality('LOCALIDAD NO 3 RIOMAR')).toBe('Riomar')
    expect(cleanLocality('METROPOLITANA')).toBe('Metropolitana')
    expect(cleanLocality('')).toBe('')
    expect(cleanLocality(null)).toBe('')
  })

  it('agrupa por localidad con el centro donde está la gente', () => {
    const groups = groupByLocality([
      { locality: 'LOCALIDAD NO.1 SUR OCCIDENTE', count: 30, lat: 10, lng: -74 },
      { locality: 'SUR OCCIDENTE', count: 10, lat: 14, lng: -78 },
      { locality: null, municipality: 'SOLEDAD', count: 5, lat: 11, lng: -74.5 },
    ])
    expect(groups.map((g) => [g.name, g.count, g.places])).toEqual([
      ['Suroccidente', 40, 2],
      ['SOLEDAD', 5, 1],
    ])
    expect(groups[0].lat).toBeCloseTo(11)
    expect(groups[0].lng).toBeCloseTo(-75)
  })

  it('una localidad sin gente (filtro) no da coordenadas inválidas', () => {
    const [group] = groupByLocality([{ locality: 'RIOMAR', count: 0, lat: 11.01, lng: -74.83 }])
    expect(Number.isFinite(group.lat) && Number.isFinite(group.lng)).toBe(true)
  })
})

describe('groupByMunicipality', () => {
  it('una burbuja por municipio, con sus afiliados y donde está la gente', () => {
    const groups = groupByMunicipality([
      { municipality: 'BARRANQUILLA', locality: 'RIOMAR', count: 30, lat: 11.0, lng: -74.8 },
      { municipality: 'BARRANQUILLA', locality: 'SUROCCIDENTE', count: 10, lat: 10.9, lng: -74.8 },
      { municipality: 'SOLEDAD', locality: null, count: 5, lat: 10.92, lng: -74.76 },
    ])
    expect(groups.map((g) => [g.name, g.count, g.places])).toEqual([
      ['Barranquilla', 40, 2],
      ['Soledad', 5, 1],
    ])
    expect(groups[0].lat).toBeCloseTo(10.975, 3)
  })
})
