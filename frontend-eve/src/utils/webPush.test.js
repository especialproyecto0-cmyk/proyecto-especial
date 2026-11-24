import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Al salir, este equipo deja de recibir los avisos de esa cuenta (hallazgo n.º 20)
const post = vi.fn(async () => ({ data: {} }))
vi.mock('../api/axios.js', () => ({ default: { post: (...args) => post(...args), get: vi.fn() } }))
const { forgetPushOnLogout } = await import('./webPush.js')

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
