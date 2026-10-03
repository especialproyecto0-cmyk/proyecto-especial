import { describe, it, expect, vi, afterEach } from 'vitest'
import { pageSizeForScreen, PHONE_PAGE_SIZE } from './screen.js'

describe('pageSizeForScreen', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('en computador (o sin navegador) no cambia nada', () => {
    expect(pageSizeForScreen(200)).toBe(200)
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    expect(pageSizeForScreen(200)).toBe(200)
  })

  it('en el celular pide menos filas de una vez', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    expect(pageSizeForScreen(200)).toBe(PHONE_PAGE_SIZE)
    expect(pageSizeForScreen(10)).toBe(10)
  })
})
