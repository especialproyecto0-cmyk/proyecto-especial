import { describe, it, expect } from 'vitest'
import {
  buildIndex,
  withAffiliates,
  isSelected,
  toggle,
  setSelected,
  selectionSummary,
  selectionCountText,
  selectionDetailText,
  integrateBody,
  placementBlocker,
  nodeKey,
} from './integrateSelection.js'

// Grupo Norte: ADRIANA (coordinadora y líder de sí misma, 40), YELIS (52), CARLOS (32);
// JUAN: LUIS (18), SARA (25).
const tree = {
  groups: [
    {
      code: 'N',
      name: 'Grupo Norte',
      coordinators: [
        {
          cedula: 'AD',
          name: 'ADRIANA RAMOS',
          leaders: [
            { cedula: 'AD', name: 'ADRIANA RAMOS', affiliates: 40 },
            { cedula: 'YE', name: 'YELIS PÉREZ', affiliates: 52 },
            { cedula: 'CA', name: 'CARLOS DÍAZ', affiliates: 32 },
          ],
        },
        {
          cedula: 'JU',
          name: 'JUAN PÉREZ',
          leaders: [
            { cedula: 'LU', name: 'LUIS MORA', affiliates: 18 },
            { cedula: 'SA', name: 'SARA LUNA', affiliates: 25 },
          ],
        },
      ],
    },
  ],
}

const K = { adriana: 'c:AD', adrianaLeader: 'l:AD', yelis: 'l:YE', carlos: 'l:CA', juan: 'c:JU', luis: 'l:LU', sara: 'l:SA' }

function setup() {
  let index = buildIndex(tree)
  index = withAffiliates(index, 'YE', [
    { cedula: 'MA', name: 'MARTA ROJAS' },
    { cedula: 'IV', name: 'IVÁN PEÑA' },
  ])
  index = withAffiliates(index, 'SA', [
    { cedula: 'EL', name: 'ELENA CRUZ' },
    { cedula: 'RA', name: 'RAÚL SOTO' },
  ])
  return index
}

describe('integrar específico: marcar en el árbol', () => {
  it('marcar a la coordinadora marca a todos sus líderes, ella incluida, y a sus afiliados', () => {
    const index = setup()
    const sel = toggle(index, new Map(), K.adriana)
    for (const k of [K.adriana, K.adrianaLeader, K.yelis, K.carlos, 'a:MA', 'a:IV']) expect(isSelected(index, sel, k)).toBe(true)
    expect(isSelected(index, sel, K.juan)).toBe(false)
    const s = selectionSummary(index, sel)
    expect(s).toMatchObject({ coordinators: 1, leaders: 3, affiliates: 124, exclude: [] })
    expect(s.perCoordinator.get(K.adriana)).toEqual({ leaders: 3, totalLeaders: 3, affiliates: 124, totalAffiliates: 124 })
  })

  it('desmarcar un afiliado o un líder lo deja por fuera (exclude); volver a marcarlo lo devuelve', () => {
    const index = setup()
    let sel = toggle(index, new Map(), K.adriana)
    sel = toggle(index, sel, 'a:IV')
    sel = toggle(index, sel, K.carlos)
    const s = selectionSummary(index, sel)
    expect(s).toMatchObject({ coordinators: 1, leaders: 2, affiliates: 40 + 51 })
    expect(new Set(s.exclude)).toEqual(new Set(['IV', 'CA']))
    expect(s.perLeader.get(K.yelis)).toEqual({ selected: true, affiliates: 51, total: 52 })
    sel = toggle(index, sel, 'a:IV')
    expect(selectionSummary(index, sel).exclude).toEqual(['CA'])
  })

  it('desmarcar a la coordinadora borra todo lo de abajo', () => {
    const index = setup()
    let sel = toggle(index, new Map(), K.adriana)
    sel = toggle(index, sel, 'a:IV')
    sel = toggle(index, sel, K.adriana)
    expect(sel.size).toBe(0)
    expect(selectionSummary(index, sel).empty).toBe(true)
  })

  it('sin su coordinador: líder suelto y afiliados sueltos son raíces', () => {
    const index = setup()
    let sel = toggle(index, new Map(), K.luis)
    sel = toggle(index, sel, 'a:EL')
    sel = toggle(index, sel, 'a:RA')
    const s = selectionSummary(index, sel)
    expect(s.roots.coordinators).toEqual([])
    expect(s.roots.leaders.map((n) => n.cedula)).toEqual(['LU'])
    expect(s.roots.affiliates.map((n) => n.cedula)).toEqual(['EL', 'RA'])
    expect(s).toMatchObject({ leaders: 1, affiliates: 20 })
    expect(s.perCoordinator.get(K.juan)).toMatchObject({ leaders: 1, totalLeaders: 2, affiliates: 20 })
  })

  it('el ejemplo completo: cuenta y lo dice en palabras', () => {
    const index = setup()
    let sel = new Map()
    for (const k of [K.adriana, 'a:IV', K.luis, 'a:EL', 'a:RA']) sel = toggle(index, sel, k)
    const s = selectionSummary(index, sel)
    expect(selectionCountText(s)).toBe('1 coordinador · 4 líderes · 143 afiliados')
    expect(selectionDetailText(s)).toBe('ADRIANA RAMOS con su gente, LUIS MORA con sus afiliados y 2 afiliados sueltos')
  })

  it('setSelected deja el mapa mínimo (lo que es igual al padre no se guarda)', () => {
    const index = setup()
    let sel = setSelected(index, new Map(), K.adriana, true)
    sel = setSelected(index, sel, K.yelis, true)
    expect([...sel.keys()]).toEqual([K.adriana])
    expect(nodeKey('affiliate', 'X')).toBe('a:X')
  })
})

describe('integrar específico: lo que va al servidor', () => {
  it('cada raíz con su lugar, los desmarcados y los que se traen', () => {
    const index = setup()
    let sel = new Map()
    for (const k of [K.adriana, 'a:IV', K.luis, 'a:EL']) sel = toggle(index, sel, k)
    const summary = selectionSummary(index, sel)
    const targets = new Map([
      [K.adriana, 'INT-1'],
      [K.luis, 'MG'],
    ])
    expect(placementBlocker(summary, targets)).toBe('Falta elegir el líder de 1 afiliado.')
    targets.set('a:EL', 'JL')
    expect(placementBlocker(summary, targets)).toBeNull()
    expect(integrateBody({ sourceId: 1, destinationId: 2, summary, targets, bring: new Set(['MA']) })).toEqual({
      sourceId: 1,
      destinationId: 2,
      coordinators: [{ cedula: 'AD', group: 'INT-1' }],
      leaders: [{ cedula: 'LU', coordinator: 'MG' }],
      affiliates: [{ cedula: 'EL', leader: 'JL' }],
      exclude: ['IV'],
      bring: ['MA'],
    })
  })
})
