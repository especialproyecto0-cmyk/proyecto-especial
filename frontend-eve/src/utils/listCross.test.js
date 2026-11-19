import { describe, it, expect } from 'vitest'
import { cedulaColumns, cedulaOf, cedulasFromColumn, excelSheets, filterPeople, roleLine, scopeLabel } from './listCross.js'

describe('leer la lista del Excel', () => {
  it('qué cuenta como cédula', () => {
    expect(cedulaOf('1.045.000.123')).toBe('1045000123')
    expect(cedulaOf(72000456)).toBe('72000456')
    expect(cedulaOf('CC 72000456')).toBe('72000456')
    expect(cedulaOf(' 72 000 456 ')).toBe('72000456')
    expect(cedulaOf('CEDULA')).toBeNull()
    expect(cedulaOf('Calle 45 # 12-30')).toBeNull()
    expect(cedulaOf('123')).toBeNull()
    expect(cedulaOf('1234567890123')).toBeNull()
    expect(cedulaOf(null)).toBeNull()
  })

  it('encuentra la columna de las cédulas aunque no sea la primera', () => {
    const rows = [
      ['NOMBRE', 'CEDULA', 'BARRIO'],
      ['ANA', '1.045.000.123', 'CENTRO'],
      ['LUIS', 72000456, 'NORTE'],
    ]
    const { columns, best } = cedulaColumns(rows)
    expect(columns).toEqual([{ index: 1, label: 'B · CEDULA', count: 2, hinted: true }])
    expect(best).toBe(1)
  })

  it('si dos columnas traen números, gana la que más trae; si empatan, la que dice cédula', () => {
    const rows = [
      ['TELEFONO', 'DOCUMENTO'],
      ['3001234567', '1045000123'],
      ['3007654321', '72000456'],
    ]
    expect(cedulaColumns(rows).best).toBe(1)
    expect(cedulaColumns([['1045000123'], ['72000456']])).toEqual({
      columns: [{ index: 0, label: 'Columna A', count: 2, hinted: false }],
      best: 0,
    })
    expect(cedulaColumns([['hola'], []]).best).toBeNull()
  })

  it('sin repetidas, y cuántas filas no traían cédula (el encabezado no cuenta)', () => {
    const rows = [['CEDULA'], ['1045000123'], ['1.045.000.123'], ['sin dato'], [''], [], ['72000456']]
    expect(cedulasFromColumn(rows, 0)).toEqual({ cedulas: ['1045000123', '72000456'], repeated: 1, skipped: 1 })
  })
})

const result = {
  total: 5,
  found: 2,
  multi: 1,
  campaigns: [
    { id: 1, name: 'Concejo', found: 2, affiliates: 1, leaders: 0, coordinators: 1 },
    { id: 2, name: 'Edil Norte', found: 1, affiliates: 0, leaders: 1, coordinators: 0 },
  ],
  people: [
    {
      cedula: '10',
      name: 'MARTA SUÁREZ',
      votingPlace: 'IE San José',
      votingTable: '12',
      campaigns: [
        { id: 1, role: 'affiliate', leader: 'JORGE', coordinator: 'LUISA', group: null },
        { id: 2, role: 'leader', leader: null, coordinator: 'RAÚL', group: 'Norte' },
      ],
    },
    {
      cedula: '30',
      name: 'ANA',
      votingPlace: null,
      votingTable: null,
      campaigns: [{ id: 1, role: 'coordinator', leader: null, coordinator: null, group: null }],
    },
  ],
  leaders: [{ campaignId: 1, campaign: 'Concejo', cedula: '90', name: 'JORGE', coordinator: 'LUISA', matches: 1, total: 8, pct: 12.5 }],
  notFound: ['40', '50', '60'],
}

describe('el resultado', () => {
  it('el papel en una campaña, en una línea', () => {
    expect(roleLine(result.people[0].campaigns[0])).toBe('Afiliado · líder JORGE · coord. LUISA')
    expect(roleLine(result.people[0].campaigns[1])).toBe('Líder · coord. RAÚL · grupo Norte')
    expect(roleLine(result.people[1].campaigns[0])).toBe('Coordinador')
  })

  it('filtros: texto, campaña y solo las de varias campañas', () => {
    expect(filterPeople(result.people, { q: 'suárez' }).map((p) => p.cedula)).toEqual(['10'])
    expect(filterPeople(result.people, { q: '3' }).map((p) => p.cedula)).toEqual(['30'])
    expect(filterPeople(result.people, { campaignId: 2 }).map((p) => p.cedula)).toEqual(['10'])
    expect(filterPeople(result.people, { multi: true }).map((p) => p.cedula)).toEqual(['10'])
    expect(filterPeople(result.people, {}).length).toBe(2)
  })

  it('contra qué campañas, en palabras', () => {
    const campaigns = [
      { id: 1, name: 'Concejo' },
      { id: 2, name: 'Edil Norte' },
    ]
    expect(scopeLabel(null, campaigns)).toBe('con todas las campañas')
    expect(scopeLabel([2], campaigns)).toBe('con Edil Norte')
    expect(scopeLabel([1, 2], campaigns)).toBe('con 2 campañas')
  })

  it('el Excel: una fila por persona y campaña, con en cuántas está', () => {
    const [resumen, coincidencias, porLider, noEncontradas] = excelSheets(result, 'lista.xlsx', 'con todas las campañas')
    expect(resumen.rows[0]).toEqual({ Dato: 'Archivo', Cuántas: 'lista.xlsx' })
    expect(resumen.rows.at(-1)).toMatchObject({ Dato: 'Edil Norte', Cuántas: 1, Líderes: 1, 'De la lista': '20%' })
    expect(coincidencias.rows.map((r) => [r.Cédula, r.Campaña, r.Papel, r['En cuántas campañas']])).toEqual([
      ['10', 'Concejo', 'Afiliado', 2],
      ['10', 'Edil Norte', 'Líder', 2],
      ['30', 'Concejo', 'Coordinador', 1],
    ])
    expect(porLider.rows[0]).toMatchObject({ Líder: 'JORGE', Campaña: 'Concejo', '% de coincidencia': '12,5%' })
    expect(noEncontradas.rows.length).toBe(3)
  })
})

describe('cedulaColumns con un archivo enorme (punto 58)', () => {
  it('300 mil filas no se quedan sin pila', () => {
    const rows = [['CEDULA', 'NOMBRE'], ...Array.from({ length: 300_000 }, (_, i) => [String(10_000_000 + i), 'ANA'])]
    const { columns, best } = cedulaColumns(rows)
    expect(best).toBe(0)
    expect(columns[0]).toMatchObject({ index: 0, count: 300_000 })
  })
})
