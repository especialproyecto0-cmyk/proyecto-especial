import { describe, expect, it } from 'vitest'
import {
  cedulasFromText,
  leaderDigitCell,
  leaderDigitTag,
  leaderInviteText,
  leaderMessage,
  leadersDigitNotice,
  leaderUsesDigit,
  shortDay,
  typedText,
  whatsappLink,
} from './leaderDigit.js'
import { correctedByVerifierText, correctedText, typedByText, typistName } from './coordinatorTeam.js'
import { leaderTotalsText } from './coordinatorLists.js'

// El líder que digita su propia gente (punto 91)

const until = '2026-11-30T23:00:00Z' // 30 nov, 6:00 p. m. en Colombia

describe('lo que ve el coordinador', () => {
  it('la etiqueta de cada líder', () => {
    expect(leaderDigitTag({ state: 'open', until })).toEqual({ tone: 'green', text: 'Puede digitar · hasta el 30 nov' })
    expect(leaderDigitTag({ state: 'open', until: null })).toEqual({ tone: 'green', text: 'Puede digitar' })
    expect(leaderDigitTag({ state: 'closed', until })).toEqual({ tone: 'gray', text: 'Se le cerró el plazo para digitar' })
    expect(leaderDigitTag({ state: 'off' })).toBeNull()
    expect(leaderDigitTag(undefined)).toBeNull()
  })

  it('el aviso de arriba, solo si alguno puede', () => {
    const leaders = [{ leaderDigit: { state: 'open' } }, { leaderDigit: { state: 'open' } }, { leaderDigit: { state: 'off' } }, {}]
    expect(leadersDigitNotice(leaders)).toBe(
      '2 de tus líderes pueden digitar su propia gente. Tú también puedes seguir digitando para ellos.',
    )
    expect(leadersDigitNotice([{ leaderDigit: { state: 'open' } }])).toBe(
      '1 de tus líderes puede digitar su propia gente. Tú también puedes seguir digitando para él.',
    )
    expect(leadersDigitNotice([{ leaderDigit: { state: 'closed' } }])).toBe('')
  })

  it('quién digitó: el líder sale con «(líder)»', () => {
    const leader = { username: 'pedro.gomez', name: 'PEDRO GÓMEZ', gone: false, kind: 'leader' }
    expect(typistName(leader)).toBe('Pedro Gómez (líder)')
    expect(typedByText(leader)).toBe('Lo digitó Pedro Gómez (líder)')
    expect(typistName({ name: 'MARÍA PÉREZ', kind: 'helper' })).toBe('María Pérez')
    expect(correctedText({ name: 'PEDRO GÓMEZ', role: 'leader' })).toBe('Lo corrigió Pedro Gómez (líder)')
    expect(correctedByVerifierText({ name: 'PEDRO GÓMEZ', role: 'leader' })).toBe('Lo corrigió Pedro Gómez (líder)')
  })
})

describe('lo que ve el líder', () => {
  it('el aviso de «Mis afiliados»', () => {
    expect(leaderInviteText({ digit: 'open', digitUntil: until })).toBe('Ya puedes digitar tu gente, hasta el 30 nov.')
    expect(leaderInviteText({ digit: 'open', digitUntil: null })).toBe('Ya puedes digitar tu gente.')
    expect(leaderInviteText({ digit: 'closed', digitUntil: until })).toBe('')
  })

  it('cuándo entra a la pantalla con pestañas', () => {
    const self = { cedula: '1', typedBefore: false }
    expect(leaderUsesDigit({ digit: 'open', leaderSelf: self })).toBe(true)
    expect(leaderUsesDigit({ digit: 'closed', leaderSelf: self })).toBe(true)
    expect(leaderUsesDigit({ digit: 'off', leaderSelf: self })).toBe(false)
    // Ya digitó y su coordinador ve lo que no entró: sigue viendo «Lo que no entró»
    expect(leaderUsesDigit({ digit: 'off', showRejected: true, leaderSelf: { ...self, typedBefore: true } })).toBe(true)
    // Le quedó algo guardado sin señal
    expect(leaderUsesDigit({ digit: 'off', leaderSelf: self }, { queued: 2 })).toBe(true)
    expect(leaderUsesDigit(null)).toBe(false)
  })

  it('sus totales: lo demás lo agregaron su coordinador o el admin', () => {
    const leader = { inBase: 10, inBaseByMe: 4, helpers: [] }
    expect(leaderTotalsText(leader, { self: true })).toBe(
      '10 afiliados en la base · 4 los digitaste tú · 6 los agregaron tu coordinador o el admin',
    )
    expect(leaderTotalsText({ inBase: 0 }, { self: true })).toBe('Todavía no tienes afiliados en la base')
  })
})

