import { describe, it, expect } from 'vitest'
import {
  leaderState,
  groupState,
  toggleLeader,
  toggleGroup,
  toggleAffiliate,
  togglePedagogo,
  pedagogoAllSelected,
  isAffiliateSelected,
  selectionTotals,
  removeBody,
  roundPhotoTotal,
  pedagogosText,
  filterGroups,
} from './roundPhotos.js'

const PEDRO = { cedula: 'p1', name: 'PEDRO PÉREZ', photos: 2 }
const GABY = { cedula: 'p2', name: 'GABY GÓMEZ', photos: 1 }
const l1 = { leaderCedula: 'l1', leaderName: 'LUIS MORA', photos: 3, pedagogos: [PEDRO, GABY] }
const l2 = { leaderCedula: 'l2', leaderName: 'EVA SOTO', photos: 2, pedagogos: [{ ...PEDRO, photos: 2 }] }
const groups = [
  { coordinatorCedula: 'c1', coordinatorName: 'ANA RUIZ', photos: 5, leaders: [l1, l2] },
  {
    coordinatorCedula: null,
    coordinatorName: 'Sin coordinador',
    photos: 1,
    leaders: [{ leaderCedula: 'l9', leaderName: 'CC l9', photos: 1, pedagogos: [GABY] }],
  },
]
// Los afiliados de LUIS MORA (al desplegarlo): 2 de Pedro y 1 de Gaby
const affs = [
  { affiliateCedula: 'a1', pedagogoCedula: 'p1' },
  { affiliateCedula: 'a2', pedagogoCedula: 'p1' },
  { affiliateCedula: 'a3', pedagogoCedula: 'p2' },
]

describe('roundPhotos', () => {
  it('marcar un coordinador marca a sus líderes enteros; otra vez los desmarca', () => {
    let sel = toggleGroup(groups[0], new Map())
    expect(groupState(groups[0], sel)).toBe('all')
    expect(selectionTotals(groups, sel)).toEqual({ photos: 5, leaders: 2 })
    expect(removeBody(sel)).toEqual({ leaderCedulas: ['l1', 'l2'], affiliateCedulas: [] })
    sel = toggleGroup(groups[0], sel)
    expect(sel.size).toBe(0)
  })

  it('un líder entero sin haber cargado sus afiliados', () => {
    const sel = toggleLeader(l2, new Map())
    expect(leaderState(l2, sel)).toBe('all')
    expect(groupState(groups[0], sel)).toBe('some')
    expect(isAffiliateSelected('l2', 'cualquiera', sel)).toBe(true)
  })

  it('afiliado por afiliado: desmarcar uno de un líder entero lo deja a medias', () => {
    let sel = toggleLeader(l1, new Map())
    sel = toggleAffiliate(l1, affs, 'a3', sel)
    expect(leaderState(l1, sel)).toBe('some')
    expect(selectionTotals(groups, sel)).toEqual({ photos: 2, leaders: 1 })
    expect(removeBody(sel)).toEqual({ leaderCedulas: [], affiliateCedulas: ['a1', 'a2'] })
    // volver a marcarlo deja otra vez el líder entero
    sel = toggleAffiliate(l1, affs, 'a3', sel)
    expect(leaderState(l1, sel)).toBe('all')
    // y desmarcarlos todos lo deja sin marcar
    for (const a of affs) sel = toggleAffiliate(l1, affs, a.affiliateCedula, sel)
    expect(leaderState(l1, sel)).toBe('none')
  })

  it('"Marcar las de PEDRO" en un líder, y otra vez las desmarca', () => {
    let sel = togglePedagogo(l1, affs, 'p1', new Map())
    expect(pedagogoAllSelected(l1, affs, 'p1', sel)).toBe(true)
    expect(pedagogoAllSelected(l1, affs, 'p2', sel)).toBe(false)
    expect(removeBody(sel).affiliateCedulas).toEqual(['a1', 'a2'])
    sel = togglePedagogo(l1, affs, 'p2', sel)
    expect(leaderState(l1, sel)).toBe('all')
    sel = togglePedagogo(l1, affs, 'p1', sel)
    expect(removeBody(sel)).toEqual({ leaderCedulas: [], affiliateCedulas: ['a3'] })
  })

  it('total de la ronda y quién subió', () => {
    expect(roundPhotoTotal(groups)).toBe(6)
    expect(pedagogosText(l1.pedagogos)).toBe('PEDRO PÉREZ 2 · GABY GÓMEZ 1')
  })

  it('buscar por coordinador (trae a todos), líder o pedagogo', () => {
    expect(filterGroups(groups, 'ana').map((g) => g.leaders.length)).toEqual([2])
    expect(filterGroups(groups, 'eva').map((g) => g.leaders.map((l) => l.leaderCedula))).toEqual([['l2']])
    expect(filterGroups(groups, 'gaby').map((g) => g.leaders.map((l) => l.leaderCedula))).toEqual([['l1'], ['l9']])
    expect(filterGroups(groups, '  ')).toBe(groups)
  })
})
