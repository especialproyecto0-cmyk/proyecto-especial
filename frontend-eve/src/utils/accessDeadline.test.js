import { describe, it, expect } from 'vitest'
import {
  deadlineFor,
  deadlineProblem,
  deadlineSentence,
  accessLabel,
  accessExpired,
  accessExpiresSoon,
  accessBanner,
  bogotaDateInput,
  timeText,
  untilPhrase,
} from './accessDeadline.js'

// Martes 13/10/2026, 10:15 a. m. en Colombia (15:15 UTC)
const now = new Date('2026-10-13T15:15:00Z')
const iso = (d) => d.toISOString()

describe('plazo de acceso — atajos (hora de Colombia)', () => {
  it('8 horas cuenta desde ahora', () => {
    expect(iso(deadlineFor('8h', now))).toBe('2026-10-13T23:15:00.000Z') // 6:15 p. m.
  })

  it('días y semanas: hasta las 11:59 p. m. de ese día', () => {
    expect(iso(deadlineFor('1d', now))).toBe('2026-10-15T04:59:00.000Z') // miércoles 14, 11:59 p. m.
    expect(iso(deadlineFor('1w', now))).toBe('2026-10-21T04:59:00.000Z') // martes 20
    expect(iso(deadlineFor('2w', now))).toBe('2026-10-28T04:59:00.000Z') // martes 27
    expect(iso(deadlineFor('month', now))).toBe('2026-11-01T04:59:00.000Z') // sábado 31/10
  })

  it('a las 9 p. m. de Colombia ya es otro día en UTC, pero "1 día" sigue siendo mañana', () => {
    const night = new Date('2026-10-14T02:00:00Z') // martes 13, 9:00 p. m.
    expect(iso(deadlineFor('1d', night))).toBe('2026-10-15T04:59:00.000Z')
    expect(bogotaDateInput(night)).toBe('2026-10-13')
  })

  it('fecha y hora exactas', () => {
    expect(iso(deadlineFor('custom', now, { date: '2026-10-24', time: '18:00' }))).toBe('2026-10-24T23:00:00.000Z')
    expect(deadlineFor('custom', now, { date: '', time: '18:00' })).toBeNull()
  })

  it('mínimo 1 hora', () => {
    expect(deadlineProblem(new Date(now.getTime() + 30 * 60000), now)).toBe('El plazo mínimo es 1 hora desde ahora.')
    expect(deadlineProblem(deadlineFor('8h', now), now)).toBe('')
    expect(deadlineProblem(null, now)).toBe('Elige la fecha y la hora.')
  })
})

describe('plazo de acceso — cómo se lee', () => {
  it('la hora', () => {
    expect(timeText(new Date('2026-10-13T23:15:00Z'))).toBe('6:15 p. m.')
    expect(timeText(new Date('2026-10-13T17:05:00Z'))).toBe('12:05 p. m.')
    expect(timeText(new Date('2026-10-14T05:30:00Z'))).toBe('12:30 a. m.')
  })

  it('la frase del diálogo', () => {
    expect(deadlineSentence(deadlineFor('8h', now), now)).toBe('hoy a las 6:15 p. m.')
    expect(deadlineSentence(deadlineFor('1d', now), now)).toBe('mañana a las 11:59 p. m.')
    expect(deadlineSentence(deadlineFor('1w', now), now)).toBe('martes 20/10 a las 11:59 p. m.')
    expect(untilPhrase(deadlineFor('8h', now), now)).toBe('hasta hoy a las 6:15 p. m.')
    expect(untilPhrase(deadlineFor('1w', now), now)).toBe('hasta el martes 20/10 a las 11:59 p. m.')
  })

  it('la etiqueta de la lista', () => {
    expect(accessLabel({ accessUntil: null }, now)).toEqual({ text: 'Sin plazo', tone: 'none' })
    expect(accessLabel({ accessUntil: '2026-10-13T18:35:00Z' }, now)).toEqual({ text: 'Vence en 3 h 20 min', tone: 'soon' })
    expect(accessLabel({ accessUntil: '2026-10-13T15:40:00Z' }, now)).toEqual({ text: 'Vence en 25 min', tone: 'soon' })
    expect(accessLabel({ accessUntil: '2026-10-15T04:59:00Z' }, now)).toEqual({ text: 'Vence mañana a las 11:59 p. m.', tone: 'normal' })
    expect(accessLabel({ accessUntil: '2026-10-21T04:59:00Z' }, now)).toEqual({ text: 'Vence el 20/10', tone: 'normal' })
    expect(accessLabel({ accessUntil: '2026-10-24T23:00:00Z' }, now)).toEqual({ text: 'Vence el 24/10, 6:00 p. m.', tone: 'normal' })
    expect(accessLabel({ accessUntil: '2026-10-13T04:59:00Z' }, now)).toEqual({ text: 'Venció el 12/10, 11:59 p. m.', tone: 'expired' })
  })

  it('vencido y vence pronto', () => {
    expect(accessExpired({ accessUntil: '2026-10-13T15:14:00Z' }, now)).toBe(true)
    expect(accessExpired({ accessUntil: null }, now)).toBe(false)
    expect(accessExpiresSoon({ accessUntil: '2026-10-14T15:00:00Z' }, now)).toBe(true)
    expect(accessExpiresSoon({ accessUntil: '2026-10-14T15:30:00Z' }, now)).toBe(false)
    expect(accessExpiresSoon({ accessUntil: '2026-10-13T15:00:00Z' }, now)).toBe(false) // ya venció
  })

  it('el aviso de arriba: azul con la fecha, naranja con menos de 24 horas', () => {
    expect(accessBanner('2026-10-13T23:15:00Z', now)).toEqual({ tone: 'soon', text: 'Tu acceso vence hoy a las 6:15 p. m.' })
    expect(accessBanner('2026-10-21T04:59:00Z', now)).toEqual({
      tone: 'info',
      text: 'Tu acceso es hasta el martes 20/10 a las 11:59 p. m.',
    })
    expect(accessBanner('2026-10-15T04:59:00Z', now)).toEqual({ tone: 'info', text: 'Tu acceso es hasta mañana a las 11:59 p. m.' })
    expect(accessBanner(null, now)).toBeNull()
    expect(accessBanner('2026-10-13T04:59:00Z', now)).toBeNull() // ya venció
  })
})
