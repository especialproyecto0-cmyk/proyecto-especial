import { describe, it, expect, vi } from 'vitest'
import { hydrateAffiliates, getReportAffiliates } from './reportData.js'

const leaders = [
  {
    personCedula: '2001',
    coordinatorCedula: '1001',
    person: { cedula: '2001', firstName: 'LUIS', lastName: 'GOMEZ' },
    coordinator: { personCedula: '1001', groupCode: 'G1', person: { cedula: '1001', firstName: 'CARLOS', lastName: 'MENDOZA' } },
  },
]
const reportData = {
  columns: ['personCedula', 'leaderCedula', 'crossStatus', 'person.firstName', 'person.lastName', 'person.phone'],
  rows: [
    ['3001', '2001', 'found', 'ANA', 'RUIZ', '300'],
    ['3002', '9999', 'not_found', 'BETO', 'PAZ', null],
  ],
}

describe('hydrateAffiliates', () => {
  it('arma la misma forma que GET /affiliates: person, leader.person y leader.coordinator.person', () => {
    const [a] = hydrateAffiliates(reportData, leaders)
    expect(a).toMatchObject({
      personCedula: '3001',
      leaderCedula: '2001',
      crossStatus: 'found',
      person: { cedula: '3001', firstName: 'ANA', lastName: 'RUIZ', phone: '300' },
    })
    expect(a.leader.person.firstName).toBe('LUIS')
    expect(a.leader.coordinatorCedula).toBe('1001')
    expect(a.leader.coordinator.person.lastName).toBe('MENDOZA')
    expect(a.leader.coordinator.groupCode).toBe('G1')
  })

  it('un líder que ya no existe queda en null (como antes, sin romper el informe)', () => {
    expect(hydrateAffiliates(reportData, leaders)[1].leader).toBeNull()
  })

  it('todos los afiliados de un líder comparten el mismo objeto (poca memoria)', () => {
    const data = { ...reportData, rows: [reportData.rows[0], ['3003', '2001', 'found', 'C', 'D', null]] }
    const [x, y] = hydrateAffiliates(data, leaders)
    expect(x.leader).toBe(y.leader)
  })
})

describe('hydrateAffiliates con la tabla liviana (v: 2)', () => {
  it('los textos de la lista y las fechas en milisegundos vuelven a ser exactamente lo de antes', () => {
    const compact = {
      v: 2,
      columns: ['personCedula', 'leaderCedula', 'crossStatus', 'votingPlace', 'registeredAt', 'uploadedAt', 'person.firstName', 'person.neighborhood'],
      dict: { leaderCedula: ['2001', '9999'], crossStatus: ['found', 'not_found'], votingPlace: ['COLEGIO SAN JOSÉ'], 'person.neighborhood': ['BOSTON'] },
      time: ['registeredAt', 'uploadedAt', 'reviewedAt'],
      rows: [
        ['3001', 0, 0, 0, Date.parse('2026-10-14T13:20:05.123Z'), null, 'ANA', 0],
        ['3002', 1, 1, null, Date.parse('2026-10-15T00:00:00.000Z'), Date.parse('2026-10-16T08:00:00.000Z'), 'BETO', null],
      ],
    }
    const [a, b] = hydrateAffiliates(compact, leaders)
    expect(a).toMatchObject({
      personCedula: '3001',
      leaderCedula: '2001',
      crossStatus: 'found',
      votingPlace: 'COLEGIO SAN JOSÉ',
      registeredAt: '2026-10-14T13:20:05.123Z',
      uploadedAt: null,
      person: { cedula: '3001', firstName: 'ANA', neighborhood: 'BOSTON' },
    })
    expect(a.leader).toBe(leaders[0])
    expect(b).toMatchObject({ leaderCedula: '9999', crossStatus: 'not_found', votingPlace: null, uploadedAt: '2026-10-16T08:00:00.000Z' })
    expect(b.person.neighborhood).toBe(null)
    expect(b.leader).toBe(null)
  })
})

describe('getReportAffiliates', () => {
  it('responde como api.get (resuelve a { data }) y no rearma si la respuesta es la misma', async () => {
    const api = { get: vi.fn((url) => Promise.resolve({ data: url === '/leaders' ? leaders : reportData })) }
    const first = await getReportAffiliates(api)
    const second = await getReportAffiliates(api)
    expect(first.data).toHaveLength(2)
    expect(second.data).toBe(first.data)
  })

  it('Informes pide lo de siempre (puede ser de hace un rato); Exportar, al día', async () => {
    const api = { get: vi.fn((url) => Promise.resolve({ data: url === '/leaders' ? leaders : reportData })) }
    await getReportAffiliates(api)
    expect(api.get).toHaveBeenCalledWith('/affiliates/report-data?v=2')
    await getReportAffiliates(api, { fresh: true })
    expect(api.get).toHaveBeenCalledWith('/affiliates/report-data?v=2&fresh=1')
  })
})

