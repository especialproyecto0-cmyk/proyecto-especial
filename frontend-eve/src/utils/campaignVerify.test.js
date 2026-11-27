import { describe, expect, it } from 'vitest'
import {
  CAMPAIGN_REJECT_OPTIONS,
  CAMPAIGN_RETURN_OPTIONS,
  filterCampaignRows,
  groupAlerts,
  groupProgress,
  groupStatusText,
  groupTitle,
  keepSkipped,
  nextCedula,
  packetTitle,
  progressLine,
  shortcutFor,
  splitForApproval,
} from './campaignVerify.js'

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

describe('En equipo: paquete, aprobar de a varios, «Ver los N» y atajos', () => {
  it('el título del paquete: un líder, o un coordinador con sus líderes', () => {
    expect(packetTitle({ leaderName: 'CARLOS RUIZ', coordinatorName: 'ANA GOMEZ' })).toBe('Líder Carlos Ruiz')
    expect(packetTitle({ leaderName: null, coordinatorName: 'ANA GOMEZ' })).toBe('Ana Gomez y sus líderes')
  })

  it('aprobar de a varios: solo los que no tienen aviso', () => {
    const rows = [
      { cedula: '1', alerts: [] },
      { cedula: '2', alerts: [{ kind: 'phone', count: 2 }] },
      { cedula: '3' },
      { cedula: '4', alerts: [] },
    ]
    const { ok, withAlerts } = splitForApproval(rows, ['1', '2', '3'])
    expect(ok.map((r) => r.cedula)).toEqual(['1', '3'])
    expect(withAlerts.map((r) => r.cedula)).toEqual(['2'])
  })

  it('«Ver los N» solo para el celular o la dirección repetidos', () => {
    const alerts = [
      { kind: 'census', tone: 'bad' },
      { kind: 'phone', count: 2 },
      { kind: 'address', count: 10 },
      { kind: 'address', count: 1 },
    ]
    expect(groupAlerts(alerts).map((a) => `${a.kind}:${a.count}`)).toEqual(['phone:2', 'address:10'])
    expect(groupAlerts(undefined)).toEqual([])
  })

  it('cómo va cada uno del grupo', () => {
    expect(groupStatusText({ status: 'pending' })).toBe('Por verificar')
    expect(groupStatusText({ status: 'ok' })).toBe('✓ Correcto')
    expect(groupStatusText({ status: 'ok', leftOut: true })).toBe('✓ Correcto · no entró: lo dejó por fuera el Admin')
    expect(groupStatusText({ status: 'rejected', reason: 'deceased' }, { deceased: 'Fallecido' })).toBe('✗ No entra: fallecido')
    expect(groupStatusText({ status: 'returned', returnFields: ['phone', 'address'] })).toBe('↩ Devuelto: el celular, la dirección')
  })

  it('los atajos no cuentan mientras se escribe en un dato', () => {
    expect(shortcutFor({ key: '1', target: { tagName: 'BODY' } })).toBe('ok')
    expect(shortcutFor({ key: '3', target: { tagName: 'DIV' } })).toBe('rejected')
    expect(shortcutFor({ key: 's', target: { tagName: 'BUTTON' } })).toBe('skip')
    expect(shortcutFor({ key: '1', target: { tagName: 'INPUT' } })).toBeNull()
    expect(shortcutFor({ key: '1', target: { tagName: 'DIV', isContentEditable: true } })).toBeNull()
    expect(shortcutFor({ key: '1', ctrlKey: true, target: { tagName: 'BODY' } })).toBeNull()
    expect(shortcutFor({ key: 'x', target: { tagName: 'BODY' } })).toBeNull()
  })
})

describe('la foto en devolver y en «No entra»', () => {
  it('«La foto» está en devolver, antes de «Otro dato»', () => {
    const ids = CAMPAIGN_RETURN_OPTIONS.map(([id]) => id)
    expect(ids).toContain('photo')
    expect(ids.indexOf('photo')).toBe(ids.indexOf('other') - 1)
  })
  it('«La foto es falsa o repetida» está en «No entra», antes de «Otro»', () => {
    const ids = CAMPAIGN_REJECT_OPTIONS.map(([id]) => id)
    expect(ids.at(-2)).toBe('fake_photo')
    expect(ids.at(-1)).toBe('other')
    expect(ids).toContain('deceased')
    expect(ids).not.toContain('removed_before')
  })
})
