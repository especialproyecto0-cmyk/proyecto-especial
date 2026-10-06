import { describe, it, expect } from 'vitest'
import { buildConsolidated, flattenConsolidated, parseLevels, NO_CENSUS_LABEL } from './consolidated.js'

const coordA = { personCedula: '1', groupCode: 'G1', person: { firstName: 'ANA', lastName: 'ROJAS' } }
const coordB = { personCedula: '2', groupCode: 'G2', person: { firstName: 'BETO', lastName: 'DIAZ' } }
const leader = (cedula, first, coord) => ({
  personCedula: cedula,
  coordinatorCedula: coord.personCedula,
  person: { firstName: first, lastName: 'L' },
  coordinator: coord,
})
const lA1 = leader('11', 'LUIS', coordA)
const lA2 = leader('12', 'MARIA', coordA)
const lB1 = leader('21', 'PEDRO', coordB)
let n = 0
const aff = (l, place, table, found = true) => ({
  personCedula: String(++n),
  leaderCedula: l.personCedula,
  leader: l,
  crossStatus: found ? 'found' : 'not_found',
  votingDepartment: found ? 'ATLANTICO' : null,
  votingMunicipality: found ? 'BARRANQUILLA' : null,
  votingZone: found ? '01' : null,
  votingPlace: found ? place : null,
  votingTable: found ? table : null,
  votingAddress: found ? `DIR ${place}` : null,
})
const DATA = [
  aff(lA1, 'COLEGIO A', '2'),
  aff(lA1, 'COLEGIO A', '10'),
  aff(lA1, 'COLEGIO B', '1'),
  aff(lA2, 'COLEGIO A', '2'),
  aff(lA2, null, null, false),
  aff(lB1, 'COLEGIO B', '1'),
  aff(lB1, null, null, false),
]
const strip = (rows, levels) => rows.map((r) => [...levels.map((l) => r[l]), r.Afiliados ?? r['En censo'] ?? r['No en censo']].join(' | '))

describe('Consolidado', () => {
  it('Coordinador → Líder: subtotal por coordinador y TOTAL', () => {
    const levels = ['coordinador', 'lider']
    const rows = flattenConsolidated(buildConsolidated(DATA, { levels }), { levels })
    expect(strip(rows, ['Coordinador', 'Líder'])).toEqual([
      'ANA ROJAS | LUIS L | 3',
      'ANA ROJAS | MARIA L | 2',
      'ANA ROJAS | Subtotal | 5',
      'BETO DIAZ | PEDRO L | 2',
      'TOTAL |  | 7',
    ])
    // un solo líder: sin subtotal (repetiría la misma cifra)
    expect(rows.map((r) => r['#'])).toEqual([1, 2, '', 3, ''])
    expect(rows.at(-1)).toMatchObject({ Afiliados: 7, 'En censo': 5, 'No en censo': 2 })
  })

  it('Puesto → Mesa: mesas en orden de número, y los sin censo en una fila al final', () => {
    const levels = ['puesto', 'mesa']
    const rows = flattenConsolidated(buildConsolidated(DATA, { levels }), { levels, address: true })
    expect(strip(rows, ['Puesto', 'Mesa'])).toEqual([
      'COLEGIO A · BARRANQUILLA | Mesa 2 | 2',
      'COLEGIO A · BARRANQUILLA | Mesa 10 | 1',
      'COLEGIO A · BARRANQUILLA | Subtotal | 3',
      'COLEGIO B · BARRANQUILLA | Mesa 1 | 2',
      `${NO_CENSUS_LABEL} |  | 2`,
      'TOTAL |  | 7',
    ])
    expect(rows[0]['Dirección del puesto']).toBe('DIR COLEGIO A')
  })

  it('por cantidad: los más grandes primero; "Sin censo" sigue al final', () => {
    const levels = ['lider']
    const rows = flattenConsolidated(buildConsolidated(DATA, { levels, sortSpec: 'cantidad-desc' }), { levels })
    expect(strip(rows, ['Líder'])).toEqual(['LUIS L | 3', 'MARIA L | 2', 'PEDRO L | 2', 'TOTAL | 7'])
    const byPlace = flattenConsolidated(buildConsolidated(DATA, { levels: ['puesto'], sortSpec: 'cantidad-desc' }), { levels: ['puesto'] })
    expect(byPlace.at(-2).Puesto).toBe(NO_CENSUS_LABEL)
  })

  it('solo los que coinciden en el censo: una columna de cifras', () => {
    const levels = ['coordinador']
    const rows = flattenConsolidated(buildConsolidated(DATA, { levels, crossFilter: 'found' }), { levels, crossFilter: 'found' })
    expect(rows.map((r) => [r.Coordinador, r['En censo']])).toEqual([
      ['ANA ROJAS', 4],
      ['BETO DIAZ', 1],
      ['TOTAL', 5],
    ])
    expect(rows[0]).not.toHaveProperty('Afiliados')
  })

  it('impreso: el nombre del grupo solo en su primera fila; el subtotal sí lo lleva', () => {
    const levels = ['coordinador', 'lider']
    const rows = flattenConsolidated(buildConsolidated(DATA, { levels }), { levels, repeat: false })
    expect(rows.map((r) => r.Coordinador)).toEqual(['ANA ROJAS', '', 'ANA ROJAS', 'BETO DIAZ', 'TOTAL'])
  })

  it('niveles de la URL: sin repetidos, solo los que existen, máximo 3', () => {
    expect(parseLevels('coordinador,lider')).toEqual(['coordinador', 'lider'])
    expect(parseLevels('zona,zona,inventado,puesto,mesa,lider')).toEqual(['zona', 'puesto', 'mesa'])
    expect(parseLevels('')).toBeNull()
  })
})
