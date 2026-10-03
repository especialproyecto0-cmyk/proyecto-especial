import { describe, it, expect } from 'vitest'
import { buildDistribution } from './distribution.js'

const found = (dept, muni, place, zone, loc) => ({
  crossStatus: 'found',
  votingDepartment: dept,
  votingMunicipality: muni,
  votingPlace: place,
  votingZone: zone,
  votingLocality: loc,
})

describe('buildDistribution', () => {
  it('no junta dos puestos con el mismo nombre en municipios distintos', () => {
    const rows = buildDistribution(
      [
        found('ATLANTICO', 'BARRANQUILLA', 'COLEGIO SAN JOSE', '01', 'NORTE'),
        found('ATLANTICO', 'BARRANQUILLA', 'COLEGIO SAN JOSE', '01', 'NORTE'),
        found('ATLANTICO', 'SOLEDAD', 'COLEGIO SAN JOSE', '01', null),
      ],
      'place',
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ name: 'COLEGIO SAN JOSE', municipality: 'BARRANQUILLA', count: 2 })
    expect(rows[1]).toMatchObject({ name: 'COLEGIO SAN JOSE', municipality: 'SOLEDAD', count: 1 })
  })

  it('"Zona 01" de dos municipios distintos son dos filas, no una', () => {
    const rows = buildDistribution(
      [found('ATLANTICO', 'BARRANQUILLA', 'P1', '01', null), found('ATLANTICO', 'SOLEDAD', 'P2', '01', null)],
      'zone',
    )
    expect(rows.map((r) => [r.name, r.municipality])).toEqual([
      ['Zona 01', 'BARRANQUILLA'],
      ['Zona 01', 'SOLEDAD'],
    ])
  })

  it('por municipio, separa municipios homónimos de departamentos distintos', () => {
    const rows = buildDistribution(
      [found('ANTIOQUIA', 'BARBOSA', 'P1', '01', null), found('SANTANDER', 'BARBOSA', 'P2', '01', null)],
      'municipality',
    )
    expect(rows).toHaveLength(2)
  })

  it('ignora a los no cruzados y a los que no traen el dato de esa agrupación', () => {
    const rows = buildDistribution(
      [
        { crossStatus: 'not_found', votingPlace: 'X' },
        { crossStatus: 'not_crossed', votingPlace: 'X' },
        found('ATLANTICO', 'BARRANQUILLA', 'P1', '01', null),
      ],
      'locality',
    )
    expect(rows).toEqual([])
  })

  it('ordena de mayor a menor cantidad', () => {
    const rows = buildDistribution(
      [
        found('A', 'M', 'CHICO', '01', null),
        found('A', 'M', 'GRANDE', '01', null),
        found('A', 'M', 'GRANDE', '01', null),
      ],
      'place',
    )
    expect(rows.map((r) => r.name)).toEqual(['GRANDE', 'CHICO'])
  })
})
