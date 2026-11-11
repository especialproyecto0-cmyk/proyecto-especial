import { describe, expect, it } from 'vitest'
import {
  correctedByVerifierText,
  correctedText,
  hasTeam,
  helperTiles,
  leaderFor,
  matchesWho,
  returnedSplitText,
  staleReturnedText,
  teamChips,
  typedByText,
  typistFirst,
  typistsLine,
  whoChips,
} from './coordinatorTeam.js'

const maria = { username: 'carlos.ruiz.ay1', name: 'MARÍA PÉREZ', gone: false }
const pedro = { username: 'carlos.ruiz.ay2', name: 'PEDRO GÓMEZ', gone: false }
const tres = { username: 'carlos.ruiz.ay3', name: 'AYUDANTE 3', gone: true }

const leaders = [
  {
    cedula: '1',
    sent: 20,
    returned: 3,
    notIn: 1,
    typists: [
      { username: null, name: null, gone: false, sent: 10, toVerify: 2, returned: 1, notIn: 1, inBase: 8 },
      { ...maria, sent: 8, toVerify: 1, returned: 2, notIn: 0, inBase: 5 },
      { ...pedro, sent: 2, toVerify: 0, returned: 0, notIn: 0, inBase: 2 },
    ],
  },
  { cedula: '2', sent: 9, returned: 0, notIn: 0, typists: [{ ...tres, sent: 9, toVerify: 0, returned: 0, notIn: 0, inBase: 9 }] },
  { cedula: '3', sent: 0, typists: [] },
]

describe('quién lo digitó', () => {
  it('el texto de cada registro', () => {
    expect(typedByText(null)).toBe('Lo digitaste tú')
    expect(typedByText(maria)).toBe('Lo digitó María Pérez')
    expect(typedByText(tres)).toBe('Lo digitó Ayudante 3 (ya no está)')
    expect(typistFirst(maria)).toBe('María')
    expect(typistFirst(tres)).toBe('Ayudante 3')
  })
  it('si tiene equipo', () => {
    expect(hasTeam(leaders)).toBe(true)
    expect(hasTeam([{ typists: [{ username: null, sent: 3 }] }])).toBe(false)
    expect(hasTeam(null)).toBe(false)
  })
})

describe('«Quién digitó» en sus líderes', () => {
  it('Todos, Tú y cada ayudante con lo enviado; los que ya no están, al final', () => {
    expect(teamChips(leaders)).toEqual([
      { id: 'all', label: 'Todos', count: null },
      { id: 'me', label: 'Tú', count: 10, gone: false },
      { id: 'carlos.ruiz.ay1', label: 'María Pérez', count: 8, gone: false },
      { id: 'carlos.ruiz.ay2', label: 'Pedro Gómez', count: 2, gone: false },
      { id: 'carlos.ruiz.ay3', label: 'Ayudante 3 · ya no está', count: 9, gone: true },
    ])
  })
  it('sin ayudantes no hay qué escoger', () => {
    expect(teamChips([{ typists: [{ username: null, sent: 4 }] }])).toEqual([])
  })
  it('un líder con lo de uno solo', () => {
    expect(leaderFor(leaders[0], 'carlos.ruiz.ay1')).toMatchObject({ sent: 8, toVerify: 1, returned: 2, notIn: 0 })
    expect(leaderFor(leaders[0], 'me')).toMatchObject({ sent: 10, returned: 1 })
    expect(leaderFor(leaders[2], 'me')).toMatchObject({ sent: 0, returned: 0 })
    expect(leaderFor({ ...leaders[0], notIn: null }, 'me').notIn).toBeNull()
    expect(leaderFor(leaders[0], 'all')).toBe(leaders[0])
  })
  it('quiénes le digitaron', () => {
    expect(typistsLine(leaders[0])).toBe('Digitaron: tú, María Pérez y Pedro Gómez')
    expect(typistsLine(leaders[1])).toBe('Digitaron: Ayudante 3')
    expect(typistsLine({ typists: [{ username: null, sent: 3 }] })).toBe('')
    expect(typistsLine(leaders[2])).toBe('')
  })
})

