import { describe, it, expect } from 'vitest'
import { assignmentPlan, recordsText } from './leaderAssignments.js'

const leader = (personCedula, coordinatorCedula) => ({ personCedula, coordinatorCedula })
const all = [leader('a1', 'A'), leader('a2', 'A'), leader('a3', 'A'), leader('b1', 'B'), leader('b2', 'B')]
const leaderIndex = new Map(all.map((l) => [l.personCedula, l]))
const leadersByCoordinator = new Map([
  ['A', all.filter((l) => l.coordinatorCedula === 'A')],
  ['B', all.filter((l) => l.coordinatorCedula === 'B')],
])
const nothing = { coordinators: new Set(), loose: new Set() }
const plan = (selected, mine = nothing, selectedEmpty = []) =>
  assignmentPlan({ selected: new Set(selected), selectedEmpty: new Set(selectedEmpty), leaderIndex, leadersByCoordinator, mine })

describe('assignmentPlan', () => {
  it('algunos líderes de un coordinador van sueltos', () => {
    expect(plan(['a1', 'b1'])).toEqual({ coordinators: [], leaders: ['a1', 'b1'] })
  })

  it('todos los líderes de un coordinador = coordinador completo', () => {
    expect(plan(['a1', 'a2', 'a3', 'b1'])).toEqual({ coordinators: ['A'], leaders: ['b1'] })
  })

  it('cuenta los que el pedagogo ya tenía sueltos para completar al coordinador', () => {
    const mine = { coordinators: new Set(), loose: new Set(['a1']) }
    expect(plan(['a2', 'a3'], mine)).toEqual({ coordinators: ['A'], leaders: [] })
  })

  it('ignora lo que el pedagogo ya ve y cédulas que no son líderes', () => {
    const mine = { coordinators: new Set(['B']), loose: new Set() }
    expect(plan(['b1', 'b2', 'a1', 'zz'], mine)).toEqual({ coordinators: [], leaders: ['a1'] })
  })

  it('coordinadores sin líderes marcados van completos, salvo que ya los tenga', () => {
    const mine = { coordinators: new Set(['C']), loose: new Set() }
    expect(plan([], mine, ['C', 'D'])).toEqual({ coordinators: ['D'], leaders: [] })
  })
})

describe('recordsText', () => {
  it('dice cuántos coordinadores completos y cuántos líderes', () => {
    expect(recordsText([{ kind: 'c' }, { kind: 'c' }, ...Array.from({ length: 70 }, () => ({ kind: 'l' }))])).toBe(
      '2 coordinadores completos y 70 líderes',
    )
    expect(recordsText([{ kind: 'l' }])).toBe('1 líder')
    expect(recordsText([{ kind: 'c' }])).toBe('1 coordinador completo')
  })
})
