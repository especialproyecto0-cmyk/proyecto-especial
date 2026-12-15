import { describe, it, expect, beforeEach } from 'vitest'
import { enterCampaignSession, exitToPlatform, platformSession, clearPlatformSession, dropPlatformSession } from './platformSession.js'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

describe('sesión de soporte del Super Admin', () => {
  let storage
  beforeEach(() => {
    storage = memoryStorage()
    storage.setItem('token', 'TOKEN-SUPER')
    storage.setItem('user', JSON.stringify({ role: 'superadmin' }))
  })

  it('entrar guarda la sesión propia y usa la de la campaña', () => {
    enterCampaignSession({ access_token: 'TOKEN-EDIL', user: { role: 'admin', campaign: { name: 'Edil Carlos' } } }, storage)
    expect(storage.getItem('token')).toBe('TOKEN-EDIL')
    expect(JSON.parse(storage.getItem('user')).campaign.name).toBe('Edil Carlos')
    expect(platformSession(storage).token).toBe('TOKEN-SUPER')
  })

  it('volver restaura la sesión del Super Admin y quita el aviso', () => {
    enterCampaignSession({ access_token: 'TOKEN-EDIL', user: { role: 'admin' } }, storage)
    expect(exitToPlatform(storage)).toBe(true)
    expect(storage.getItem('token')).toBe('TOKEN-SUPER')
    expect(JSON.parse(storage.getItem('user')).role).toBe('superadmin')
    expect(platformSession(storage)).toBeNull()
  })

  it('sin sesión guardada, volver no hace nada', () => {
    clearPlatformSession(storage)
    expect(exitToPlatform(storage)).toBe(false)
    expect(storage.getItem('token')).toBe('TOKEN-SUPER')
  })
})

// Hallazgo n.º 96: si el soporte terminaba de golpe, el pase del Super Admin se quedaba guardado en el navegador
describe('el soporte termina de golpe', () => {
  it('se quita la sesión del Super Admin guardada y se devuelve su pase para cerrarla en el servidor', () => {
    const storage = memoryStorage()
    storage.setItem('token', 'TOKEN-SUPER')
    storage.setItem('user', JSON.stringify({ role: 'superadmin' }))
    enterCampaignSession({ access_token: 'TOKEN-EDIL', user: { role: 'admin' } }, storage)
    expect(dropPlatformSession(storage)).toBe('TOKEN-SUPER')
    expect(platformSession(storage)).toBeNull()
    expect(exitToPlatform(storage)).toBe(false)
  })

  it('sin soporte no hay nada que cerrar', () => {
    expect(dropPlatformSession(memoryStorage())).toBeNull()
  })
})
