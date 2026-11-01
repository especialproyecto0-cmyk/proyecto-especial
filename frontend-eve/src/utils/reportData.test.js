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
