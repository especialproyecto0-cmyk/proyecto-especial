import { describe, expect, it } from 'vitest'
import { REFRESH_ACTIVITY_MS, REFRESH_MS, refreshEvery, updatedText } from './mapRefresh.js'

describe('el mapa de planeación se pone al día solo (punto 51)', () => {
  it('«Actividad reciente» cada 30 s; lo demás y los líderes, cada minuto', () => {
    expect(refreshEvery('activity', false)).toBe(REFRESH_ACTIVITY_MS)
    expect(refreshEvery('priority', false)).toBe(REFRESH_MS)
    expect(refreshEvery('activity', true)).toBe(REFRESH_MS)
  })

  it('dice qué tan fresco está', () => {
    const at = 1_000_000
    expect(updatedText(at, at + 3_000)).toBe('Actualizado ahora')
    expect(updatedText(at, at + 20_000)).toBe('Actualizado hace 20 s')
    expect(updatedText(at, at + 185_000)).toBe('Actualizado hace 3 min')
    expect(updatedText(at, at - 5_000)).toBe('Actualizado ahora')
  })
})
