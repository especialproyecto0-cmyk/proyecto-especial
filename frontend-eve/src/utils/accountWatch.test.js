import { describe, expect, it, vi } from 'vitest'
import { readSavedUser, sameAccount, watchAccount } from './accountWatch.js'

// Varias pestañas (hallazgo n.º 27): si otra pestaña cambia de cuenta, esta se entera
function memoryStorage(initial = {}) {
  const data = { ...initial }
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => (data[k] = String(v)), data }
}
function fakeWindow() {
  const listeners = new Set()
  return {
    addEventListener: (type, fn) => type === 'storage' && listeners.add(fn),
    removeEventListener: (type, fn) => listeners.delete(fn),
    fire: (event) => listeners.forEach((fn) => fn(event)),
    count: () => listeners.size,
  }
}
const ana = { username: 'ana', role: 'admin', campaign: { id: 1 } }

describe('sameAccount', () => {
  it('misma cuenta, misma campaña y mismo rol', () => {
    expect(sameAccount(ana, { ...ana, firstName: 'Ana' })).toBe(true)
    expect(sameAccount(ana, { ...ana, campaign: { id: 2 } })).toBe(false)
    expect(sameAccount(ana, { ...ana, role: 'leader' })).toBe(false)
    expect(sameAccount(ana, { ...ana, username: 'beto' })).toBe(false)
    expect(sameAccount(ana, null)).toBe(false)
    expect(sameAccount(null, null)).toBe(true)
  })
})

describe('watchAccount', () => {
  it('otra pestaña entra con otra cuenta: avisa con la nueva', () => {
    const storage = memoryStorage({ user: JSON.stringify(ana) })
    const target = fakeWindow()
    const onChange = vi.fn()
    watchAccount(ana, onChange, { target, storage })
    const beto = { username: 'beto', role: 'admin', campaign: { id: 2 } }
    storage.setItem('user', JSON.stringify(beto))
    target.fire({ key: 'user', storageArea: storage })
    expect(onChange).toHaveBeenCalledWith(beto)
  })

  it('otra pestaña sale: avisa con null', () => {
    const storage = memoryStorage({})
    const target = fakeWindow()
    const onChange = vi.fn()
    watchAccount(ana, onChange, { target, storage })
    target.fire({ key: 'token', storageArea: storage })
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('la misma cuenta (volvió a entrar) u otra cosa guardada: no hace nada', () => {
    const storage = memoryStorage({ user: JSON.stringify({ ...ana, firstName: 'Ana' }) })
    const target = fakeWindow()
    const onChange = vi.fn()
    watchAccount(ana, onChange, { target, storage })
    target.fire({ key: 'user', storageArea: storage })
    target.fire({ key: 'eve.walk', storageArea: storage })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('deja de escuchar al salir de la pantalla', () => {
    const target = fakeWindow()
    const stop = watchAccount(ana, vi.fn(), { target, storage: memoryStorage() })
    expect(target.count()).toBe(1)
    stop()
    expect(target.count()).toBe(0)
  })

  it('lo guardado dañado cuenta como nadie adentro', () => {
    expect(readSavedUser(memoryStorage({ user: '{no es json' }))).toBe(null)
  })
})
