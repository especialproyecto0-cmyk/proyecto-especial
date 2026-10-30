import { describe, expect, it } from 'vitest'
import { defaultFields, foundText, notRestoredRows, parseCedulas, roleText, showValue, totalsText, usefulFind } from './personRestore.js'

describe('Restaurar personas', () => {
  it('saca las cédulas de lo que se pega (con puntos, comas o en columnas)', () => {
    expect(parseCedulas('1.045.000.000, 1045000000\n22334455\tLUZ\n12')).toEqual(['1045000000', '22334455'])
    expect(parseCedulas('')).toEqual([])
  })
  it('cómo era y cómo está hoy cada rol', () => {
    expect(roleText({ role: 'affiliate', backupParent: { name: 'JUAN RUIZ' }, state: 'missing' })).toEqual({
      was: 'Afiliado de JUAN RUIZ',
      now: 'Hoy no lo es: vuelve',
      tone: 'gain',
    })
    expect(roleText({ role: 'leader', backupParent: { name: 'ANA' }, nowParent: { name: 'LUIS' }, state: 'moved' }).now).toBe(
      'Hoy: de LUIS',
    )
    expect(roleText({ role: 'coordinator', backupParent: { name: 'Grupo Norte' }, state: 'same' }).was).toBe(
      'Coordinador del grupo Grupo Norte',
    )
  })
  it('vienen marcados los datos que cambiaron y que en el respaldo sí tenían algo', () => {
    const person = {
      fields: [
        { key: 'phone', backup: '300', now: '301', differs: true },
        { key: 'address', backup: null, now: 'CALLE 1', differs: true },
        { key: 'email', backup: 'a@b.co', now: 'a@b.co', differs: false },
        { key: 'photo', backup: true, now: false, differs: true },
      ],
    }
    expect(defaultFields(person)).toEqual(['phone', 'photo'])
    expect(showValue(null)).toBe('—')
    expect(showValue(true)).toBe('Sí')
  })
  it('lo que volvería, en palabras', () => {
    expect(totalsText({ leadersAdded: 1, affiliatesAdded: 298, personsAdded: 299 })).toEqual(['Volverían 1 líder y 298 afiliados'])
    expect(totalsText({ personsUpdated: 1, affiliatesMoved: 2, accountsAdded: 1 }, true)).toEqual([
      '2 quedaron otra vez donde estaban',
      '1 persona con sus datos de antes',
      '1 cuenta de vuelta',
    ])
    expect(notRestoredRows([{ cedula: '1', name: 'A', reason: 'X' }], [{ cedula: '2', name: 'B', reason: 'Y' }])).toEqual([
      { CEDULA: '1', NOMBRE: 'A', MOTIVO: 'X' },
      { CEDULA: '2', NOMBRE: 'B', MOTIVO: 'Y' },
    ])
  })
})

describe('buscar en cuál respaldo está', () => {
  it('sirve el respaldo donde tenía un lugar, no donde ya quedó sin ninguno', () => {
    expect(usefulFind({ found: true, name: 'ANA', roles: ['affiliates'] })).toBe(true)
    expect(usefulFind({ found: true, name: 'ANA', roles: [] })).toBe(false)
    expect(foundText({ found: true, name: 'ANA', roles: ['leaders', 'users'] })).toBe('✓ Está: ANA · Líder, con cuenta')
    expect(foundText({ found: true, name: 'ANA', roles: [] })).toBe('Está ANA, pero ya sin ningún lugar')
    expect(foundText({ found: false })).toBe('No está')
  })
})
