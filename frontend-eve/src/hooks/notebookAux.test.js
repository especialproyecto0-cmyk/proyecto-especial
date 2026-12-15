import { describe, expect, it } from 'vitest'
import { auxBlockedReason } from './notebookAux.js'

// Hallazgo n.º 105: el auxiliar sin su Visor ve por qué, no «Intenta de nuevo»
describe('auxBlockedReason', () => {
  const forbidden = (message) => ({ response: { status: 403, data: { message } } })
  const why = 'Al Visor al que ayudas se le venció el plazo de acceso, y con él el tuyo. Habla con el admin.'

  it('el auxiliar con 403: el motivo del servidor', () => {
    expect(auxBlockedReason(true, forbidden(why))).toBe(why)
  })

  it('el Visor, otro error o sin respuesta: nada (sale el aviso de siempre)', () => {
    expect(auxBlockedReason(false, forbidden(why))).toBe('')
    expect(auxBlockedReason(true, { response: { status: 500, data: { message: 'x' } } })).toBe('')
    expect(auxBlockedReason(true, { response: { status: 403, data: {} } })).toBe('')
    expect(auxBlockedReason(true, new Error('sin señal'))).toBe('')
  })
})