describe('lo del Admin', () => {
  it('la columna «Digitar»', () => {
    expect(leaderDigitCell({ state: 'open', until: null, source: 'own' })).toEqual({ tone: 'ok', title: 'Puede', sub: 'sin fecha límite' })
    expect(leaderDigitCell({ state: 'open', until, source: 'trusted' }).sub).toMatch(/^por su coordinador de confianza · hasta el 30 nov/)
    expect(leaderDigitCell({ state: 'closed', until }).title).toBe('Se cerró el plazo')
    expect(leaderDigitCell({ state: 'off', source: 'manualOff' })).toMatchObject({
      title: 'No puede',
      sub: 'Apagado a mano (su coordinador es de confianza)',
    })
  })

  it('lo que digitó él', () => {
    expect(typedText({ inBase: 12, toVerify: 5, notIn: 1 })).toBe('12 en la base · 5 por revisar · 1 no entró')
    expect(typedText({ inBase: 0, toVerify: 0, notIn: 0 })).toBe('Nada todavía')
  })

  it('las cédulas que se pegan o vienen de un Excel', () => {
    expect(cedulasFromText('1.234.567\n98765432, 98765432; abc 12 1234567890123')).toEqual(['1234567', '98765432', '1234567890123'])
    expect(cedulasFromText('')).toEqual([])
  })

  it('el mensaje de WhatsApp, con y sin contraseña, y sin «EVE» en una campaña discreta', () => {
    const fresh = leaderMessage({
      name: 'JULIÁN PAZ',
      username: 'julian.paz',
      password: 'clave-de-prueba',
      until,
      link: 'https://ejemplo.app',
    })
    expect(fresh.split('\n')).toEqual([
      expect.stringMatching(/^Hola Julián, ya puedes agregar a tu gente desde tu celular en EVE, hasta el 30 nov/),
      'Entra a: https://ejemplo.app',
      'Usuario: julian.paz',
      'Contraseña: clave-de-prueba',
      'Toca «Digitar» y agrega a cada persona con su cédula.',
    ])
    const known = leaderMessage({
      name: 'ELENA SUÁREZ',
      username: 'elena.suarez',
      until: null,
      link: 'https://ejemplo.app',
      discreet: true,
    })
    expect(known).toContain('en la app.')
    expect(known).not.toContain('EVE')
    expect(known).toContain('Entra con tu contraseña de siempre.')
  })

  it('el enlace de WhatsApp: al celular si es un celular colombiano', () => {
    expect(whatsappLink('300 123 4567', 'hola')).toBe('https://wa.me/573001234567?text=hola')
    expect(whatsappLink('573001234567', 'hola')).toBe('https://wa.me/573001234567?text=hola')
    expect(whatsappLink('6053334455', 'hola')).toBe('https://wa.me/?text=hola')
    expect(whatsappLink(null, 'a b')).toBe('https://wa.me/?text=a%20b')
  })

  it('la fecha corta', () => {
    expect(shortDay(until)).toBe('30 nov')
    expect(shortDay(null)).toBe('')
  })
})
