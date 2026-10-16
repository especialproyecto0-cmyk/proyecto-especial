import { describe, it, expect } from 'vitest'
import { ageFrom, formatBirthDate, rolesOf, percent, matchesSearch, personName, enteredByText } from './personDetail.js'

describe('ageFrom', () => {
  const today = new Date(2026, 9, 3) // 3 de octubre de 2026

  it('cuenta los años cumplidos', () => {
    expect(ageFrom('1990-10-03', today)).toBe(36) // cumple hoy
    expect(ageFrom('1990-10-04', today)).toBe(35) // cumple mañana
    expect(ageFrom('1990-01-15', today)).toBe(36)
  })

  it('sin fecha, o con una fecha rara, no inventa una edad', () => {
    expect(ageFrom(null, today)).toBeNull()
    expect(ageFrom('', today)).toBeNull()
    expect(ageFrom('no-es-fecha', today)).toBeNull()
    expect(ageFrom('2030-01-01', today)).toBeNull()
  })
})

describe('formatBirthDate', () => {
  it('muestra la fecha en formato colombiano sin correrla por huso horario', () => {
    expect(formatBirthDate('1985-03-01')).toBe('01/03/1985')
    expect(formatBirthDate(null)).toBeNull()
  })
})

describe('rolesOf', () => {
  it('lista los roles en orden de jerarquía', () => {
    expect(rolesOf({ coordinator: {}, leader: {}, affiliate: { isSelf: false } })).toEqual(['Coordinador', 'Líder', 'Afiliado'])
  })

  it('un Líder que es afiliado de sí mismo no sale además como "Afiliado"', () => {
    expect(rolesOf({ coordinator: null, leader: {}, affiliate: { isSelf: true } })).toEqual(['Líder'])
  })

  it('sin ningún rol, lista vacía', () => {
    expect(rolesOf({ coordinator: null, leader: null, affiliate: null })).toEqual([])
  })
})

describe('percent', () => {
  it('redondea y no divide por cero', () => {
    expect(percent(1, 3)).toBe(33)
    expect(percent(0, 0)).toBe(0)
  })
})

describe('matchesSearch', () => {
  const item = { name: 'JOSÉ PÉREZ', cedula: '1045678' }
  it('busca por nombre sin importar tildes ni mayúsculas, o por cédula', () => {
    expect(matchesSearch(item, 'jose perez')).toBe(true)
    expect(matchesSearch(item, '4567')).toBe(true)
    expect(matchesSearch(item, 'maria')).toBe(false)
    expect(matchesSearch(item, '  ')).toBe(true)
  })
})

describe('personName', () => {
  it('junta nombre y apellido', () => {
    expect(personName({ firstName: 'ANA', lastName: 'RUIZ' })).toBe('ANA RUIZ')
    expect(personName(null)).toBe('')
  })
})

describe('enteredByText', () => {
  it('dice quién lo digitó y, si no es afiliado, como qué', () => {
    expect(enteredByText({ name: 'ANA MARÍA PÉREZ DE LA HOZ', as: 'Afiliado' })).toBe('Digitado por Ana María Pérez de la Hoz')
    expect(enteredByText({ name: 'LUIS GÓMEZ', as: 'Líder' })).toBe('Digitado por Luis Gómez · como líder')
  })
  it('nada si lo subió el Admin', () => {
    expect(enteredByText(null)).toBeNull()
    expect(enteredByText({ name: '' })).toBeNull()
  })
})
