import { describe, expect, it, vi } from 'vitest'

vi.mock('../api/axios.js', () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn(() => Promise.resolve({ data: {} })) },
}))

import api from '../api/axios.js'
import { filterCampaignRows, splitForApproval } from './campaignVerify.js'
import {
  campaignAdapter,
  coordinatorAdapter,
  coordinatorAlertChip,
  coordinatorGroupAlerts,
  coordinatorGroupField,
} from './verifyAdapters.js'

const rows = [
  { id: 1, cedula: '101', firstName: 'ANA', lastName: 'PÉREZ', alerts: [] },
  { id: 2, cedula: '102', firstName: 'LUIS', lastName: 'GÓMEZ', alerts: [{ kind: 'phone_repeated', tone: 'bad', count: 4 }] },
  { id: 3, cedula: '103', firstName: 'MARTA', lastName: 'DÍAZ', alerts: [] },
]

describe('la tabla de verificar sirve para las dos', () => {
  it('lo de los coordinadores va por número de registro (saltados y aprobar de a varios)', () => {
    const keyOf = coordinatorAdapter().keyOf
    expect(filterCampaignRows(rows, { chip: 'skipped', skipped: new Set([3]), keyOf }).map((r) => r.id)).toEqual([3])
    const split = splitForApproval(rows, [1, 2], keyOf)
    expect(split.ok.map((r) => r.id)).toEqual([1])
    expect(split.withAlerts.map((r) => r.id)).toEqual([2])
    // La de otra campaña sigue por cédula
    expect(filterCampaignRows(rows, { chip: 'skipped', skipped: new Set(['101']) }).map((r) => r.id)).toEqual([1])
  })

  it('cada una guarda en lo suyo', async () => {
    await coordinatorAdapter().decide([1, 2], 'ok')
    expect(api.post).toHaveBeenLastCalledWith('/coordinator-verify/decide', { ids: [1, 2], decision: 'ok' })
    await coordinatorAdapter().fix(rows[0], 'phone', '300')
    expect(api.post).toHaveBeenLastCalledWith('/coordinator-verify/drafts/1/fix', { field: 'phone', value: '300' })
    await coordinatorAdapter().loadGroup(2, 'phone_repeated')
    expect(api.get).toHaveBeenLastCalledWith('/coordinator-verify/group', { params: { id: 2, kind: 'phone_repeated' } })
    await campaignAdapter('/campaign-verify/5', 'Campaña A').decide(['101'], 'rejected', { reason: 'deceased' })
    expect(api.post).toHaveBeenLastCalledWith('/campaign-verify/5/decide', { cedulas: ['101'], decision: 'rejected', reason: 'deceased' })
  })
})

describe('«Ver los N» en lo de los coordinadores', () => {
  it('se abren las alertas de grupo (el mismo celular o dirección, cédulas seguidas), no el celular inventado', () => {
    const alerts = [
      { kind: 'phone_repeated', count: 4 },
      { kind: 'phone_fake' },
      { kind: 'address_majority', count: 12 },
      { kind: 'cedula_sequence', count: 3 },
      { kind: 'address_incomplete', count: 1 },
    ]
    expect(coordinatorGroupAlerts(alerts).map((a) => a.kind)).toEqual(['phone_repeated', 'address_majority', 'cedula_sequence'])
    expect(coordinatorAlertChip({ kind: 'phone_own' })).toBe('Celular')
    expect(coordinatorAlertChip({ kind: 'address_repeated' })).toBe('Dirección')
    expect(coordinatorAlertChip({ kind: 'address_majority' })).toBe('Mitad, misma dirección')
    expect(coordinatorAlertChip({ kind: 'cedula_sequence' })).toBe('Cédulas seguidas')
    expect(coordinatorGroupField('address_own')).toBe('address')
    expect(coordinatorGroupField('cedula_sequence')).toBe('cedula')
  })

  it('el título y lo que se le dice a quien verifica', () => {
    const ad = coordinatorAdapter()
    expect(ad.groupTitle('phone_repeated', '3001112233')).toBe('El mismo celular: 3001112233')
    expect(ad.groupTitle('cedula_sequence', '1045000001 a 1045000003')).toBe('Cédulas seguidas: 1045000001 a 1045000003')
    expect(ad.groupSubtitle({ text: 'La dirección CALLE 1 está en 6 afiliados.' }, 'address_incomplete')).toBe(
      'La dirección CALLE 1 está en 6 afiliados. Mira si es una familia o un edificio, o si se ve inventado.',
    )
    expect(ad.flagged({ alerts: [{ kind: 'cedula_sequence' }] }, 'cedula')).toBe(true)
    expect(ad.flagged({ alerts: [{ kind: 'phone_fake' }] }, 'address')).toBe(false)
    expect(ad.alertShort({ kind: 'phone_fake' })).toBe('Celular inventado')
    expect(ad.returnedNotice(3)).toBe('↩ Devolviste 3 para corregir: le llegan al coordinador con lo que marcaste.')
  })
})
