import { describe, expect, it } from 'vitest'
import { failedSummary } from './geocodeRetry.js'

describe('failedSummary (hallazgo n.º 23)', () => {
  it('todas se pueden reintentar', () => {
    expect(failedSummary({ failed: 4, needFix: 0, retryLater: 0 })).toEqual({
      failed: 4,
      retryable: 4,
      notes: [],
      retryLabel: 'Reintentar',
    })
  })

  it('unas hay que corregirlas, otras mañana y el resto ya', () => {
    expect(failedSummary({ failed: 6, needFix: 2, retryLater: 1 })).toEqual({
      failed: 6,
      retryable: 3,
      notes: ['2 ya se intentaron 3 veces: hay que corregirlas.', '1 se intentó hace menos de un día: se puede reintentar mañana.'],
      retryLabel: 'Reintentar las otras 3',
    })
    expect(failedSummary({ failed: 2, needFix: 1, retryLater: 0 }).retryLabel).toBe('Reintentar la otra')
  })

  it('ninguna se puede reintentar ya', () => {
    const s = failedSummary({ failed: 3, needFix: 1, retryLater: 2 })
    expect(s.retryable).toBe(0)
    expect(s.notes).toEqual([
      '1 ya se intentó 3 veces: hay que corregirla.',
      '2 se intentaron hace menos de un día: se pueden reintentar mañana.',
    ])
  })

  it('un servidor de antes (sin los conteos nuevos): todas, como antes', () => {
    expect(failedSummary({ failed: 2 })).toMatchObject({ retryable: 2, notes: [], retryLabel: 'Reintentar' })
    expect(failedSummary(null)).toMatchObject({ failed: 0, retryable: 0 })
  })
})
