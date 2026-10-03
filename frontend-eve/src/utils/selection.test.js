import { describe, it, expect } from 'vitest'
import { toggleOne, toggleAllVisible, allVisibleSelected } from './selection.js'

describe('toggleOne', () => {
  it('marca y desmarca, sin tocar el Set original', () => {
    const start = new Set(['a'])
    const added = toggleOne(start, 'b')
    expect([...added].sort()).toEqual(['a', 'b'])
    expect([...toggleOne(added, 'a')]).toEqual(['b'])
    expect([...start]).toEqual(['a'])
  })
})

describe('toggleAllVisible', () => {
  it('marca todos los visibles y conserva lo marcado antes con otro filtro', () => {
    expect([...toggleAllVisible(new Set(['x']), ['a', 'b'])].sort()).toEqual(['a', 'b', 'x'])
  })

  it('si ya estaban todos los visibles, los desmarca (y deja los otros)', () => {
    expect([...toggleAllVisible(new Set(['a', 'b', 'x']), ['a', 'b'])]).toEqual(['x'])
  })

  it('si solo algunos visibles estaban, completa el resto', () => {
    expect([...toggleAllVisible(new Set(['a']), ['a', 'b'])].sort()).toEqual(['a', 'b'])
  })
})

describe('allVisibleSelected', () => {
  it('una lista vacía nunca cuenta como "todos marcados" (el botón dice Seleccionar)', () => {
    expect(allVisibleSelected(new Set(['a']), [])).toBe(false)
    expect(allVisibleSelected(new Set(['a', 'b']), ['a', 'b'])).toBe(true)
  })
})
