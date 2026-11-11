import { describe, expect, it } from 'vitest'
import {
  coordinatorFirstName,
  helperCountsText,
  helperLacksPhotosText,
  helperShareText,
  helperStatus,
  helpersSummaryText,
  whatsappLink,
} from './coordinatorHelpers.js'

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
    // Campaña discreta (ver utils/look.js): sin «en EVE»
    expect(helperShareText({ name: 'MARÍA PÉREZ', username: 'u', password: 'p' }, 'https://registro.com', true)).toBe(
      'Hola María, para digitar como mi ayudante:\nEntra a https://registro.com\nUsuario: u\nContraseña: p',
    )
    expect(whatsappLink('a b\nc')).toBe('https://wa.me/?text=a%20b%0Ac')
  })
})

describe('el ayudante y la foto obligatoria', () => {
  it('el primer nombre del coordinador', () => {
    expect(coordinatorFirstName('CARLOS RUIZ ORTIZ')).toBe('Carlos')
    expect(coordinatorFirstName('')).toBe('El coordinador')
  })

  it('el aviso de la lista: las fotos las toma el coordinador', () => {
    expect(helperLacksPhotosText(3, 'Carlos')).toBe(
      'A 3 de los líderes de Carlos les falta la foto. Sin foto no se les puede digitar: Carlos se la toma desde su celular.',
    )
    expect(helperLacksPhotosText(1, 'Carlos')).toBe(
      'A 1 de los líderes de Carlos le falta la foto. Sin foto no se le puede digitar: Carlos se la toma desde su celular.',
    )
  })
})

describe('«Tus ayudantes para digitar» cerrado', () => {
  const now = new Date('2026-11-10T20:00:00Z')
  const online = { lastSeenAt: '2026-11-10T19:59:40Z' }
  const away = { lastSeenAt: '2026-11-10T15:00:00Z' }

  it('cuántos están en línea y cuánto digitaron hoy', () => {
    expect(helpersSummaryText([{ ...online, today: 24 }, { ...online, today: 40 }, { ...away, today: 0 }], now)).toBe(
      '● 2 en línea · hoy digitaron 64',
    )
  })

  it('nadie en línea ni nada hoy; uno solo; el suspendido no cuenta como en línea', () => {
    expect(helpersSummaryText([{ ...away }, { ...away }], now)).toBe('Nadie en línea · hoy no han digitado')
    expect(helpersSummaryText([{ ...away, today: 5 }], now)).toBe('Nadie en línea · hoy digitó 5')
    expect(helpersSummaryText([{ ...online, suspended: true }], now)).toBe('Nadie en línea · hoy no ha digitado')
  })
})
