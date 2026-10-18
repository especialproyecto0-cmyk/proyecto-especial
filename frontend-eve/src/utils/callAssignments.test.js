import { describe, it, expect } from 'vitest'
import {
  pickerGroups,
  filterGroups,
  groupKeys,
  assignmentPlan,
  planText,
  assignmentStats,
  assignedGroups,
  undoPlan,
  coordKey,
  idleCallersText,
  assignResultNotice,
  removeQuestion,
  removedText,
} from './callAssignments.js'

// C1 (L1, L2) libre · C2 (L3, L4) con L3 suelto de Lucía · C3 completo de Lina · C4 sin líderes
const coordinators = [
  { cedula: 'C1', name: 'ANA DIAZ', detail: 'Grupo Norte' },
  { cedula: 'C2', name: 'BETO RUIZ' },
  { cedula: 'C3', name: 'CARLA PAZ' },
  { cedula: 'C4', name: 'DORA LUNA' },
]
const leaders = [
  { cedula: 'L1', name: 'LUIS UNO', coordinatorCedula: 'C1' },
  { cedula: 'L2', name: 'LINA DOS', coordinatorCedula: 'C1' },
  { cedula: 'L3', name: 'LEO TRES', coordinatorCedula: 'C2' },
  { cedula: 'L4', name: 'LOLA CUATRO', coordinatorCedula: 'C2' },
  { cedula: 'L5', name: 'LUZ CINCO', coordinatorCedula: 'C3' },
]
const counts = new Map([
  ['L1', 9],
  ['L2', 9],
  ['L3', 5],
  ['L4', 7],
  ['L5', 4],
])
const assignments = [
  {
    id: 1,
    kind: 'coordinator',
    callerCedula: 'LINA',
    coordinatorCedula: 'C3',
    coordinatorName: 'CARLA PAZ',
    leaderCedula: null,
    leaderName: null,
    leaders: 1,
    affiliates: 4,
  },
  {
    id: 2,
    kind: 'leader',
    callerCedula: 'LUCIA',
    coordinatorCedula: 'C2',
    coordinatorName: 'BETO RUIZ',
    leaderCedula: 'L3',
    leaderName: 'LEO TRES',
    leaders: null,
    affiliates: 5,
  },
]
const llamadores = [
  { personCedula: 'LINA', name: 'Lina Llamadora' },
  { personCedula: 'LUCIA', name: 'Lucía Llamadora' },
  { personCedula: 'LUIS', name: 'Luis Llamador' },
]
const groups = pickerGroups({ coordinators, leaders, counts, assignments })
const byKey = (k) => groups.find((g) => g.key === k)

describe('Llamadas › Asignar: qué se puede marcar', () => {
  it('sabe lo libre, lo completo con otro y lo repartido', () => {
    expect(byKey('C1').completable).toBe(true)
    expect(byKey('C2').completable).toBe(false)
    expect(byKey('C2').splitWith).toEqual(['LUCIA'])
    expect(byKey('C2').free.map((l) => l.key)).toEqual(['L4'])
    expect(byKey('C3').wholeTakenBy).toBe('LINA')
    expect(byKey('C3').free).toEqual([])
    expect(byKey('C1').affiliates).toBe(18)
  })

  it('la casilla del coordinador marca solo lo libre; uno sin líderes usa su propia clave', () => {
    const shown = filterGroups(groups, '')
    expect(groupKeys(shown.find((g) => g.key === 'C1')).sort()).toEqual(['L1', 'L2'])
    expect(groupKeys(shown.find((g) => g.key === 'C2'))).toEqual(['L4'])
    expect(groupKeys(shown.find((g) => g.key === 'C3'))).toEqual([])
    expect(groupKeys(shown.find((g) => g.key === 'C4'))).toEqual([coordKey('C4')])
  })

  it('busca por coordinador (todos sus líderes) o por líder (solo ese)', () => {
    expect(filterGroups(groups, 'ana diaz')[0].shown).toHaveLength(2)
    const byLeader = filterGroups(groups, 'lola')
    expect(byLeader.map((g) => g.key)).toEqual(['C2'])
    expect(byLeader[0].shown.map((l) => l.key)).toEqual(['L4'])
  })
})

