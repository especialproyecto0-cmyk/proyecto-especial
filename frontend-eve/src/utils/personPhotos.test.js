import { describe, it, expect } from 'vitest'
import { shortDate, photoCaption, photoShortLabel, groupPersonPhotos, personPhotoCaption, meetingPhoto } from './personPhotos.js'

const at = (y, m, d) => new Date(y, m - 1, d, 12).toISOString()

describe('fotos de la ficha', () => {
  it('fecha corta en español', () => {
    expect(shortDate(at(2026, 10, 3))).toBe('3 oct 2026')
    expect(shortDate(null)).toBe('')
  })

  it('la leyenda dice qué es, de cuándo y quién la tomó', () => {
    expect(photoCaption({ kind: 'affiliate', status: 'approved', date: at(2026, 10, 1) })).toBe(
      'Foto del volante (día importante) · Foto aprobada · 1 oct 2026',
    )
    expect(photoCaption({ kind: 'registry', date: at(2026, 10, 30), pedagogoName: 'ADRIANA RAMOS' })).toBe(
      'Foto de registro · la tomó Adriana Ramos al digitar · 30 oct 2026',
    )
    expect(photoCaption({ kind: 'house', date: at(2026, 10, 3), pedagogoName: 'PEDRO GÓMEZ', status: 'flagged' })).toBe(
      'Casa · Visita del 3 oct 2026 · PEDRO GÓMEZ · Marcar para eliminar',
    )
    expect(photoCaption({ kind: 'leaderVisit', date: at(2026, 9, 20), pedagogoName: null, status: 'ok' })).toBe(
      'Líder · Visita del 20 sep 2026 · Seguro (todo bien)',
    )
    expect(photoCaption({ kind: 'affiliateRound', roundName: 'RONDA 1', date: at(2026, 9, 15), pedagogoName: 'LUIS' })).toBe(
      'RONDA 1 · 15 sep 2026 · LUIS',
    )
  })

  it('agrupa sin perder la posición de cada foto en la lista completa', () => {
    const photos = [
      { key: 'g', kind: 'registry', date: at(2026, 10, 30) },
      { key: 'a', kind: 'affiliate', status: 'approved', date: at(2026, 10, 1) },
      { key: 'l', kind: 'leaderVisit', status: 'ok', date: at(2026, 10, 3) },
      { key: 'h', kind: 'house', status: 'ok', date: at(2026, 10, 3) },
      { key: 'r', kind: 'affiliateRound', roundName: 'RONDA 1', date: at(2026, 9, 15) },
    ]
    const groups = groupPersonPhotos(photos)
    expect(groups.map((g) => [g.title, g.items.map((p) => p.index)])).toEqual([
      ['Foto de registro (la tomó quien lo digitó)', [0]],
      ['Foto del volante (día importante)', [1]],
      ['Visitas de Pedagogía de Líderes', [2, 3]],
      ['Rondas de Pedagogía de Afiliados', [4]],
    ])
    expect(groups[2].items[1].caption).toContain('Casa')
    expect(groupPersonPhotos([photos[4]]).map((g) => g.id)).toEqual(['rounds'])
    expect(groupPersonPhotos([])).toEqual([])
  })
})

describe('etiqueta corta de la miniatura', () => {
  it('qué es y de cuándo', () => {
    expect(photoShortLabel({ kind: 'house', date: at(2026, 10, 3) })).toBe('Casa · 3 oct 2026')
    expect(photoShortLabel({ kind: 'affiliate', status: 'approved' })).toBe('Foto aprobada')
    expect(photoShortLabel({ kind: 'affiliateRound', roundName: 'RONDA 1', date: at(2026, 9, 15) })).toBe('RONDA 1 · 15 sep 2026')
  })
})

describe('la foto de la persona arriba en la ficha', () => {
  it('dice si es la de registro (la tomó el coordinador al digitar) o la pusieron aparte', () => {
    const at30 = at(2026, 10, 30)
    expect(personPhotoCaption({ kind: 'registro', byName: 'ADRIANA RAMOS', byRole: 'coordinator', at: at30 })).toBe(
      'Foto de registro · la tomó Adriana Ramos (Coordinador) al digitar · 30 oct 2026',
    )
    expect(personPhotoCaption({ kind: 'persona', byName: 'ADMIN PRUEBA', byRole: 'admin', at: at30 })).toBe(
      'Foto de la persona · la puso Admin Prueba (Admin) · 30 oct 2026',
    )
    expect(personPhotoCaption(null)).toBe('')
  })
})

describe('fotos de las reuniones a las que fue', () => {
  const m = meetingPhoto({ id: 7, name: 'Líderes del sur', place: 'Sonalis', startsAt: '2026-11-08T15:00:00', url: 'u', thumbUrl: 't' })

  it('dicen de qué reunión son, dónde y cuándo', () => {
    expect(m).toMatchObject({ key: 'meeting-7', kind: 'meeting', url: 'u', thumbUrl: 't' })
    expect(photoCaption(m)).toBe('Reunión «Líderes del sur» · Sonalis · 8 nov 2026')
    expect(photoShortLabel(m)).toBe('Líderes del sur · 8 nov 2026')
  })

  it('van en su propio grupo, al final', () => {
    const groups = groupPersonPhotos([{ key: 'r1', kind: 'affiliateRound', roundName: 'R1', date: '2026-11-01T12:00:00' }, m])
    expect(groups.map((g) => g.id)).toEqual(['rounds', 'meetings'])
    expect(groups[1]).toMatchObject({ title: 'Reuniones a las que fue', items: [{ key: 'meeting-7', index: 1 }] })
  })
})
