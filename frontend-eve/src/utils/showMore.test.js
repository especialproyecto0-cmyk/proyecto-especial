import { describe, it, expect } from 'vitest'
import { sliceForShowMore, chipOptions, applyChip } from './showMore.js'

const items = Array.from({ length: 45 }, (_, i) => ({ id: i, done: i % 3 === 0 }))
const defs = [
  { id: 'done', label: 'Listos', match: (x) => x.done },
  { id: 'none', label: 'Nunca', match: () => false },
]

describe('sliceForShowMore', () => {
  it('muestra los primeros y dice cuántos faltan', () => {
    const { visible, remaining } = sliceForShowMore(items, 20)
    expect(visible).toHaveLength(20)
    expect(visible[0].id).toBe(0)
    expect(remaining).toBe(25)
  })
  it('si caben todos, no falta ninguno (y es la misma lista)', () => {
    const short = items.slice(0, 5)
    expect(sliceForShowMore(short, 20)).toEqual({ visible: short, remaining: 0 })
  })
})

describe('chipOptions / applyChip', () => {
  it('Todos primero con el total; opciones vacías no aparecen', () => {
    expect(chipOptions(items, defs, 'all')).toEqual([
      { id: 'all', label: 'Todos', count: 45 },
      { id: 'done', label: 'Listos', count: 15 },
    ])
  })
  it('la opción activa se queda aunque quede en 0', () => {
    expect(chipOptions(items, defs, 'none').map((o) => o.id)).toEqual(['all', 'done', 'none'])
  })
  it('filtra por la opción activa; "all" o desconocida = todos', () => {
    expect(applyChip(items, defs, 'done')).toHaveLength(15)
    expect(applyChip(items, defs, 'all')).toBe(items)
  })
})