describe('lo devuelto por quién', () => {
  it('«2 tuyos, 3 de María»', () => {
    expect(returnedSplitText(leaders[0].typists)).toBe('1 tuyo, 2 de María')
    expect(
      returnedSplitText([
        { username: null, returned: 2 },
        { ...maria, returned: 3 },
      ]),
    ).toBe('2 tuyos, 3 de María')
    expect(returnedSplitText([{ username: null, returned: 2 }])).toBe('')
    expect(returnedSplitText([{ ...pedro, returned: 1 }])).toBe('1 de Pedro')
  })
  it('con muchos ayudantes, junto', () => {
    const many = [1, 2, 3, 4].map((i) => ({ username: `a${i}`, name: `AYUDANTE ${i}`, returned: 2 }))
    expect(returnedSplitText([{ username: null, returned: 1 }, ...many])).toBe('1 tuyo, 8 de tus ayudantes')
  })
})

describe('«Quién» en una lista de registros', () => {
  const rows = [{ typedBy: null }, { typedBy: maria }, { typedBy: maria }, { typedBy: tres }]
  it('Todos, Tú y cada uno con cuántos', () => {
    expect(whoChips(rows)).toEqual([
      { id: 'all', label: 'Todos', count: 4 },
      { id: 'me', label: 'Tú', count: 1, gone: false },
      { id: 'carlos.ruiz.ay1', label: 'María Pérez', count: 2, gone: false },
      { id: 'carlos.ruiz.ay3', label: 'Ayudante 3 · ya no está', count: 1, gone: true },
    ])
    expect(whoChips(rows, { mine: 'Tuyos' })[1].label).toBe('Tuyos')
    expect(whoChips([{ typedBy: null }])).toEqual([])
  })
  it('filtrar', () => {
    expect(rows.filter((r) => matchesWho(r, 'carlos.ruiz.ay1'))).toHaveLength(2)
    expect(rows.filter((r) => matchesWho(r, 'me'))).toHaveLength(1)
    expect(rows.filter((r) => matchesWho(r, 'all'))).toHaveLength(4)
  })
})

describe('quién corrigió', () => {
  const carlos = { name: 'CARLOS RUIZ ORTIZ', role: 'coordinator' }
  const ayudante = { name: 'MARÍA PÉREZ', role: 'helper' }
  it('lo que ve el ayudante y el coordinador', () => {
    expect(correctedText(carlos, { helper: true })).toBe('Lo corrigió Carlos Ruiz Ortiz, tu coordinador')
    expect(correctedText(ayudante, { helper: true })).toBe('Lo corregiste tú')
    expect(correctedText(carlos)).toBe('Lo corregiste tú')
    expect(correctedText(ayudante)).toBe('Lo corrigió María Pérez')
    expect(correctedText(null)).toBe('')
  })
  it('lo que ve el verificador', () => {
    expect(correctedByVerifierText(carlos)).toBe('Lo corrigió Carlos Ruiz Ortiz (coordinador)')
    expect(correctedByVerifierText(ayudante)).toBe('Lo corrigió María Pérez (ayudante)')
    expect(correctedByVerifierText(null)).toBe('Corregido')
  })
})

describe('cómo va cada ayudante', () => {
  const now = new Date('2026-11-11T15:00:00Z')
  it('devueltos sin corregir hace más de un día', () => {
    expect(staleReturnedText({ returned: 3, oldestReturnedAt: '2026-11-09T10:00:00Z' }, now)).toBe('3 devueltos hace 2 días')
    expect(staleReturnedText({ returned: 1, oldestReturnedAt: '2026-11-10T09:00:00Z' }, now)).toBe('1 devuelto hace 1 día')
    expect(staleReturnedText({ returned: 2, oldestReturnedAt: '2026-11-11T09:00:00Z' }, now)).toBe('')
    expect(staleReturnedText({ returned: 0, oldestReturnedAt: null }, now)).toBe('')
  })
  it('sus cifras (lo que no entró, solo si se ve)', () => {
    expect(helperTiles({ today: 14, total: 1300, toVerify: 5, returned: 3, notIn: 1 }).map((t) => `${t.value} ${t.label}`)).toEqual([
      '14 Hoy',
      '1.300 En total',
      '5 Por verificar',
      '3 Por corregir',
      '1 No entró',
    ])
    expect(helperTiles({ gone: true, total: 11, inBase: 9, toVerify: 1, returned: 0, notIn: null }).map((t) => t.label)).toEqual([
      'En total',
      'Entraron',
      'Por verificar',
      'Por corregir',
    ])
  })
})
