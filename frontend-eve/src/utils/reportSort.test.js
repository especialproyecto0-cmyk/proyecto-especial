import { describe, it, expect } from 'vitest'
import { describeSort, lastNameFirst, parseSpec, personFields, personName, sortRows, NONE } from './reportSort.js'

const people = [
  { cedula: '1098765432', person: { firstName: 'ÁLVARO', lastName: 'ÑÚÑEZ' }, total: 5 },
  { cedula: '9876543', person: { firstName: 'ana', lastName: 'Nieto' }, total: 12 },
  { cedula: '72000111', person: { firstName: 'Beto', lastName: 'Ortiz' }, total: 5 },
  { cedula: '30111222', person: { firstName: 'Carla', lastName: '' }, total: 0 },
]
const FIELDS = [
  ...personFields(
    (r) => r.person,
    (r) => r.cedula,
  ),
  { id: 'total', label: 'Total', type: 'number', get: (r) => r.total, dir: 'desc' },
  { id: 'mesa', label: 'Mesa', type: 'text', get: (r) => r.mesa },
]
const cedulas = (rows) => rows.map((r) => r.cedula)

describe('orden de los informes', () => {
  it('alfabético en español: Ñ después de N, sin importar tildes ni mayúsculas; lo vacío al final', () => {
    expect(cedulas(sortRows(people, ['apellido'], FIELDS))).toEqual(['9876543', '1098765432', '72000111', '30111222'])
    expect(cedulas(sortRows(people, ['apellido-desc'], FIELDS))).toEqual(['72000111', '1098765432', '9876543', '30111222'])
    expect(cedulas(sortRows(people, ['nombre'], FIELDS))).toEqual(['1098765432', '9876543', '72000111', '30111222'])
  })

  it('la cédula se ordena como número, no como texto', () => {
    expect(cedulas(sortRows(people, ['cedula'], FIELDS))).toEqual(['9876543', '30111222', '72000111', '1098765432'])
  })

  it('cantidades de mayor a menor, con desempate fijo por cédula', () => {
    const tie = (r) => r.cedula
    expect(cedulas(sortRows(people, ['total-desc'], FIELDS, tie))).toEqual(['9876543', '72000111', '1098765432', '30111222'])
    // segundo criterio: entre los que tienen 5, por nombre
    expect(cedulas(sortRows(people, ['total-desc', 'nombre'], FIELDS, tie))).toEqual(['9876543', '1098765432', '72000111', '30111222'])
  })

  it('"MESA 2" antes de "MESA 10"', () => {
    const rows = [
      { cedula: '1', mesa: 'MESA 10' },
      { cedula: '2', mesa: 'MESA 2' },
      { cedula: '3', mesa: '' },
    ]
    expect(cedulas(sortRows(rows, ['mesa'], FIELDS))).toEqual(['2', '1', '3'])
    expect(cedulas(sortRows(rows, ['mesa-desc'], FIELDS))).toEqual(['1', '2', '3'])
  })

  it('ignora órdenes vacíos o desconocidos y no cambia el arreglo original', () => {
    const copy = [...people]
    expect(cedulas(sortRows(people, [NONE, 'inventado', ''], FIELDS))).toEqual(cedulas(copy))
    expect(people).toEqual(copy)
  })

  it('describe el orden en palabras para el encabezado', () => {
    expect(describeSort(['total-desc', 'apellido'], FIELDS)).toBe('Total (mayor a menor), luego Apellido (de la A a la Z)')
    expect(describeSort(['cedula', NONE], FIELDS)).toBe('Cédula (menor a mayor)')
    expect(parseSpec('total-desc')).toEqual({ id: 'total', dir: 'desc' })
  })

  it('por apellido el nombre sale "APELLIDOS, NOMBRES"', () => {
    expect(lastNameFirst(['censo', 'apellido'])).toBe(true)
    expect(lastNameFirst(['nombre', 'apellido'])).toBe(false)
    expect(personName({ firstName: 'Ana María', lastName: 'Pérez Gómez' }, true)).toBe('Pérez Gómez, Ana María')
    expect(personName({ firstName: 'Ana María', lastName: 'Pérez Gómez' })).toBe('Ana María Pérez Gómez')
    expect(personName({ firstName: 'Carla', lastName: '' }, true)).toBe('Carla')
  })
})
