import { describe, it, expect } from 'vitest'
import { affiliatesByLeader, affiliatesOf } from './byLeader.js'

describe('los afiliados de cada líder, agrupados una vez (punto 68)', () => {
  const list = [
    { personCedula: '1', leaderCedula: 'A' },
    { personCedula: '2', leaderCedula: 'B' },
    { personCedula: '3', leaderCedula: 'A' },
    { personCedula: '4', leaderCedula: null },
  ]

  it('da lo mismo que buscar entre todos, y en el mismo orden', () => {
    const byLeader = affiliatesByLeader(list)
    for (const leader of ['A', 'B', 'C', null]) expect(affiliatesOf(byLeader, leader)).toEqual(list.filter((a) => a.leaderCedula === leader))
  })

  it('un líder sin afiliados: lista vacía que no se puede cambiar por error', () => {
    const none = affiliatesOf(affiliatesByLeader(list), 'Z')
    expect(none).toEqual([])
    expect(Object.isFrozen(none)).toBe(true)
  })
})
