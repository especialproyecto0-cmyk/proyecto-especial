import { describe, it, expect } from 'vitest'
import { groupState, toggleGroup, toggleLeader, leadersText, photosText } from './leaderSelection.js'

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
