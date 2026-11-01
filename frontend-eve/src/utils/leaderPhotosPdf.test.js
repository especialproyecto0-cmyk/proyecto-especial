import { describe, expect, it } from 'vitest'
import { gridFor } from './leaderPhotosPdf.js'

describe('hoja de fotos de los líderes', () => {
  it('carta vertical: 4 columnas y 3 filas (12 por hoja); horizontal caben más columnas', () => {
    expect(gridFor(612, 792)).toEqual({ columns: 4, rows: 3, perPage: 12 })
    const landscape = gridFor(792, 612)
    expect(landscape.columns).toBeGreaterThan(4)
    expect(landscape.rows).toBeGreaterThanOrEqual(2)
  })

  it('aunque el papel sea muy pequeño, cabe al menos una', () => {
    expect(gridFor(100, 100)).toEqual({ columns: 1, rows: 1, perPage: 1 })
  })
})
