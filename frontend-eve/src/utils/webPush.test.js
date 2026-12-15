import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Al salir, este equipo deja de recibir los avisos de esa cuenta (hallazgo n.º 20)
const post = vi.fn(async () => ({ data: {} }))
const get = vi.fn(async () => ({ data: { enabled: true, publicKey: 'AQAB' } }))
vi.mock('../api/axios.js', () => ({ default: { post: (...args) => post(...args), get: (...args) => get(...args) } }))
const { forgetPushOnLogout, pushState, releasePushForOtherOwner } = await import('./webPush.js')

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

function device(sub) {
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } })
  vi.stubGlobal('window', { PushManager: class {}, Notification: class {} })
  vi.stubGlobal('Notification', { permission: 'granted' })
}

describe('forgetPushOnLogout', () => {
  beforeEach(() => post.mockClear())
  afterEach(() => vi.unstubAllGlobals())

  it('le dice al servidor con el pase de antes y el navegador quita el permiso', async () => {
    const sub = { endpoint: 'https://push.ejemplo/abc', unsubscribe: vi.fn(async () => true) }
    device(sub)
    await forgetPushOnLogout('pase-viejo')
    expect(post).toHaveBeenCalledWith(
      '/transport/push/unsubscribe',
      { endpoint: sub.endpoint },
      { headers: { Authorization: 'Bearer pase-viejo' } },
    )
    expect(sub.unsubscribe).toHaveBeenCalled()
  })

  it('sin pase (o si el servidor no responde) igual lo quita del navegador', async () => {
    const sub = { endpoint: 'https://push.ejemplo/abc', unsubscribe: vi.fn(async () => true) }
    device(sub)
    post.mockRejectedValueOnce(new Error('sin señal'))
    await forgetPushOnLogout('pase-viejo')
    await forgetPushOnLogout(null)
    expect(sub.unsubscribe).toHaveBeenCalledTimes(2)
  })

  it('sin avisos activados no hace nada', async () => {
    device(null)
    await forgetPushOnLogout('pase-viejo')
    expect(post).not.toHaveBeenCalled()
  })
})

// Hallazgo n.º 116 (decisión del usuario, 14 dic 2026): si la sesión de un Admin se vence y en ese navegador entra
// otra cuenta, los avisos de Transporte del Admin dejan de llegar; si vuelve a entrar el mismo Admin, los conserva
describe('los avisos son de quien los activó', () => {
  let store
  const sub = () => ({ endpoint: 'https://push.ejemplo/abc', unsubscribe: vi.fn(async () => true), toJSON: () => ({ endpoint: 'x' }) })
  beforeEach(() => {
    post.mockClear()
    store = memoryStorage()
    vi.stubGlobal('localStorage', store)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('al volver a atarlos queda guardado de quién son', async () => {
    const s = sub()
    device(s)
    vi.stubGlobal('localStorage', store)
    store.setItem('user', JSON.stringify({ username: 'admin.a', role: 'admin', campaign: { id: 1 } }))
    expect(await pushState()).toBe('on')
    await vi.waitFor(() => expect(store.getItem('eve:avisos:dueno')).toBe('1:admin.a'))
  })

  it('entra otra cuenta: el navegador suelta los avisos de la anterior', async () => {
    const s = sub()
    device(s)
    vi.stubGlobal('localStorage', store)
    store.setItem('eve:avisos:dueno', '1:admin.a')
    await releasePushForOtherOwner('1:supervisor.b')
    expect(s.unsubscribe).toHaveBeenCalledTimes(1)
    expect(store.getItem('eve:avisos:dueno')).toBeNull()
  })

  it('la misma persona que vuelve a entrar los conserva', async () => {
    const s = sub()
    device(s)
    vi.stubGlobal('localStorage', store)
    store.setItem('eve:avisos:dueno', '1:admin.a')
    await releasePushForOtherOwner('1:admin.a')
    expect(s.unsubscribe).not.toHaveBeenCalled()
    expect(store.getItem('eve:avisos:dueno')).toBe('1:admin.a')
  })

  it('si no se sabe de quién son (activados antes de este cambio), se sueltan', async () => {
    const s = sub()
    device(s)
    vi.stubGlobal('localStorage', store)
    await releasePushForOtherOwner('1:admin.a')
    expect(s.unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('sin avisos activados no hace nada', async () => {
    device(null)
    vi.stubGlobal('localStorage', store)
    await expect(releasePushForOtherOwner('1:supervisor.b')).resolves.toBeUndefined()
  })
})
