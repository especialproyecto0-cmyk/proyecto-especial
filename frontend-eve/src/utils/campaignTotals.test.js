import { describe, expect, it } from 'vitest'
import { breakdownRows, countAffiliates, isAtlantico, totalsBy } from './campaignTotals.js'

const coordinators = [
  { personCedula: '1', person: { firstName: 'ANA', lastName: 'ROJAS' } },
  { personCedula: '9', person: { firstName: 'SIN', lastName: 'GENTE' } },
]
const leaders = [
  { personCedula: '2', coordinatorCedula: '1', person: { firstName: 'BETO', lastName: 'DIAZ' }, coordinator: coordinators[0] },
  { personCedula: '3', coordinatorCedula: '1', person: { firstName: 'CARLA', lastName: 'PAZ' }, coordinator: coordinators[0] },
]
const af = (cedula, leader, crossStatus, dept, muni) => ({
  personCedula: cedula,
  leaderCedula: leader.personCedula,
  leader,
  crossStatus,
  votingDepartment: dept,
  votingMunicipality: muni,
})
const affiliates = [
  af('10', leaders[0], 'found', 'ATLÁNTICO', 'BARRANQUILLA'),
  af('11', leaders[0], 'found', 'Atlantico', 'SOLEDAD'),
  af('12', leaders[0], 'found', 'BOLIVAR', 'CARTAGENA'),
  af('13', leaders[1], 'not_found'),
  af('14', leaders[1], 'not_crossed'),
]
// Cédula 10: la tiene Beto, la intentó Carla (mismo coordinador) → 1 cruce
const conflicts = [{ winner: { cedula: '2', coordinatorCedula: '1' }, loser: { cedula: '3', coordinatorCedula: '1' } }]

describe('campaignTotals', () => {
  it('Atlántico sin importar tildes ni mayúsculas', () => {
    expect(isAtlantico('Atlántico')).toBe(true)
    expect(isAtlantico('BOLIVAR')).toBe(false)
  })

  it('cifras de la campaña', () => {
    expect(countAffiliates(affiliates)).toEqual({
      total: 5,
      found: 3,
      notFound: 1,
      notCrossed: 1,
      inAtlantico: 2,
      outsideAtlantico: 1,
      inBarranquilla: 1,
    })
  })

  it('por coordinador: todos (también los que no tienen gente) y el total cuadra', () => {
    const { rows, totals } = totalsBy('coordinators', { coordinators, leaders, affiliates, conflicts })
    const ana = rows.find((r) => r.cedula === '1')
    expect(ana).toMatchObject({ total: 5, found: 3, inBarranquilla: 1, outsideAtlantico: 1, claims: 1 })
    expect(rows.find((r) => r.cedula === '9')).toMatchObject({ total: 0, claims: 0 })
    expect(totals).toMatchObject({ total: 5, count: 2, claims: 1 })
  })

  it('por líder: un cruce cuenta para los dos lados; en el TOTAL una vez', () => {
    const { rows, totals } = totalsBy('leaders', { coordinators, leaders, affiliates, conflicts })
    expect(rows.map((r) => [r.cedula, r.total, r.claims, r.coordName])).toEqual([
      ['2', 3, 1, 'ANA ROJAS'],
      ['3', 2, 1, 'ANA ROJAS'],
    ])
    expect(totals.claims).toBe(1)
    const out = breakdownRows(rows, totals, { kind: 'leaders' })
    expect(out[0]).toMatchObject({ '#': 1, Líder: 'BETO DIAZ', Coordinador: 'ANA ROJAS', Ingresados: 3, '% en censo': '100%', Cruces: 1 })
    expect(out.at(-1)).toMatchObject({ '#': '', Líder: 'TOTAL: 2 líderes', Ingresados: 5, 'En censo': 3, '% en censo': '60%', Cruces: 1 })
  })

  it('afiliados sueltos van en "Sin líder", para que el TOTAL sea el de la campaña', () => {
    const loose = [
      ...affiliates,
      { personCedula: '15', leaderCedula: '99', leader: null, crossStatus: 'found', votingDepartment: 'ATLANTICO' },
    ]
    const { rows, totals } = totalsBy('leaders', { coordinators, leaders, affiliates: loose })
    expect(rows.at(-1)).toMatchObject({ orphan: true, total: 1 })
    expect(totals).toMatchObject({ total: 6, count: 2 })
    expect(rows.reduce((s, r) => s + r.total, 0)).toBe(totals.total)
  })
})