describe('solo las columnas de los informes que cuentan (?set=resumen, punto 58)', () => {
  const full = {
    v: 2,
    columns: ['personCedula', 'leaderCedula', 'crossStatus', 'photoStatus', 'votingDepartment', 'votingMunicipality', 'votingLocality', 'votingPlace', 'registeredAt', 'person.firstName', 'person.phone'],
    dict: {
      leaderCedula: ['2001', '9999'],
      crossStatus: ['found', 'not_found', 'not_crossed'],
      photoStatus: ['approved', 'pending'],
      votingDepartment: ['ATLÁNTICO', 'BOLIVAR'],
      votingMunicipality: ['BARRANQUILLA', 'SOLEDAD', 'CARTAGENA'],
      votingLocality: ['RIOMAR', 'SUROCCIDENTE'],
      votingPlace: ['COLEGIO SAN JOSÉ'],
    },
    time: ['registeredAt'],
    rows: [
      ['3001', 0, 0, 0, 0, 0, 0, 0, Date.parse('2026-10-14T13:20:05.123Z'), 'ANA', '300'],
      ['3002', 0, 0, 1, 0, 1, null, 0, Date.parse('2026-10-15T13:20:05.123Z'), 'BETO', null],
      ['3003', 1, 0, null, 1, 2, null, null, Date.parse('2026-10-16T13:20:05.123Z'), 'EVA', '301'],
      ['3004', 0, 1, null, null, null, null, null, Date.parse('2026-10-16T14:00:00.000Z'), 'LUZ', null],
      ['3005', 1, 2, null, null, null, null, null, null, 'SOL', null],
    ],
  }
  // Lo mismo que manda el servidor con ?set=resumen: esas columnas, en ese orden
  const SET = ['leaderCedula', 'crossStatus', 'photoStatus', 'votingDepartment', 'votingMunicipality', 'votingLocality', 'registeredAt']
  const slim = {
    v: 2,
    set: 'resumen',
    columns: SET,
    dict: Object.fromEntries(SET.filter((c) => full.dict[c]).map((c) => [c, full.dict[c]])),
    time: ['registeredAt'],
    rows: full.rows.map((r) => SET.map((c) => r[full.columns.indexOf(c)])),
  }

  it('Totales de la Campaña y su desglose dan lo mismo que con todas las columnas', async () => {
    const { countAffiliates, totalsBy } = await import('./campaignTotals.js')
    const a = hydrateAffiliates(full, leaders)
    const b = hydrateAffiliates(slim, leaders)
    expect(countAffiliates(b)).toEqual(countAffiliates(a))
    for (const kind of ['coordinators', 'leaders']) {
      const data = (list) => ({ coordinators: [leaders[0].coordinator], leaders, affiliates: list, conflicts: [] })
      expect(totalsBy(kind, data(b))).toEqual(totalsBy(kind, data(a)))
    }
    const localities = (list) => list.map((x) => x.votingLocality ?? 'SIN LOCALIDAD')
    expect(localities(b)).toEqual(localities(a))
    expect(b.map((x) => x.registeredAt)).toEqual(a.map((x) => x.registeredAt))
    expect(b[0].leader.coordinator.groupCode).toBe('G1')
  })

  it('leer algo que no vino es un error enseguida (en desarrollo y en la QA), no un vacío callado', () => {
    const [x] = hydrateAffiliates(slim, leaders)
    expect(() => x.person.phone).toThrow('«person.phone»')
    expect(() => x.personCedula).toThrow('«personCedula»')
    expect(() => x.person.cedula).toThrow('«personCedula»')
    expect(() => x.votingPlace).toThrow('no viene en los datos «resumen»')
    // Con la tabla completa, nada cambia
    expect(hydrateAffiliates(full, leaders)[0].person.cedula).toBe('3001')
  })

  it('pide la ruta con ?set=resumen, y con fresh también', async () => {
    const { reportDataPath, REPORT_SUMMARY_PATH } = await import('./reportData.js')
    expect(REPORT_SUMMARY_PATH).toBe('/affiliates/report-data?v=2&set=resumen')
    expect(reportDataPath(true, 'resumen')).toBe('/affiliates/report-data?v=2&set=resumen&fresh=1')
    expect(reportDataPath(false)).toBe('/affiliates/report-data?v=2')
  })
})

