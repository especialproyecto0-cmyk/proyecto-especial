import { describe, it, expect } from 'vitest'
import {
  assignKind,
  assignmentRecords,
  completeByCoordinator,
  holdersByLeader,
  holdingSummary,
  holdings,
  movedText,
  removedText,
} from './digitizerAssignments.js'

const leaders = [
  { cedula: 'L1', coordinatorCedula: 'J' },
  { cedula: 'L2', coordinatorCedula: 'J' },
  { cedula: 'L3', coordinatorCedula: 'M' },
]
const ana = {
  personCedula: 'DIG-1',
  name: 'Ana',
  scope: { affiliates: true },
  leaders: 3,
  started: 1,
  assignments: [
    { id: 1, kind: 'coordinator', coordinatorCedula: 'J', name: 'Juan', leaders: 2, typed: 40 },
    { id: 2, kind: 'leader', leaderCedula: 'L3', name: 'Luz', coordinatorCedula: 'M', coordinatorName: 'María', typed: 3 },
  ],
}
const diana = {
  personCedula: 'DIG-2',
  name: 'Diana',
  scope: { leaders: true },
  assignments: [
    { id: 3, kind: 'coordinator', coordinatorCedula: 'M', name: 'María', leaders: 1, typed: 2 },
    { id: 4, kind: 'coordinator', coordinatorCedula: 'J', name: 'Juan', leaders: 2, typed: 0 },
  ],
}
const camila = { personCedula: 'DIG-3', name: 'Camila', scope: { affiliates: true }, leaders: 0, started: 0, assignments: [] }

describe('digitadores — asignaciones', () => {
  it('a quién se le asigna: afiliados, líderes o nada', () => {
    expect(assignKind({ affiliates: true, leaders: true })).toBe('affiliates')
    expect(assignKind({ leaders: true })).toBe('leaders')
    expect(assignKind({ coordinators: true })).toBeNull()
  })

  it('lo que tiene cada uno', () => {
    const mine = holdings(ana)
    expect([...mine.coordinators]).toEqual(['J'])
    expect([...mine.loose]).toEqual(['L3'])
    expect(holdings(null).coordinators.size).toBe(0)
  })

  it('quién ve a cada líder: por su coordinador completo o suelto, solo los del mismo tipo', () => {
    const map = holdersByLeader([ana, diana, camila], leaders)
    expect(map.get('L1')).toEqual(['Ana'])
    expect(map.get('L3')).toEqual(['Ana'])
    expect(holdersByLeader([ana, diana], leaders, 'leaders').get('L3')).toEqual(['Diana'])
    expect(completeByCoordinator([ana, diana]).get('J')).toEqual(['Ana'])
    expect(completeByCoordinator([ana, diana], 'leaders').get('J')).toEqual(['Diana'])
  })

  it('la tarjeta: cuántos líderes, cómo, y en cuántos empezó', () => {
    expect(holdingSummary(ana)).toEqual({
      title: '3 líderes',
      detail: '1 coordinador completo · 1 líder suelto',
      started: 'empezó en 1 de 3',
      percent: 33,
    })
    expect(holdingSummary(camila)).toEqual({ empty: true })
    expect(holdingSummary(diana)).toEqual({ title: '2 coordinadores completos', detail: 'María y Juan · digita sus líderes' })
    expect(holdingSummary({ scope: { coordinators: true }, assignments: [] })).toBeNull()
  })

  it('las filas de «Asignados»', () => {
    const rows = assignmentRecords([ana])
    expect(rows.map((r) => [r.kind, r.id, r.digitizerName])).toEqual([
      ['c', 1, 'Ana'],
      ['l', 2, 'Ana'],
    ])
    expect(rows[1]).toMatchObject({ leaderName: 'Luz', coordinatorName: 'María', typed: 3 })
  })

  it('después de pasar y de quitar', () => {
    const rows = assignmentRecords([ana])
    expect(movedText(rows, camila)).toBe('Se pasaron 1 coordinador completo y 1 líder de Ana a Camila.')
    expect(movedText(rows, diana, 1)).toBe(
      'Se pasó 1 coordinador completo de Ana a Diana. 1 líder suelto se quedó donde estaba: Diana digita líderes y se le dan coordinadores completos.',
    )
    expect(removedText(rows.slice(1))).toBe('Se quitó 1 líder. Lo ya digitado no se borra.')
  })
})
