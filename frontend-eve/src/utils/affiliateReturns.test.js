import { describe, it, expect } from 'vitest'
import { historyLine, nowText, pendingText, returnName, returnedText } from './affiliateReturns.js'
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

describe('«Volvieron a entrar»', () => {
  const row = {
    personCedula: '123',
    name: 'LUIS GÓMEZ',
    returnedAt: '2026-11-10T15:00:00Z',
    returnedByName: 'PEDRO DIGITADOR',
    nowLeaderCedula: 'L1',
    nowLeaderName: 'ANA LÍDER',
  }
  it('quién es, cuándo volvió, quién lo digitó y con qué líder está', () => {
    expect(returnName(row)).toBe('Luis Gómez')
    expect(returnName({ personCedula: '9' })).toBe('CC 9')
    expect(returnedText(row)).toBe('Volvió a entrar el 10 nov 2026 · lo digitó Pedro Digitador')
    expect(nowText(row)).toBe('Ahora es afiliado de Ana Líder')
    expect(nowText({ ...row, nowLeaderCedula: null })).toBe('Ya no está como afiliado')
    expect(pendingText(1234)).toBe('1.234 por revisar')
  })
  it('la línea de la ficha', () => {
    const text = 'Ya se eliminó como afiliado el 3 nov 2026 · Pedagogía de Afiliados (Ronda 1)'
    expect(historyLine({ text })).toBe('El 3 nov 2026 · Pedagogía de Afiliados (Ronda 1)')
    expect(historyLine({ text, returnedAt: '2026-11-10T15:00:00Z', returnedVia: 'admin', returnedByName: 'ADMIN PRUEBA' })).toBe(
      'El 3 nov 2026 · Pedagogía de Afiliados (Ronda 1) · volvió a entrar el 10 nov 2026 (la volvió a subir Admin Prueba)',
    )
  })
})
