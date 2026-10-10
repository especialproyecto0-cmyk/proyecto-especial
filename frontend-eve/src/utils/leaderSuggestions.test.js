import { describe, it, expect } from 'vitest'
import { groupByNeighborhood, unassignedCount, seenByText, assignedText } from './leaderSuggestions.js'

const leader = (cedula, neighborhood, pedagogos = []) => ({ leaderCedula: cedula, leaderName: `L${cedula}`, neighborhood, pedagogos })
const PEDRO = { cedula: 'p1', name: 'PEDRO PÉREZ' }
const GABY = { cedula: 'p2', name: 'GABY GÓMEZ' }

describe('leaderSuggestions', () => {
  it('agrupa por barrio exacto (sin importar mayúsculas ni espacios) y respeta el orden del servidor', () => {
    const groups = groupByNeighborhood([leader('1', 'BARRIO 1'), leader('2', 'Barrio 1 '), leader('3', 'BARRIO 10')])
    expect(groups.map((g) => [g.name, g.leaders.map((l) => l.leaderCedula)])).toEqual([
      ['BARRIO 1', ['1', '2']],
      ['BARRIO 10', ['3']],
    ])
  })

  it('solo los que no tienen pedagogo, y su cuenta', () => {
    const list = [leader('1', 'A', [PEDRO]), leader('2', 'A'), leader('3', 'B', [GABY])]
    expect(groupByNeighborhood(list, { onlyUnassigned: true }).map((g) => g.leaders.map((l) => l.leaderCedula))).toEqual([['2']])
    expect(unassignedCount(list)).toBe(1)
  })

  it('quién lo ve', () => {
    expect(seenByText([])).toBe('Sin pedagogo')
    expect(seenByText([PEDRO])).toBe('Lo ve PEDRO PÉREZ')
    expect(seenByText([PEDRO, GABY])).toBe('Lo ven PEDRO PÉREZ y GABY GÓMEZ')
  })

  it('resultado de asignar', () => {
    expect(assignedText({ assigned: 1, skipped: 0, covered: 0 })).toBe('Se asignó 1 líder.')
    expect(assignedText({ assigned: 3, skipped: 3, covered: 1 })).toBe(
      'Se asignaron 3 líderes. 1 ya los veía porque tiene a su coordinador. 2 ya los tenía.',
    )
  })
})
