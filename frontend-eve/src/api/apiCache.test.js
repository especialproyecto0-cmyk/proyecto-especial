import { describe, it, expect } from 'vitest'
import { shouldInvalidateCache } from './apiCache.js'

describe('shouldInvalidateCache', () => {
  it('leer nunca limpia', () => {
    expect(shouldInvalidateCache('get', '/affiliates')).toBe(false)
  })

  it('las escrituras que antes se escapaban ahora sí limpian (borrado y correcciones de Pedagogía)', () => {
    expect(shouldInvalidateCache('post', '/affiliate-pedagogy/flagged/confirm-delete')).toBe(true)
    expect(shouldInvalidateCache('post', '/pedagogy/corrections/apply')).toBe(true)
    expect(shouldInvalidateCache('patch', '/coordinators/1001')).toBe(true)
    expect(shouldInvalidateCache('delete', '/affiliates/3001')).toBe(true)
  })

  it('el heartbeat (cada 30s) y el login no limpian', () => {
    expect(shouldInvalidateCache('patch', '/users/heartbeat')).toBe(false)
    expect(shouldInvalidateCache('post', '/auth/login')).toBe(false)
    expect(shouldInvalidateCache('post', '/auth/switch-role')).toBe(false)
  })
})
