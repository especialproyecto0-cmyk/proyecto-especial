import { describe, it, expect } from 'vitest'
import { foldText, matchesAffiliate, highlightParts, photoProgress, takenText, affiliateContact } from './affiliateSearch.js'

const maria = { personCedula: '1045685962', person: { firstName: 'MARÍA FERNANDA', lastName: 'GÓMEZ DE LA HOZ' } }
const pedro = { personCedula: '72153057', person: { firstName: 'PEDRO', lastName: 'PEÑA RÚA' } }

describe('buscador de afiliados', () => {
  it('sin tildes ni mayúsculas', () => {
    expect(foldText('GÓMEZ Peña')).toBe('gomez pena')
    expect(matchesAffiliate(maria, 'gomez')).toBe(true)
    expect(matchesAffiliate(maria, 'Maria Hoz')).toBe(true) // palabras en cualquier orden
    expect(matchesAffiliate(maria, 'hoz maria')).toBe(true)
    expect(matchesAffiliate(pedro, 'pena')).toBe(true)
    expect(matchesAffiliate(pedro, 'gomez')).toBe(false)
  })

  it('por cédula, completa o un pedazo (con puntos o espacios)', () => {
    expect(matchesAffiliate(maria, '1045685962')).toBe(true)
    expect(matchesAffiliate(maria, '6859')).toBe(true)
    expect(matchesAffiliate(maria, '1.045.685')).toBe(true)
    expect(matchesAffiliate(pedro, '1045')).toBe(false)
  })

  it('sin búsqueda salen todos', () => {
    expect(matchesAffiliate(maria, '')).toBe(true)
    expect(matchesAffiliate(maria, '   ')).toBe(true)
  })

  it('resalta lo encontrado y deja las tildes del original', () => {
    expect(highlightParts('MARÍA FERNANDA GÓMEZ DE LA HOZ', 'gomez')).toEqual([
      { text: 'MARÍA FERNANDA ', hit: false },
      { text: 'GÓMEZ', hit: true },
      { text: ' DE LA HOZ', hit: false },
    ])
    expect(highlightParts('PEDRO PEÑA', 'pena pedro')).toEqual([
      { text: 'PEDRO', hit: true },
      { text: ' ', hit: false },
      { text: 'PEÑA', hit: true },
    ])
    expect(highlightParts('1045685962', '1.045')).toEqual([
      { text: '1045', hit: true },
      { text: '685962', hit: false },
    ])
    expect(highlightParts('ANA', '')).toEqual([{ text: 'ANA', hit: false }])
  })
})

describe('progreso del líder', () => {
  it('los marcados para eliminar no cuentan', () => {
    const list = [{ hasPhoto: true }, { hasPhoto: false }, { hasPhoto: false, flagReason: 'fallecio' }, { hasPhoto: true }]
    expect(photoProgress(list)).toEqual({ done: 2, target: 3, flagged: 1, percent: 67 })
    expect(photoProgress([])).toEqual({ done: 0, target: 0, flagged: 0, percent: 0 })
  })
})

describe('cuándo se tomó la foto (hora de Colombia)', () => {
  const now = new Date('2026-10-14T20:00:00Z') // miércoles 14/10, 3:00 p. m.
  it('hoy, ayer o la fecha', () => {
    expect(takenText(new Date('2026-10-14T15:42:00Z'), now)).toBe('hoy a las 10:42 a. m.')
    expect(takenText(new Date('2026-10-14T03:00:00Z'), now)).toBe('ayer a las 10:00 p. m.') // 13/10 en Colombia
    expect(takenText(new Date('2026-10-12T14:00:00Z'), now)).toBe('el 12/10 a las 9:00 a. m.')
  })
})

describe('dónde encontrarlo', () => {
  it('la dirección con el barrio y el celular en grupos, listo para llamar', () => {
    expect(affiliateContact({ address: 'CALLE 15 #5-5', neighborhood: 'EL PRADO', phone: '3001112233' })).toEqual({
      place: 'CALLE 15 #5-5 · EL PRADO',
      phone: '300 111 2233',
      tel: 'tel:3001112233',
    })
    expect(affiliateContact({ address: ' CRA 8 ', phone: '+57 300 111 2233' })).toMatchObject({ place: 'CRA 8', phone: '300 111 2233', tel: 'tel:3001112233' })
  })

  it('dos números: se ven como vienen y se llama al primero; un fijo también se llama', () => {
    expect(affiliateContact({ phone: '3001112233 / 3014445566' })).toEqual({ place: '', phone: '3001112233 / 3014445566', tel: 'tel:3001112233' })
    expect(affiliateContact({ phone: '605 3456789' })).toMatchObject({ phone: '605 3456789', tel: 'tel:6053456789' })
  })

  it('sin datos no sale nada', () => {
    expect(affiliateContact({ address: null, neighborhood: '', phone: '' })).toEqual({ place: '', phone: '', tel: null })
    expect(affiliateContact(undefined)).toEqual({ place: '', phone: '', tel: null })
  })
})
