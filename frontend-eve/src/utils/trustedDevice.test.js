import { beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetTrusted, saveTrusted, trustedFor } from './trustedDevice.js'

// Las pruebas corren sin navegador: un localStorage en memoria
function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

describe('«No pedirlo en este equipo»: la ficha guardada por usuario', () => {
  beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()))

  it('se guarda por usuario, sin importar mayúsculas ni espacios', () => {
    saveTrusted(' Ana.Admin ', 'ficha-1')
    expect(trustedFor('ana.admin')).toBe('ficha-1')
    expect(trustedFor('otro')).toBeUndefined()
  })

  it('olvidarla y los casos vacíos', () => {
    saveTrusted('ana', 'ficha-1')
    forgetTrusted('ANA')
    expect(trustedFor('ana')).toBeUndefined()
    saveTrusted('', 'ficha-2')
    saveTrusted('ana', '')
    expect(trustedFor('')).toBeUndefined()
    expect(trustedFor('ana')).toBeUndefined()
  })

  it('sin dónde guardar (navegación privada): no se cae', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(() => saveTrusted('ana', 'ficha')).not.toThrow()
    expect(trustedFor('ana')).toBeUndefined()
  })
})