describe('Llamadas › Asignar: qué se manda', () => {
  it('coordinador entero y libre → completo; parcial o repartido → líderes sueltos', () => {
    const plan = assignmentPlan(groups, new Set(['L1', 'L2', 'L4', coordKey('C4')]))
    expect(plan.coordinatorCedulas.sort()).toEqual(['C1', 'C4'])
    expect(plan.leaderCedulas).toEqual(['L4'])
    expect(plan.affiliates).toBe(25)
    expect(planText(plan)).toBe('2 coordinadores completos + 1 líder suelto (25 afiliados)')
  })

  it('solo algunos líderes de un coordinador libre → sueltos', () => {
    const plan = assignmentPlan(groups, new Set(['L1']))
    expect(plan).toEqual({ coordinatorCedulas: [], leaderCedulas: ['L1'], affiliates: 9 })
    expect(planText(plan)).toBe('1 líder suelto (9 afiliados)')
  })

  it('lo que ya está con otro no se manda aunque venga marcado', () => {
    expect(assignmentPlan(groups, new Set(['L3', 'L5']))).toEqual({ coordinatorCedulas: [], leaderCedulas: [], affiliates: 0 })
    expect(planText({ coordinatorCedulas: [], leaderCedulas: [], affiliates: 0 })).toBe('')
  })
})

describe('Llamadas › cifras y asignados', () => {
  it('cifras de arriba', () => {
    expect(assignmentStats({ assignments, llamadores, leaders })).toEqual({ affiliates: 9, callersWith: 2, callers: 3, leadersWithout: 3 })
  })

  it('por llamador: también el que no tiene nada', () => {
    const g = assignedGroups({ assignments, llamadores, groupBy: 'caller' })
    expect(g.map((x) => x.label)).toEqual(['Lina Llamadora', 'Lucía Llamadora', 'Luis Llamador'])
    expect(g[0].countText).toBe('1 coordinador completo · 4 afiliados')
    expect(g[2].empty).toBe(true)
    expect(g[2].countText).toMatch(/no ve a ningún afiliado/)
  })

  it('por coordinador, y la búsqueda deja solo lo que coincide', () => {
    const g = assignedGroups({ assignments, llamadores, groupBy: 'coordinator' })
    expect(g.map((x) => x.label)).toEqual(['BETO RUIZ', 'CARLA PAZ'])
    expect(g.map((x) => x.countText)).toEqual(['1 líder suelto · 5 afiliados', 'Completo · 4 afiliados'])
    expect(assignedGroups({ assignments, llamadores, groupBy: 'caller', query: 'leo' }).map((x) => x.label)).toEqual(['Lucía Llamadora'])
  })

  it('deshacer vuelve a asignar lo mismo a cada llamador', () => {
    expect(undoPlan(assignments)).toEqual([
      { callerCedula: 'LINA', coordinatorCedulas: ['C3'], leaderCedulas: [] },
      { callerCedula: 'LUCIA', coordinatorCedulas: [], leaderCedulas: ['L3'] },
    ])
  })
})

describe('Llamadas › avisos', () => {
  const nameOf = (c) => ({ LINA: 'Lina', LUCIA: 'Lucía' })[c]

  it('quién no tiene nada', () => {
    expect(idleCallersText([])).toBe('')
    expect(idleCallersText(['Luis'])).toBe('Luis no tiene nada asignado: no ve a ningún afiliado.')
    expect(idleCallersText(['Luis', 'Ana'])).toBe('Luis y Ana no tienen nada asignado: no ven a ningún afiliado.')
    expect(idleCallersText(['A', 'B', 'C', 'D'])).toBe('4 llamadores no tienen nada asignado (A, B, C…): no ven a ningún afiliado.')
  })

  it('lo que respondió el servidor al asignar', () => {
    expect(assignResultNotice({ assigned: 2, skipped: [] }, '2 líderes sueltos (18 afiliados)', 'Lina')).toEqual({
      text: 'Listo: 2 líderes sueltos (18 afiliados) para Lina.',
    })
    const skipped = [{ name: 'LEO TRES', reason: 'ya está con Lucía' }]
    expect(assignResultNotice({ assigned: 1, skipped }, 'x', 'Lina').text).toBe(
      'Se asignó 1 a Lina. No se pudo con LEO TRES (ya está con Lucía).',
    )
    expect(assignResultNotice({ assigned: 0, skipped }, 'x', 'Lina')).toEqual({
      text: 'No se pudo con LEO TRES (ya está con Lucía).',
      error: true,
    })
  })

  it('quitar una o varias', () => {
    expect(removeQuestion([assignments[0]], nameOf)).toBe(
      '¿Quitarle a Lina el coordinador CARLA PAZ completo? Dejará de ver esos 4 afiliados.',
    )
    expect(removeQuestion(assignments, nameOf)).toBe('¿Quitar 2 asignaciones de 2 llamadores (9 afiliados)? Dejarán de ver esos afiliados.')
    expect(removedText([assignments[1]], nameOf)).toBe('Se le quitó a Lucía el líder LEO TRES.')
    expect(removedText(assignments, nameOf)).toBe('Se quitaron 2 asignaciones (9 afiliados).')
  })
})