// Punto 68: Consolidado, Distribución por puesto y Puestos de votación por coordinador cuentan por zona,
// puesto y mesa, sin nada de la persona
describe('solo las columnas de los informes que cuentan por puesto (?set=conteos, punto 68)', () => {
  const columns = [
    'personCedula',
    'leaderCedula',
    'crossStatus',
    'photoStatus',
    'votingDepartment',
    'votingMunicipality',
    'votingZone',
    'votingLocality',
    'votingPlace',
    'votingAddress',
    'votingTable',
    'registeredAt',
    'person.firstName',
    'person.phone',
  ]
  const full = {
    v: 2,
    columns,
    dict: {
      leaderCedula: ['2001', '9999'],
      crossStatus: ['found', 'not_found', 'not_crossed'],
      photoStatus: ['approved', 'pending'],
      votingDepartment: ['ATLÁNTICO'],
      votingMunicipality: ['BARRANQUILLA', 'SOLEDAD'],
      votingZone: ['01', '02'],
      votingLocality: ['RIOMAR', 'SUROCCIDENTE'],
      votingPlace: ['COLEGIO SAN JOSÉ', 'ESCUELA 2'],
      votingAddress: ['CALLE 1', 'CARRERA 2'],
      votingTable: ['1', '7'],
    },
    time: ['registeredAt'],
    rows: [
      ['3001', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, Date.parse('2026-10-14T13:20:05.123Z'), 'ANA', '300'],
      ['3002', 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, Date.parse('2026-10-15T13:20:05.123Z'), 'BETO', null],
      ['3003', 1, 0, null, 0, 1, 1, 1, 1, 1, 0, Date.parse('2026-10-16T13:20:05.123Z'), 'EVA', '301'],
      ['3004', 0, 1, null, null, null, null, null, null, null, null, Date.parse('2026-10-16T14:00:00.000Z'), 'LUZ', null],
      ['3005', 1, 2, null, null, null, null, null, null, null, null, null, 'SOL', null],
    ],
  }
  // Lo mismo que manda el servidor con ?set=conteos (backend REPORT_SETS.conteos), en ese orden
  const SET = [
    'leaderCedula',
    'crossStatus',
    'photoStatus',
    'votingDepartment',
    'votingMunicipality',
    'votingZone',
    'votingLocality',
    'votingPlace',
    'votingAddress',
    'votingTable',
    'registeredAt',
  ]
  const slim = {
    v: 2,
    set: 'conteos',
    columns: SET,
    dict: Object.fromEntries(SET.filter((c) => full.dict[c]).map((c) => [c, full.dict[c]])),
    time: ['registeredAt'],
    rows: full.rows.map((r) => SET.map((c) => r[columns.indexOf(c)])),
  }

  it('Consolidado, con cualquier nivel, da lo mismo que con todas las columnas', async () => {
    const { buildConsolidated, LEVELS } = await import('./consolidated.js')
    const a = hydrateAffiliates(full, leaders)
    const b = hydrateAffiliates(slim, leaders)
    const ids = Object.keys(LEVELS)
    for (const level of ids)
      for (const second of ids) {
        if (second === level) continue
        for (const crossFilter of ['all', 'found', 'not_found']) {
          const opts = { levels: [level, second], crossFilter, groupNames: { G1: 'Grupo 1' } }
          expect(buildConsolidated(b, opts)).toEqual(buildConsolidated(a, opts))
        }
      }
  })

  it('Distribución por puesto, municipio, zona y localidad da lo mismo', async () => {
    const { buildDistribution } = await import('./distribution.js')
    const a = hydrateAffiliates(full, leaders)
    const b = hydrateAffiliates(slim, leaders)
    for (const groupBy of ['place', 'municipality', 'zone', 'locality']) expect(buildDistribution(b, groupBy)).toEqual(buildDistribution(a, groupBy))
  })

  it('no trae a la persona: leer su nombre o celular es un error enseguida', async () => {
    const { reportDataPath } = await import('./reportData.js')
    const [x] = hydrateAffiliates(slim, leaders)
    expect(() => x.person.firstName).toThrow('no viene en los datos «conteos»')
    expect(() => x.personCedula).toThrow('«personCedula»')
    expect(x.votingTable).toBe('1')
    expect(reportDataPath(false, 'conteos')).toBe('/affiliates/report-data?v=2&set=conteos')
    expect(reportDataPath(false, 'otro')).toBe('/affiliates/report-data?v=2')
  })
})
