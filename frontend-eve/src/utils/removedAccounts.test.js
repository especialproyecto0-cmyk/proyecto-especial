import { describe, expect, it } from 'vitest'
import { deleteNote, removedDate, removedSummary } from './removedAccounts.js'

describe('Eliminados · cómo se ve cada cuenta', () => {
  const now = new Date('2026-11-17T12:00:00Z')

  it('la fecha en Colombia, corta o larga, con el año solo si fue otro', () => {
    expect(removedDate('2026-10-03T15:00:00Z', { now })).toBe('3 de oct')
    expect(removedDate('2026-10-03T15:00:00Z', { long: true, now })).toBe('3 de octubre')
    expect(removedDate('2025-10-03T15:00:00Z', { now })).toBe('3 de oct de 2025')
    // 10:00 p. m. del 30 de septiembre en Colombia (ya 1 de octubre en UTC)
    expect(removedDate('2026-10-01T03:00:00Z', { now })).toBe('30 de sept')
    expect(removedDate(null)).toBe('')
    expect(removedDate('no es fecha')).toBe('')
  })

  it('lo que hizo y lo que tenía, en una línea', () => {
    expect(removedSummary({ did: ['42 visitas'], assigned: ['3 coordinadores'] })).toBe('42 visitas · 3 coordinadores')
    expect(removedSummary({ did: ['Solo consultaba'], assigned: [] })).toBe('Solo consultaba')
    expect(removedSummary({ did: [], assigned: [] })).toBe('')
    expect(removedSummary(null)).toBe('')
  })
})

describe('Eliminados · qué dice la ventana de eliminar', () => {
  it('una de staff queda en Eliminados; un líder vuelve con credenciales; un digitador, en Digitadores', () => {
    expect(deleteNote(['pedagogo'])).toEqual([
      'Su cuenta queda en «Eliminados»: si vuelve, la recuperas con su mismo usuario, su historial y lo que tenía asignado.',
    ])
    expect(deleteNote(['leader'])).toEqual(['Si vuelve, le das credenciales otra vez y sigue con su historial.'])
    expect(deleteNote(['digitador'])[0]).toContain('Cargas › Digitadores › «Eliminados»')
  })

  it('varias, mezcladas, dicen qué pasa con cada grupo', () => {
    const notes = deleteNote(['pedagogo', 'leader', 'coordinator'])
    expect(notes[0]).toMatch(/^Las de staff quedan en «Eliminados»/)
    expect(notes[1]).toBe('A líderes y coordinadores, si vuelven, les das credenciales otra vez y siguen con su historial.')
    expect(deleteNote(['viewer', 'llamador'])[0]).toMatch(/^Las cuentas quedan en «Eliminados»/)
    expect(deleteNote(['leader', 'leader'])).toEqual(['Si vuelven, les das credenciales otra vez y siguen con su historial.'])
    expect(deleteNote([])).toEqual([])
  })
})
