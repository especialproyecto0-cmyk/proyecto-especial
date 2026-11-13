import { describe, expect, it } from 'vitest'
import {
  compareRow,
  diffText,
  excelRows,
  gapMeters,
  makePacer,
  osmGeocode,
  osmPrecision,
  osmQuery,
  osmWalk,
  summarize,
} from './osmCompare.js'

const row = (extra = {}) => ({
  cedula: '1',
  name: 'ANA',
  address: 'CARRERA 2B #90-106',
  municipality: 'BARRANQUILLA',
  home: { lat: 10.95, lng: -74.8 },
  placePoint: { lat: 10.96, lng: -74.79 },
  walkMeters: 1000,
  walkSeconds: 720,
  ...extra,
})
const json = (data, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(data) })

describe('comparar con OpenStreetMap', () => {
  it('arma la búsqueda sin el #', () => {
    expect(osmQuery(row())).toBe('CARRERA 2B 90-106, BARRANQUILLA, Colombia')
  })
  it('qué tan exacta quedó la casa', () => {
    expect(osmPrecision({ place_rank: 30 })).toBe('exact')
    expect(osmPrecision({ place_rank: 26 })).toBe('street')
    expect(osmPrecision({ place_rank: 20 })).toBe('barrio')
    expect(osmPrecision({ place_rank: 16 })).toBe('city')
    expect(osmPrecision(null)).toBe('none')
  })
  it('metros entre dos puntos', () => {
    expect(gapMeters({ lat: 10.95, lng: -74.8 }, { lat: 10.95, lng: -74.8 })).toBe(0)
    expect(gapMeters({ lat: 10.95, lng: -74.8 }, { lat: 10.96, lng: -74.8 })).toBeGreaterThan(1100)
    expect(gapMeters(null, { lat: 1, lng: 1 })).toBeNull()
  })
  it('nunca dos consultas en menos del tiempo', async () => {
    let clock = 0
    const waits = []
    const pace = makePacer(
      1100,
      async (ms) => {
        waits.push(ms)
        clock += ms
      },
      () => clock,
    )
    await pace()
    await pace()
    clock += 500
    await pace()
    expect(waits).toEqual([1100, 600])
  })
  it('lee la casa y el camino de OpenStreetMap', async () => {
    expect(await osmGeocode(row(), () => json([{ lat: '10.951', lon: '-74.801', place_rank: 26 }]))).toMatchObject({
      kind: 'found',
      precision: 'street',
    })
    expect(await osmGeocode(row(), () => json([]))).toEqual({ kind: 'none' })
    expect(await osmGeocode(row(), () => json({}, false))).toEqual({ kind: 'error' })
    expect(
      await osmWalk(row().home, row().placePoint, () => json({ code: 'Ok', routes: [{ distance: 1234.4, duration: 900.2 }] })),
    ).toEqual({
      kind: 'ok',
      meters: 1234,
      seconds: 900,
    })
    expect(await osmWalk(row().home, row().placePoint, () => json({ code: 'NoRoute' }))).toEqual({ kind: 'none' })
    expect(await osmWalk(row().home, row().placePoint, () => Promise.reject(new Error('red')))).toEqual({ kind: 'error' })
  })
  it('un afiliado: mismos puntos, su casa y todo con OpenStreetMap', async () => {
    const fetchFn = (url) =>
      url.includes('nominatim')
        ? json([{ lat: '10.951', lon: '-74.8', place_rank: 30 }])
        : json({ code: 'Ok', routes: [{ distance: 1100, duration: 800 }] })
    const r = await compareRow(row(), { fetchFn, pace: async () => {} })
    expect(r.same).toEqual({ meters: 1100, seconds: 800 })
    expect(r.house).toMatchObject({ kind: 'found', precision: 'exact' })
    expect(r.house.gap).toBeGreaterThan(100)
    expect(r.full).toEqual({ meters: 1100, seconds: 800 })
  })
  it('el resumen: diferencias y cuántos cambian de decisión', () => {
    const results = [
      {
        row: row({ walkMeters: 900 }),
        same: { meters: 1100, seconds: 1 },
        house: { kind: 'found', precision: 'street', gap: 200 },
        full: { meters: 1300 },
      },
      {
        row: row({ walkMeters: 2000 }),
        same: { meters: 1900, seconds: 1 },
        house: { kind: 'none', precision: 'none', gap: null },
        full: null,
      },
    ]
    const s = summarize(results, 1000)
    expect(s.same).toMatchObject({ count: 2, avgDiff: 50, avgAbs: 150, changes: 1 })
    expect(s.same.biggest.diff).toBe(200)
    expect(s.houses).toMatchObject({ street: 1, none: 1 })
    expect(s.houseGap).toBe(200)
    expect(s.full).toMatchObject({ count: 1, changes: 1, avgAbs: 400 })
  })
  it('el Excel y la diferencia en texto', () => {
    const [first] = excelRows(
      [{ row: row(), same: { meters: 1150, seconds: 840 }, house: { precision: 'none', gap: null }, full: null }],
      1000,
    )
    expect(first).toMatchObject({
      'Google a pie (m)': 1000,
      'OSM a pie, mismos puntos (m)': 1150,
      'Diferencia (m)': 150,
      'Diferencia (%)': 15,
    })
    expect(first['Casa en OSM']).toBe('No la encontró')
    expect(diffText(1150, 1000)).toBe('+150 m (+15 %)')
    expect(diffText(920, 1000)).toBe('−80 m (−8 %)')
    expect(diffText(null, 1000)).toBe('—')
  })
})
