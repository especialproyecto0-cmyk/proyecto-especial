import { describe, expect, it } from 'vitest'
import { filterCampaignRows, groupProgress, groupTitle, keepSkipped, nextCedula, progressLine } from './campaignVerify.js'

const rows = [
  { cedula: '1', group: 'C1|', firstName: 'ANDREA', lastName: 'MOLINA', phone: '3001112233', alerts: [] },
  { cedula: '2', group: 'C1|', firstName: 'CARLOS', lastName: 'RUIZ', phone: '3004445566', alerts: [{ kind: 'census' }] },
  { cedula: '3', group: 'C1|L2', firstName: 'MARÍA JOSÉ', lastName: 'GÓMEZ', phone: '3007778899', alerts: [] },
]
const groups = [
  { key: 'C1|', coordinatorName: 'ANDREA MOLINA', leaderName: null, total: 3, pending: 2 },
  { key: 'C1|L2', coordinatorName: 'ANDREA MOLINA', leaderName: 'CARLOS RUIZ', total: 120, pending: 87 },
]

describe('verificar una campaña: la cola', () => {
  it('el siguiente es el primero que no se saltó; los saltados que ya se decidieron salen', () => {
    expect(nextCedula(rows, new Set())).toBe('1')
    expect(nextCedula(rows, new Set(['1', '2']))).toBe('3')
    expect(nextCedula(rows, new Set(['1', '2', '3']))).toBe(null)
    expect([...keepSkipped(new Set(['2', '9']), rows)]).toEqual(['2'])
  })

  it('el avance del grupo de la persona que se ve', () => {
    const p = groupProgress(groups, rows, rows[2], new Set())
    expect(p).toMatchObject({ title: 'Líder Carlos Ruiz', position: 34, total: 120, percent: 28 })
    expect(progressLine(p)).toBe('Vas en 34 de 120')
    expect(groupTitle(groups[0])).toBe('El coordinador y sus líderes')
    expect(progressLine(groupProgress(groups, rows, rows[0], new Set(['2'])))).toBe('Vas en 2 de 3 · 1 saltado')
  })

  it('la tabla: buscar sin tildes, por cédula o celular, por grupo y con aviso', () => {
    expect(filterCampaignRows(rows, { query: 'maria gomez' }).map((r) => r.cedula)).toEqual(['3'])
    expect(filterCampaignRows(rows, { query: '300-444' }).map((r) => r.cedula)).toEqual(['2'])
    expect(filterCampaignRows(rows, { group: 'C1|' }).map((r) => r.cedula)).toEqual(['1', '2'])
    expect(filterCampaignRows(rows, { chip: 'alerts' }).map((r) => r.cedula)).toEqual(['2'])
    expect(filterCampaignRows(rows, { chip: 'skipped', skipped: new Set(['3']) }).map((r) => r.cedula)).toEqual(['3'])
  })
})
