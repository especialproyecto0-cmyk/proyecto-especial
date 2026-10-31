import { describe, it, expect } from 'vitest'
import {
  agoText,
  backupTitle,
  copyAge,
  ofText,
  dayTitle,
  expiryText,
  filterBackups,
  groupByDay,
  kindCounts,
  campaignOptions,
  campaignOptionLabel,
  newestFull,
  protection,
  restoreRows,
  scopeText,
  size,
  timeText,
  whenText,
} from './backupList.js'

// 21 oct 2026, 10:41 a. m. en Colombia
const NOW = '2026-10-21T15:41:00.000Z'
// Las horas llevan espacios que no parten la línea
const plain = (text) => text.replace(/\u00a0/g, ' ')
const b = (over) => ({
  id: 'x',
  createdAt: NOW,
  kind: 'auto',
  reason: null,
  scope: 'all',
  campaigns: [
    { id: 1, name: 'Concejo', affiliates: 10 },
    { id: 2, name: 'Edil Norte', affiliates: 5 },
  ],
  bytes: 1000,
  expiresAt: null,
  ...over,
})

describe('fechas en hora de Colombia', () => {
  it('la hora y el día', () => {
    expect(plain(timeText('2026-10-21T08:02:00Z'))).toBe('3:02 a. m.')
    expect(plain(timeText('2026-10-20T23:15:00Z'))).toBe('6:15 p. m.')
    expect(dayTitle('2026-10-21T08:02:00Z', NOW)).toBe('Hoy, 21 de octubre')
    // 11 p. m. del 20 en Colombia es 4 a. m. del 21 en UTC: sigue siendo ayer
    expect(dayTitle('2026-10-21T04:00:00Z', NOW)).toBe('Ayer, 20 de octubre')
    expect(dayTitle('2026-10-12T14:20:00Z', NOW)).toBe('12 de octubre')
    expect(dayTitle('2025-12-31T14:20:00Z', NOW)).toBe('31 de diciembre de 2025')
    expect(plain(whenText('2026-10-12T14:20:00Z', NOW))).toBe('12 oct, 9:20 a. m.')
    expect(plain(ofText('2026-10-12T14:20:00Z', NOW))).toBe('del 12 oct, 9:20 a. m.')
    expect(plain(ofText('2026-10-21T08:02:00Z', NOW))).toBe('de hoy, 3:02 a. m.')
  })
  it('hace cuánto', () => {
    expect(agoText('2026-10-21T15:00:00Z', NOW)).toBe('hace menos de una hora')
    expect(agoText('2026-10-21T08:02:00Z', NOW)).toBe('hace 7 h')
    expect(agoText('2026-10-20T08:02:00Z', NOW)).toBe('ayer')
    expect(agoText('2026-09-28T08:02:00Z', NOW)).toBe('hace 23 días')
  })
  it('el tamaño', () => {
    expect(size(8_400_000)).toBe('8,4 MB')
    expect(size(900_000)).toBe('900 KB')
    expect(size(10)).toBe('1 KB')
  })
})

describe('qué es cada respaldo', () => {
  it('el título dice qué pasó', () => {
    expect(backupTitle(b())).toBe('De cada noche')
    expect(backupTitle(b({ kind: 'before', reason: 'Borrar TODO' }))).toBe('Antes de: Borrar TODO')
    expect(backupTitle(b({ kind: 'manual' }))).toBe('Hecho a mano')
    expect(backupTitle(b({ kind: 'manual', uploaded: true }))).toBe('Subido desde el computador')
  })
  it('de qué campañas', () => {
    expect(scopeText(b())).toBe('Las 2 campañas')
    expect(scopeText(b({ scope: 'campaigns', campaigns: [{ id: 1, name: 'Concejo' }] }))).toBe('Concejo')
  })
  it('cuándo vence (días de calendario en Colombia)', () => {
    expect(expiryText(b({ expiresAt: '2026-11-20T15:41:00Z' }), NOW)).toBe('vence en 30 días')
    expect(expiryText(b({ expiresAt: '2026-10-22T08:00:00Z' }), NOW)).toBe('vence mañana')
    expect(expiryText(b({ expiresAt: '2026-10-21T20:00:00Z' }), NOW)).toBe('vence hoy')
    expect(expiryText(b({ expiresAt: '2026-10-21T20:00:00Z', uploaded: true }), NOW)).toBe('se quita en 5 h')
    expect(expiryText(b({ expiresAt: null }), NOW)).toBeNull()
  })
})

