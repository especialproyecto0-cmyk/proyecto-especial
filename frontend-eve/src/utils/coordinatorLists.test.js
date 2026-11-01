import { describe, expect, it } from 'vitest'
import {
  draftChipOptions,
  draftMatchesChip,
  leaderChipOptions,
  leaderMatchesChip,
  leaderTotals,
  leaderTotalsText,
  pendingText,
} from './coordinatorLists.js'

const leaders = [
  { cedula: '1', sent: 20, toVerify: 3, returned: 1, notIn: 1, inBase: 30, inBaseByMe: 20 },
  { cedula: '2', sent: 0, toVerify: 0, returned: 0, notIn: 0, inBase: 5, inBaseByMe: 0 },
  { cedula: '3', sent: 4, toVerify: 4, returned: 0, notIn: null, inBase: 0, inBaseByMe: 0 },
]

describe('sus líderes', () => {
  it('los filtros con su cuenta (sin los vacíos, y «No entraron» solo si lo ve)', () => {
    expect(leaderChipOptions(leaders)).toEqual([
      { id: 'all', label: 'Todos', count: 3 },
      { id: 'toVerify', label: 'Por verificar', count: 2 },
      { id: 'returned', label: 'Por corregir', count: 1 },
      { id: 'empty', label: 'Sin digitar', count: 1 },
    ])
    expect(leaderChipOptions(leaders, { showNotIn: true }).map((c) => c.id)).toContain('notIn')
    expect(leaders.filter((l) => leaderMatchesChip(l, 'empty')).map((l) => l.cedula)).toEqual(['2'])
    expect(leaders.filter((l) => leaderMatchesChip(l, 'otro')).length).toBe(3)
  })

  it('el total en la base: lo que digitó él y lo que agregó el admin', () => {
    expect(leaderTotals(leaders[0])).toEqual({ inBase: 30, mine: 20, byAdmin: 10 })
    expect(leaderTotalsText(leaders[0])).toBe('30 afiliados en la base · 20 los digitaste tú · 10 los agregó el admin')
    expect(leaderTotalsText(leaders[1])).toBe('5 afiliados en la base · 5 los agregó el admin')
    expect(leaderTotalsText({ inBase: 1, inBaseByMe: 0 })).toBe('1 afiliado en la base · 1 lo agregó el admin')
    expect(leaderTotalsText(leaders[2])).toBe('Todavía no tiene afiliados en la base')
    // Si borraron alguno de los suyos, no da negativo
    expect(leaderTotals({ inBase: 2, inBaseByMe: 5 })).toEqual({ inBase: 2, mine: 2, byAdmin: 0 })
  })

  it('al coordinador con ayudantes: lo de cada uno, que no es del admin', () => {
    const l = { inBase: 48, inBaseByMe: 20, helpers: [{ name: 'MARÍA PÉREZ', inBase: 12 }, { name: 'AYUDANTE 2', inBase: 0 }] }
    expect(leaderTotals(l)).toEqual({ inBase: 48, mine: 20, byAdmin: 16, helpers: [{ name: 'MARÍA PÉREZ', inBase: 12 }] })
    expect(leaderTotalsText(l)).toBe('48 afiliados en la base · 20 los digitaste tú · 12 María Pérez · 16 los agregó el admin')
    // Nunca más de lo que hay en la base
    expect(leaderTotals({ inBase: 5, inBaseByMe: 4, helpers: [{ name: 'MARÍA PÉREZ', inBase: 3 }] })).toEqual({
      inBase: 5,
      mine: 4,
      byAdmin: 0,
      helpers: [{ name: 'MARÍA PÉREZ', inBase: 1 }],
    })
  })

  it('lo pendiente, aparte', () => {
    expect(pendingText(leaders[0])).toBe('3 por verificar · 1 por corregir')
    expect(pendingText(leaders[0], { showNotIn: true })).toBe('3 por verificar · 1 por corregir · 1 no entró')
    expect(pendingText(leaders[1])).toBe('')
  })
})

describe('lo que envió a un líder', () => {
  const drafts = [{ state: 'to-verify' }, { state: 'returned' }, { state: 'in-base' }, { state: 'verified' }, { state: 'not-in' }]
  it('los filtros por estado', () => {
    expect(draftChipOptions(drafts)).toEqual([
      { id: 'all', label: 'Todos', count: 5 },
      { id: 'toVerify', label: 'Por verificar', count: 1 },
      { id: 'returned', label: 'Por corregir', count: 1 },
      { id: 'done', label: 'Revisados', count: 2 },
      { id: 'notIn', label: 'No entraron', count: 1 },
    ])
    expect(drafts.filter((d) => draftMatchesChip(d, 'done')).length).toBe(2)
    expect(drafts.filter((d) => draftMatchesChip(d, 'all')).length).toBe(5)
  })
})
