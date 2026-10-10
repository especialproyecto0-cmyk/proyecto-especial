import { describe, it, expect } from 'vitest'
import { groupState, toggleGroup, toggleLeader, leadersText, photosText } from './leaderSelection.js'
import { selectionTotals, roundPhotoTotal, filterGroups } from './roundPhotos.js'

const groups = [
  {
    coordinatorCedula: 'c1',
    coordinatorName: 'ANA RUIZ',
    photos: 5,
    leaders: [
      { leaderCedula: 'l1', leaderName: 'LUIS MORA', photos: 3 },
      { leaderCedula: 'l2', leaderName: 'EVA SOTO', photos: 2 },
    ],
  },
  {
    coordinatorCedula: null,
    coordinatorName: 'Sin coordinador',
    photos: 1,
    leaders: [{ leaderCedula: 'l9', leaderName: 'CC l9', photos: 1 }],
  },
]

describe('leaderSelection', () => {
  it('marcar un grupo marca a todos sus líderes, y otra vez los desmarca', () => {
    let sel = new Set()
    expect(groupState(groups[0], sel)).toBe('none')
    sel = toggleLeader('l1', sel)
    expect(groupState(groups[0], sel)).toBe('some')
    sel = toggleGroup(groups[0], sel)
    expect(groupState(groups[0], sel)).toBe('all')
    sel = toggleGroup(groups[0], sel)
    expect([...sel]).toEqual([])
  })

  it('textos con singular y plural', () => {
    expect(leadersText(1)).toBe('1 líder')
    expect(photosText(1200)).toBe('1.200 fotos')
  })
})

describe('roundPhotos', () => {
  it('cuenta las fotos y líderes marcados, y el total de la ronda', () => {
    expect(selectionTotals(groups, new Set(['l1', 'l9']))).toEqual({ photos: 4, leaders: 2 })
    expect(roundPhotoTotal(groups)).toBe(6)
  })

  it('buscar: un coordinador trae a todos sus líderes; un líder solo a él', () => {
    expect(filterGroups(groups, 'ana').map((g) => g.leaders.length)).toEqual([2])
    expect(filterGroups(groups, 'eva').map((g) => g.leaders.map((l) => l.leaderCedula))).toEqual([['l2']])
    expect(filterGroups(groups, 'l9').map((g) => g.coordinatorName)).toEqual(['Sin coordinador'])
    expect(filterGroups(groups, '  ')).toBe(groups)
  })
})