describe('la lista', () => {
  const list = [
    b({ id: 'a', createdAt: '2026-10-21T15:41:00Z', kind: 'before', scope: 'campaigns', campaigns: [{ id: 1, name: 'Concejo' }] }),
    b({ id: 'b', createdAt: '2026-10-21T08:02:00Z' }),
    b({ id: 'c', createdAt: '2026-10-20T23:15:00Z', kind: 'before', scope: 'campaigns', campaigns: [{ id: 2, name: 'Edil Norte' }] }),
    b({ id: 'd', createdAt: '2026-10-12T14:20:00Z', kind: 'manual', uploaded: true }),
  ]
  it('por día, del más nuevo al más viejo', () => {
    expect(groupByDay(list, NOW).map((g) => [g.title, g.items.map((i) => i.id)])).toEqual([
      ['Hoy, 21 de octubre', ['a', 'b']],
      ['Ayer, 20 de octubre', ['c']],
      ['12 de octubre', ['d']],
    ])
  })
  it('filtros por tipo y por campaña (los de todas cuentan para cada una)', () => {
    expect(kindCounts(list)).toEqual({ all: 4, before: 2, auto: 1, uploaded: 1 })
    expect(filterBackups(list, 'before', null).map((x) => x.id)).toEqual(['a', 'c'])
    expect(filterBackups(list, 'all', 2).map((x) => x.id)).toEqual(['b', 'c', 'd'])
    expect(campaignOptions(list).current.map((o) => [o.id, o.name, o.count])).toEqual([
      [1, 'Concejo', 3],
      [2, 'Edil Norte', 3],
    ])
    expect(campaignOptions(list).gone).toEqual([])
  })
  it('el filtro de campañas: las de hoy con su nombre de hoy, y las eliminadas aparte, con su fecha', () => {
    const backups = [
      { id: 'n2', createdAt: '2026-10-30T07:16:00Z', campaigns: [{ id: 5, name: 'RC' }] },
      { id: 'del9', createdAt: '2026-10-29T01:59:00Z', deletedCampaignId: 9, campaigns: [{ id: 9, name: 'Rachid' }] },
      { id: 'n1', createdAt: '2026-10-28T07:54:00Z', campaigns: [{ id: 5, name: 'RC viejo' }, { id: 9, name: 'Rachid' }, { id: 7, name: 'Rachid' }] },
    ]
    const { current, gone } = campaignOptions(backups, [{ id: 5, name: 'RC' }, { id: 6, name: 'Sin respaldos' }])
    expect(current.map((o) => [o.name, o.count])).toEqual([['RC', 2]])
    expect(gone.map((o) => [o.id, o.name])).toEqual([
      [9, 'Rachid'],
      [7, 'Rachid'],
    ])
    expect(campaignOptionLabel(current[0], NOW)).toBe('RC · 2 respaldos')
    expect(campaignOptionLabel(gone[0], NOW)).toBe('Rachid · eliminada el 28 oct · 2 respaldos')
    expect(campaignOptionLabel(gone[1], NOW)).toBe('Rachid · último respaldo del 28 oct · 1 respaldo')
    expect(scopeText(backups[2], new Set([5]))).toBe('RC viejo, Rachid (eliminada), Rachid (eliminada)')
  })
  it('dos eliminadas con el mismo nombre el mismo día: también la hora', () => {
    const backups = [
      { id: 'x', createdAt: '2026-10-30T03:42:00Z', deletedCampaignId: 3, campaigns: [{ id: 3, name: 'Rachid' }] },
      { id: 'y', createdAt: '2026-10-29T22:10:00Z', deletedCampaignId: 2, campaigns: [{ id: 2, name: 'Rachid' }] },
      { id: 'z', createdAt: '2026-10-29T21:00:00Z', deletedCampaignId: 4, campaigns: [{ id: 4, name: 'Otra' }] },
    ]
    const { gone } = campaignOptions(backups, [])
    // La hora va sin partirse (espacios que no se cortan)
    expect(gone.map((o) => campaignOptionLabel(o, NOW).replace(/\u00a0/g, ' '))).toEqual([
      'Rachid · eliminada el 29 oct, 10:42 p. m. · 1 respaldo',
      'Rachid · eliminada el 29 oct, 5:10 p. m. · 1 respaldo',
      'Otra · eliminada el 29 oct · 1 respaldo',
    ])
    // Hasta el minuto igual: su número
    const twin = campaignOptions([backups[0], { ...backups[0], id: 'w', deletedCampaignId: 8, campaigns: [{ id: 8, name: 'Rachid' }] }], [])
    expect(twin.gone.map((o) => campaignOptionLabel(o, NOW).split(' · ')[0])).toEqual(['Rachid (n.º 3)', 'Rachid (n.º 8)'])
  })
  it('el más reciente de todas las campañas (no uno subido)', () => {
    expect(newestFull(list).id).toBe('b')
    expect(newestFull([list[0]])).toBeNull()
  })
})

