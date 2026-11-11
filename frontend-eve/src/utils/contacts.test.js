import { describe, it, expect } from 'vitest'
import {
  addResultText,
  canSend,
  contactBadge,
  contactLine,
  dropContact,
  initials,
  queueContact,
  readPendingContacts,
  reviewChips,
  sendResultText,
  writePendingContacts,
} from './contacts.js'

const base = {
  name: 'RAFAEL MENDOZA',
  cedula: '123',
  phone: '300 987 6543',
  place: 'Mercado',
  status: null,
  inEve: null,
  sendProblem: null,
}

describe('Contactos: cómo va cada uno', () => {
  it('la etiqueta y la línea de abajo', () => {
    expect(contactBadge(base)).toEqual({ text: 'No está en la campaña', tone: 'accent' })
    expect(contactLine(base)).toBe('300 987 6543 · Mercado')
    expect(contactBadge({ ...base, cedula: null, sendProblem: 'falta la cédula' }).text).toBe('Sin cédula')
    expect(contactLine({ ...base, cedula: null, sendProblem: 'falta la cédula' })).toBe('Para pasarlo a afiliado falta su cédula')
    expect(contactLine({ ...base, status: 'added', addedLeaderName: 'CARLOS RUIZ' })).toBe('Afiliado de Carlos Ruiz')
    expect(contactLine({ ...base, status: 'rejected', rejectText: 'No vota aquí', rejectNote: 'vota en Soledad' })).toBe(
      'No se agregó: No vota aquí (vota en Soledad)',
    )
    expect(contactLine({ ...base, inEve: 'afiliado de MARTA DÍAZ', sendProblem: 'ya está en EVE' })).toBe(
      'Ya está en la campaña: afiliado de Marta Díaz',
    )
    expect(contactBadge({ ...base, pending: true }).text).toBe('Guardado en este equipo')
    expect(initials(base)).toBe('RM')
  })

  it('se marca para mandar solo lo que se puede', () => {
    expect(canSend(base)).toBe(true)
    expect(canSend({ ...base, sendProblem: 'falta la cédula' })).toBe(false)
    expect(canSend({ ...base, pending: true })).toBe(false)
  })

  it('el resultado de mandar varios dice cuáles no y por qué', () => {
    expect(sendResultText({ sent: 8, skipped: [] })).toBe('Se mandaron 8 al admin.')
    expect(sendResultText({ sent: 1, skipped: [{ name: 'ÓSCAR PÁJARO', reason: 'falta la cédula' }] })).toBe(
      'Se mandó 1 al admin. 1 no: Óscar Pájaro (falta la cédula).',
    )
    const many = Array.from({ length: 5 }, (_, i) => ({ name: `PERSONA ${i}`, reason: 'faltan los apellidos' }))
    expect(sendResultText({ sent: 0, skipped: many })).toMatch(/^No se mandó ninguno\. 5 no: .* y 2 más\.$/)
  })
})

describe('«Del Visor»: la revisión y el resultado', () => {
  it('lo que mira el Admin antes de agregar', () => {
    expect(reviewChips({ census: null })).toEqual([{ text: 'Nuevo: no está en la campaña', tone: 'ok' }])
    expect(reviewChips({ census: { found: true, mesa: '8' } })).toEqual([{ text: 'Sale en el censo · mesa 8', tone: 'ok' }])
    expect(reviewChips({ inEve: 'afiliado de PEDRO', census: { found: false } }).map((c) => c.text)).toEqual([
      'Ya está en la campaña: afiliado de Pedro',
      'No sale en el censo',
    ])
  })
  it('cuántos entraron y cuáles no', () => {
    expect(addResultText({ added: 3, results: [] })).toBe('Entraron 3 como afiliados.')
    expect(addResultText({ added: 1, results: [{ ok: true }, { ok: false, name: 'JAIRO PEÑA', message: 'Cruzado no ingresado' }] })).toBe(
      'Entró 1 como afiliado. 1 no: Jairo Peña (Cruzado no ingresado).',
    )
  })
})

describe('Sin señal: los contactos quedan en el equipo', () => {
  it('guardar, leer y quitar', () => {
    const mem = new Map()
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) }
    const list = queueContact([], { clientId: 'a1', firstName: 'ANA' })
    expect(writePendingContacts('u1', list, storage)).toBe(true)
    expect(readPendingContacts('u1', storage)).toEqual([{ clientId: 'a1', firstName: 'ANA' }])
    writePendingContacts('u1', dropContact(list, 'a1'), storage)
    expect(readPendingContacts('u1', storage)).toEqual([])
  })
})
