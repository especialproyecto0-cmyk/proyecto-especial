import { describe, it, expect } from 'vitest'
import { countByPerson, topPeopleWithOther } from './chartData.js'

const coordOf = (a) => (a.coord ? { cedula: a.coord, name: a.name } : null)

describe('countByPerson', () => {
  it('cuenta por cédula: dos homónimos son dos personas distintas', () => {
    const rows = countByPerson(
      [
        { coord: '111', name: 'JUAN PEREZ' },
        { coord: '111', name: 'JUAN PEREZ' },
        { coord: '222', name: 'JUAN PEREZ' },
      ],
      coordOf,
    )
    expect(rows).toEqual([
      { id: '111', label: 'JUAN PEREZ', value: 2 },
      { id: '222', label: 'JUAN PEREZ', value: 1 },
    ])
  })

  it('ignora a quien no tiene persona asociada', () => {
    expect(countByPerson([{ coord: null }], coordOf)).toEqual([])
  })
})

describe('topPeopleWithOther', () => {
  it('ordena de mayor a menor y deja el resto en "Otros" (sin id: no abre ficha)', () => {
    const rows = topPeopleWithOther(
      [
        { id: '1', label: 'A', value: 1 },
        { id: '2', label: 'B', value: 5 },
        { id: '3', label: 'C', value: 3 },
      ],
      2,
    )
    expect(rows).toEqual([
      { id: '2', label: 'B', value: 5 },
      { id: '3', label: 'C', value: 3 },
      { label: 'Otros', value: 1 },
    ])
  })

  it('a dos homónimos en el top les agrega el final de la cédula para distinguirlos', () => {
    const rows = topPeopleWithOther([
      { id: '1000111', label: 'JUAN PEREZ', value: 2 },
      { id: '2000222', label: 'JUAN PEREZ', value: 1 },
      { id: '3', label: 'ANA', value: 1 },
    ])
    expect(rows.map((r) => r.label)).toEqual(['JUAN PEREZ · 0111', 'ANA', 'JUAN PEREZ · 0222'])
  })
})