describe('arriba: ¿estás protegido?', () => {
  const data = (over) => ({ now: NOW, store: 's3', nightly: { lastError: null }, lastAuto: { createdAt: '2026-10-21T08:02:00Z' }, ...over })
  it('todo bien, o qué falla', () => {
    expect(protection(data())).toBe('ok')
    expect(protection(data({ store: 'local' }))).toBe('local')
    expect(protection(data({ lastAuto: null }))).toBe('none')
    expect(protection(data({ lastAuto: { createdAt: '2026-10-20T08:02:00Z' } }))).toBe('stale')
    expect(protection(data({ nightly: { lastError: 'Amazon no respondió' } }))).toBe('error')
  })
  it('la copia en el computador: de hace cuántos días son los datos', () => {
    expect(copyAge(null, NOW)).toEqual({ days: null, stale: true })
    expect(copyAge({ backupCreatedAt: '2026-10-10T08:00:00Z' }, NOW)).toEqual({ days: 11, stale: false })
    expect(copyAge({ backupCreatedAt: '2026-09-28T08:00:00Z' }, NOW)).toEqual({ days: 23, stale: true })
  })
})

describe('restaurar: qué vuelve y qué se pierde', () => {
  it('compara con cómo está hoy', () => {
    const rows = restoreRows({
      counts: { affiliates: 12480, leaders: 412, coordinators: 23, users: 460 },
      current: { counts: { affiliates: 0, leaders: 0, coordinators: 23, users: 462 } },
    })
    expect(rows.map((r) => [r.label, r.backup, r.now, r.change.text, r.change.tone])).toEqual([
      ['Afiliados', 12480, 0, 'vuelven 12.480', 'gain'],
      ['Líderes', 412, 0, 'vuelven 412', 'gain'],
      ['Coordinadores', 23, 23, 'igual', 'same'],
      ['Usuarios', 460, 462, 'hoy hay 2 más: se pierden', 'lose'],
    ])
    expect(restoreRows({ counts: { users: 1 }, current: { counts: { users: 2 } } })[3].change.text).toBe('hoy hay 1 más: se pierde')
  })
  it('si la campaña ya no existe, vuelve todo', () => {
    const rows = restoreRows({ counts: { affiliates: 5, leaders: 0, coordinators: 1, users: 2 }, current: null })
    expect(rows.map((r) => [r.now, r.change.text])).toEqual([
      [null, 'vuelven 5'],
      [null, '—'],
      [null, 'vuelven 1'],
      [null, 'vuelven 2'],
    ])
  })
})
