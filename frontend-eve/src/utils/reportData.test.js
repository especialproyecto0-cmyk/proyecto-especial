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
    expect(api.get).toHaveBeenCalledWith('/affiliates/report-data')
    await getReportAffiliates(api, { fresh: true })
    expect(api.get).toHaveBeenCalledWith('/affiliates/report-data?fresh=1')
  })
})
