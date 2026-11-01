import { describe, expect, it } from 'vitest'
import { helperCountsText, helperShareText, helperStatus, whatsappLink } from './coordinatorHelpers.js'

const now = new Date('2026-11-10T20:00:00Z')

describe('los ayudantes de un coordinador', () => {
  it('su estado: suspendido, en línea, cuándo entró o que no ha entrado', () => {
    expect(helperStatus({ suspended: true, lastSeenAt: now.toISOString() }, now)).toEqual({ tone: 'muted', text: 'Suspendido' })
    expect(helperStatus({ lastSeenAt: '2026-11-10T19:59:30Z' }, now)).toEqual({ tone: 'online', text: '● En línea' })
    expect(helperStatus({ lastSeenAt: '2026-11-10T18:00:00Z' }, now)).toEqual({ tone: 'muted', text: 'Entró hace 2 h' })
    expect(helperStatus({ lastSeenAt: null }, now)).toEqual({ tone: 'muted', text: 'Todavía no ha entrado' })
  })

  it('lo que lleva digitado', () => {
    expect(helperCountsText({ today: 24, total: 1300 })).toBe('Hoy digitó 24 · en total 1.300')
    expect(helperCountsText({ today: 0, total: 0 })).toBe('Todavía no ha digitado')
  })

  it('el mensaje para pasarle su usuario y su contraseña', () => {
    const text = helperShareText({ name: 'MARÍA PÉREZ', username: 'carlos.ruiz.ay1', password: 'Kx7m29pq' }, 'https://eve.app')
    expect(text).toBe(
      'Hola María, para digitar en EVE como mi ayudante:\nEntra a https://eve.app\nUsuario: carlos.ruiz.ay1\nContraseña: Kx7m29pq',
    )
    // Sin nombre propio no saluda con «Ayudante»
    expect(helperShareText({ name: 'AYUDANTE 2 DE CARLOS RUIZ', username: 'u', password: 'p' }, 'x').split('\n')[0]).toBe(
      'Hola, para digitar en EVE como mi ayudante:',
    )
    expect(whatsappLink('a b\nc')).toBe('https://wa.me/?text=a%20b%0Ac')
  })
})
