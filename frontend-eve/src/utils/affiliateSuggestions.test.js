import { describe, it, expect } from 'vitest'
import { isFree, groupSuggestions, suggestionStatus, shareText, bulkAssignedText } from './affiliateSuggestions.js'

const leader = (cedula, neighborhood, matching, extra = {}) => ({
  leaderCedula: cedula,
  leaderName: `LIDER ${cedula}`,
  neighborhood,
  matching,
  total: 50,
  pedagogo: null,
  closedBy: null,
  ...extra,
})

describe('Sugerido de Pedagogía de Afiliados', () => {
  const leaders = [
    leader('1', 'LAS DELICIAS', 10),
    leader('2', 'Las Delicias ', 30, { pedagogo: { cedula: 'p', name: 'PEDRO' } }),
    leader('3', 'LAS DELICIAS 2', 5, { closedBy: { roundId: 3, roundName: 'Ronda 3' } }),
  ]

  it('agrupa por barrio exacto (sin importar mayúsculas ni espacios) y pone primero el que más afiliados reúne', () => {
    const groups = groupSuggestions(leaders)
    expect(groups.map((g) => [g.name, g.leaders.length, g.matching])).toEqual([
      ['LAS DELICIAS', 2, 40],
      ['LAS DELICIAS 2', 1, 5],
    ])
  })

  it('"solo sin pedagogo" deja fuera a los que ya ve alguien y a los que pasaron a otra ronda', () => {
    expect(leaders.map(isFree)).toEqual([true, false, false])
    expect(groupSuggestions(leaders, { onlyFree: true }).map((g) => g.leaders.map((l) => l.leaderCedula))).toEqual([['1']])
  })

  it('dice en qué está cada líder en esta ronda', () => {
    expect(leaders.map((l) => suggestionStatus(l).text)).toEqual(['Sin pedagogo en esta ronda', 'Lo ve PEDRO', 'Ya está en Ronda 3'])
    expect(shareText(leaders[1])).toBe('30 de 50 afiliados viven aquí')
  })

  it('resume lo que se asignó', () => {
    expect(bulkAssignedText({ assigned: 3, skipped: 0, closed: 0 })).toBe('Se asignaron 3 líderes.')
    expect(bulkAssignedText({ assigned: 1, skipped: 3, closed: 1 })).toBe(
      'Se asignó 1 líder. 2 ya tenían pedagogo en esta ronda. 1 ya está en una ronda más nueva.',
    )
  })
})
