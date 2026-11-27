import { describe, it, expect } from 'vitest'
import {
  activeFilters,
  afterText,
  defaultTab,
  excelFileName,
  historyLine,
  namesPreview,
  nowText,
  personName,
  removedParams,
  removedWhen,
  removedWhy,
  rowChip,
} from './removedAffiliates.js'
import { REMOVAL_REASON_OPTIONS, removalBody } from './removalReasons.js'
import { ALERT_KIND_LABELS } from './coordinatorAlerts.js'
import { REJECT_OPTIONS } from './coordinatorDigit.js'

describe('el motivo al eliminar (opcional)', () => {
  it('solo manda lo que se llenó', () => {
    expect(removalBody('', '')).toEqual({})
    expect(removalBody('fallecio', '  murió   en octubre ')).toEqual({ reason: 'fallecio', note: 'murió en octubre' })
    expect(removalBody('', 'x'.repeat(400)).note).toHaveLength(300)
  })
  it('los mismos motivos que el servidor', () => {
    expect(REMOVAL_REASON_OPTIONS.map((o) => o.value)).toEqual([
      'fallecio',
      'no_vive_aqui',
      'otro_compromiso',
      'no_ubicado',
      'repetido',
      'otro',
    ])
  })
})

describe('la verificación de lo que digitan los coordinadores', () => {
  it('la alerta y el motivo de rechazo «ya se había eliminado»', () => {
    expect(ALERT_KIND_LABELS.removed_before).toBe('ya se había eliminado como afiliado')
    expect(REJECT_OPTIONS.find(([id]) => id === 'removed_before')?.[1]).toBe('Ya se había eliminado como afiliado')
  })
})

describe('Validación › Afiliados eliminados', () => {
  const row = {
    cedula: '123',
    name: 'LUIS GÓMEZ',
    removedAt: '2026-11-03T15:00:00Z',
    where: 'Pedagogía de Afiliados (Ronda 1)',
    why: 'No vive aquí',
    who: 'lo marcó ANA TORRES',
    leaderName: 'JORGE PÉREZ',
    coordinatorName: 'MARIO DÍAZ',
    returnedAt: '2026-11-10T15:00:00Z',
    howText: 'Digitado directo',
    returnedByName: 'PEDRO DIGITADOR',
    pending: true,
    kept: false,
    nowLeaderName: 'ANA LÍDER',
    nowCoordinatorName: 'SOFÍA CANO',
  }

  it('lo que se pide: solo lo que tiene algo; «siguen» no filtra por cómo volvió', () => {
    expect(removedParams('volvieron', { reason: '', source: 'ficha', how: 'excel', coordinator: '', from: '', to: '' }, '  ana ')).toEqual({
      tab: 'volvieron',
      search: 'ana',
      source: 'ficha',
      how: 'excel',
    })
    expect(removedParams('siguen', { reason: 'none', source: '', how: 'excel', coordinator: '9', from: '', to: '' })).toEqual({
      tab: 'siguen',
      reason: 'none',
      coordinator: '9',
    })
    expect(activeFilters('volvieron', { reason: 'none', source: 'ficha', how: '', coordinator: '', from: '', to: '' })).toBe(2)
    expect(defaultTab(3)).toBe('revisar')
    expect(defaultTab(0)).toBe('volvieron')
  })

  it('cada fila: quién, cuándo y por qué se eliminó, y cómo volvió', () => {
    expect(personName(row)).toBe('Luis Gómez')
    expect(personName({ cedula: '9' })).toBe('CC 9')
    expect(removedWhen(row)).toBe('3 nov 2026 · Pedagogía de Afiliados (Ronda 1)')
    expect(removedWhy(row)).toBe('No vive aquí · lo marcó Ana Torres')
    expect(afterText(row, 'volvieron')).toBe('10 nov 2026 · lo metió Pedro Digitador')
    expect(afterText(row, 'siguen')).toBe('Era del líder Jorge Pérez')
    expect(nowText(row, 'volvieron')).toBe('Ahora con el líder Ana Líder · coordinador Sofía Cano')
    expect(nowText(row, 'siguen')).toBe('Su coordinador era Mario Díaz')
    expect(rowChip(row, 'revisar')).toEqual({ text: 'Digitado directo', tone: 'warn' })
    expect(rowChip({ ...row, pending: false, kept: true }, 'volvieron').text).toBe('Digitado directo · lo dejaste')
    expect(rowChip(row, 'siguen').text).toBe('Afuera')
  })

  it('el Excel y la ventana de eliminar otra vez', () => {
    expect(excelFileName('revisar', new Date('2026-11-27T03:00:00Z'))).toBe('afiliados-eliminados_por-revisar_2026-11-26.xlsx')
    const many = Array.from({ length: 8 }, (_, i) => ({ cedula: String(i), name: `PERSONA ${i}` }))
    expect(namesPreview(many)).toBe('Persona 0, Persona 1, Persona 2, Persona 3, Persona 4, Persona 5 y 2 más')
    expect(namesPreview(many.slice(0, 2))).toBe('Persona 0, Persona 1')
  })

  it('la línea de la ficha', () => {
    const text = 'Ya se eliminó como afiliado el 3 nov 2026 · Pedagogía de Afiliados (Ronda 1)'
    expect(historyLine({ text })).toBe('El 3 nov 2026 · Pedagogía de Afiliados (Ronda 1)')
    expect(historyLine({ text, returnedAt: '2026-11-10T15:00:00Z', returnedVia: 'admin', returnedByName: 'ADMIN PRUEBA' })).toBe(
      'El 3 nov 2026 · Pedagogía de Afiliados (Ronda 1) · volvió a entrar el 10 nov 2026 (la volvió a subir Admin Prueba)',
    )
  })
})
