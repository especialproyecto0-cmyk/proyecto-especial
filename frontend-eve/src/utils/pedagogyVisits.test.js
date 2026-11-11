import { describe, it, expect } from 'vitest'
import { myVisitsText } from './pedagogyUtils.js'

describe('Pedagogo con el historial apagado: sus propias visitas', () => {
  const now = new Date('2026-11-11T15:00:00Z')
  it('ninguna, una o varias, con la última fecha', () => {
    expect(myVisitsText({ count: 0, lastAt: null }, now)).toEqual({ title: 'Todavía no lo has visitado', last: null })
    expect(myVisitsText({ count: 1, lastAt: '2026-11-03T15:00:00Z' }, now)).toEqual({
      title: 'Tú lo visitaste 1 vez',
      last: 'Fue el 3 de noviembre.',
    })
    expect(myVisitsText({ count: 2, lastAt: '2026-11-04T02:00:00Z' }, now)).toEqual({
      title: 'Tú lo visitaste 2 veces',
      last: 'La última, el 3 de noviembre.',
    })
  })
  it('de otro año, con el año', () => {
    expect(myVisitsText({ count: 3, lastAt: '2025-12-20T15:00:00Z' }, now).last).toBe('La última, el 20 de diciembre de 2025.')
    expect(myVisitsText(null, now).title).toBe('Todavía no lo has visitado')
  })
})
