import { describe, it, expect } from 'vitest'
import { scopeByGroup, affiliateGroupCode, leaderGroupCode, groupLabel } from './groupScope.js'

const coordinators = [
  { personCedula: 'C1', groupCode: 'G1' },
  { personCedula: 'C2', groupCode: 'G2' },
  { personCedula: 'C3', groupCode: null },
]
const leaders = [
  { personCedula: 'L1', coordinatorCedula: 'C1', coordinator: { groupCode: 'G1' } },
  // Sin la relación coordinator cargada — se resuelve por la lista de coordinadores.
  { personCedula: 'L2', coordinatorCedula: 'C2' },
  { personCedula: 'L3', coordinatorCedula: 'C3', coordinator: { groupCode: null } },
]
const affiliates = [
  { personCedula: 'A1', leaderCedula: 'L1', leader: { coordinatorCedula: 'C1', coordinator: { groupCode: 'G1' } } },
  { personCedula: 'A2', leaderCedula: 'L2', leader: { coordinatorCedula: 'C2' } },
  { personCedula: 'A3', leaderCedula: 'L3', leader: { coordinatorCedula: 'C3', coordinator: { groupCode: null } } },
]

describe('scopeByGroup', () => {
  it('sin grupo elegido devuelve todo tal cual', () => {
    const scoped = scopeByGroup({ coordinators, leaders, affiliates }, '')
    expect(scoped.coordinators).toBe(coordinators)
    expect(scoped.leaders).toBe(leaders)
    expect(scoped.affiliates).toBe(affiliates)
  })

  it('recorta coordinadores, líderes y afiliados al mismo grupo, en cascada', () => {
    const scoped = scopeByGroup({ coordinators, leaders, affiliates }, 'G1')
    expect(scoped.coordinators.map((c) => c.personCedula)).toEqual(['C1'])
    expect(scoped.leaders.map((l) => l.personCedula)).toEqual(['L1'])
    expect(scoped.affiliates.map((a) => a.personCedula)).toEqual(['A1'])
  })

  it('resuelve el grupo por la lista de coordinadores cuando la relación no viene cargada', () => {
    const scoped = scopeByGroup({ coordinators, leaders, affiliates }, 'G2')
    expect(scoped.leaders.map((l) => l.personCedula)).toEqual(['L2'])
    expect(scoped.affiliates.map((a) => a.personCedula)).toEqual(['A2'])
  })

  it('un coordinador sin grupo no se cuela en ningún grupo', () => {
    for (const code of ['G1', 'G2']) {
      const scoped = scopeByGroup({ coordinators, leaders, affiliates }, code)
      expect(scoped.affiliates.find((a) => a.personCedula === 'A3')).toBeUndefined()
    }
  })

  it('funciona con solo afiliados (informes que no usan la lista de coordinadores)', () => {
    const scoped = scopeByGroup({ affiliates }, 'G1')
    expect(scoped.affiliates.map((a) => a.personCedula)).toEqual(['A1'])
    expect(scoped.coordinators).toEqual([])
  })
})

describe('transferir un coordinador de grupo', () => {
  it('sus líderes y afiliados se van con él, sin tocar nada más', () => {
    // Lo que devuelve el backend después de mover C2 de G2 a G1: solo cambia
    // el groupCode del coordinador — líderes y afiliados no guardan grupo propio.
    const moved = coordinators.map((c) => (c.personCedula === 'C2' ? { ...c, groupCode: 'G1' } : c))
    const scoped = scopeByGroup({ coordinators: moved, leaders, affiliates }, 'G1')
    expect(scoped.coordinators.map((c) => c.personCedula)).toEqual(['C1', 'C2'])
    expect(scoped.leaders.map((l) => l.personCedula)).toEqual(['L1', 'L2'])
    expect(scoped.affiliates.map((a) => a.personCedula)).toEqual(['A1', 'A2'])
    expect(scopeByGroup({ coordinators: moved, leaders, affiliates }, 'G2').affiliates).toEqual([])
  })
})

describe('helpers', () => {
  it('leaderGroupCode / affiliateGroupCode', () => {
    expect(leaderGroupCode(leaders[0])).toBe('G1')
    expect(affiliateGroupCode(affiliates[2])).toBeNull()
  })

  it('groupLabel muestra el nombre del grupo, o el código si no se conoce', () => {
    const groups = [{ code: 'G1', name: 'Grupo Norte' }]
    expect(groupLabel(groups, '')).toBe('Todos los grupos')
    expect(groupLabel(groups, 'G1')).toBe('Grupo Norte')
    expect(groupLabel(groups, 'G9')).toBe('G9')
  })
})
