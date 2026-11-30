import { describe, it, expect } from 'vitest'
import { endsCurrentSession } from './axios.js'

// Hallazgo n.º 67: un 401 que llega tarde de una sesión anterior de la misma pestaña no saca a quien entró después.
describe('endsCurrentSession', () => {
  const base = { url: '/affiliates', status: 401, requestToken: 'A', currentToken: 'A' }

  it('un 401 del pase de ahora sí saca (sesión que terminó de verdad)', () => {
    expect(endsCurrentSession(base)).toBe(true)
  })

  it('un 401 de un pase viejo (ya entró otra persona) no saca a la de ahora', () => {
    expect(endsCurrentSession({ ...base, requestToken: 'A', currentToken: 'B' })).toBe(false)
  })

  it('un 401 que llega después de salir (ya no hay pase) no hace nada', () => {
    expect(endsCurrentSession({ ...base, requestToken: 'A', currentToken: null })).toBe(false)
  })

  it('al entrar, el código del Super Admin o salir: nunca saca (lo muestra la pantalla de entrada)', () => {
    for (const url of ['/auth/login', '/auth/login/code', '/auth/logout', '/transport/push/unsubscribe']) {
      expect(endsCurrentSession({ ...base, url })).toBe(false)
    }
  })

  it('otros estados (403, 500) no sacan', () => {
    expect(endsCurrentSession({ ...base, status: 403 })).toBe(false)
    expect(endsCurrentSession({ ...base, status: 500 })).toBe(false)
  })
})
