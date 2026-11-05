import { describe, it, expect } from 'vitest'
import { cedulaSortKey } from './cedulaOrder.js'

const sorted = (list) => [...list].sort((a, b) => (cedulaSortKey(a) < cedulaSortKey(b) ? -1 : cedulaSortKey(a) > cedulaSortKey(b) ? 1 : 0))

describe('cedulaSortKey', () => {
  it('ordena como número: la más corta primero', () => {
    expect(sorted(['10', '2', '1', '9'])).toEqual(['1', '2', '9', '10'])
    expect(sorted(['1012345678', '98765432', '1234567'])).toEqual(['1234567', '98765432', '1012345678'])
  })
  it('las del mismo largo quedan en su orden, y sin cédula va primero', () => {
    expect(sorted(['52000002', '52000001', null])).toEqual([null, '52000001', '52000002'])
  })
})
