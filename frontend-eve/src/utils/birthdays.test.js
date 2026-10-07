import { describe, expect, it } from 'vitest'
import {
  ageOn,
  ageSummary,
  birthdaySortFields,
  buildPeople,
  daysUntil,
  inWindow,
  matchesWho,
  parseBirth,
  personRows,
  sectionsOf,
  summaryTable,
  turning,
} from './birthdays.js'
import { sortRows } from './reportSort.js'

const day = (y, m, d) => new Date(y, m - 1, d)
const TODAY = day(2026, 10, 7)

const coordinators = [{ personCedula: '1', groupCode: 'G1', person: { firstName: 'ANA', lastName: 'ROJAS', birthDate: '1980-10-07' } }]
const leaders = [
  {
    personCedula: '2',
    coordinatorCedula: '1',
    person: { firstName: 'BETO', lastName: 'DIAZ', birthDate: '1990-10-12', sex: 'M' },
    coordinator: coordinators[0],
  },
]
const affiliates = [
  {
    personCedula: '3',
    leaderCedula: '2',
    leader: leaders[0],
    person: { firstName: 'CARLA', lastName: 'MEJIA', birthDate: '2000-01-02', sex: 'F' },
  },
  { personCedula: '4', leaderCedula: '2', leader: leaders[0], person: { firstName: 'DORA', lastName: 'PAZ', birthDate: null, sex: 'F' } },
  // El líder también es afiliado de sí mismo: sale una sola vez, como Líder
  { personCedula: '2', leaderCedula: '2', leader: leaders[0], person: leaders[0].person },
]

describe('fechas', () => {
  it('lee YYYY-MM-DD sin correrla por el huso horario', () => {
    expect(parseBirth('1990-05-01')).toEqual({ year: 1990, month: 5, day: 1 })
    expect(parseBirth('1990-05-01T00:00:00.000Z')).toEqual({ year: 1990, month: 5, day: 1 })
    expect(parseBirth('')).toBeNull()
    expect(parseBirth('1990-13-01')).toBeNull()
  })

  it('edad cumplida: cambia el mismo día del cumpleaños', () => {
    const birth = parseBirth('1980-10-07')
    expect(ageOn(birth, day(2026, 10, 6))).toBe(45)
    expect(ageOn(birth, TODAY)).toBe(46)
  })

  it('el 29 de febrero cumple el 28 en años no bisiestos', () => {
    const birth = parseBirth('2000-02-29')
    expect(daysUntil(birth, day(2027, 2, 28))).toBe(0)
    expect(ageOn(birth, day(2027, 2, 28))).toBe(27)
    expect(daysUntil(birth, day(2028, 2, 28))).toBe(1)
  })

  it('próximos 7 días cruza el fin de año', () => {
    const dec31 = day(2026, 12, 31)
    expect(inWindow(parseBirth('1990-01-02'), 'semana', dec31)).toBe(true)
    expect(inWindow(parseBirth('1990-12-30'), 'semana', dec31)).toBe(false)
    expect(inWindow(parseBirth('1990-01-07'), 'semana', dec31)).toBe(false)
  })

  it('ventanas por mes', () => {
    expect(inWindow(parseBirth('1990-10-30'), 'este-mes', TODAY)).toBe(true)
    expect(inWindow(parseBirth('1990-11-01'), 'proximo-mes', TODAY)).toBe(true)
    expect(inWindow(parseBirth('1990-01-01'), 'proximo-mes', day(2026, 12, 5))).toBe(true)
    expect(inWindow(parseBirth('1990-03-01'), 'marzo', TODAY)).toBe(true)
    expect(inWindow(parseBirth('1990-03-01'), 'hoy', TODAY)).toBe(false)
    expect(inWindow(null, 'todo', TODAY)).toBe(false)
  })

  it('los años que cumple: los de este ciclo, desde el mes en curso', () => {
    expect(turning(parseBirth('1990-10-01'), TODAY)).toBe(36) // ya cumplió este mes
    expect(turning(parseBirth('1990-01-02'), TODAY)).toBe(37) // el enero que viene
  })
})

describe('buildPeople', () => {
  const people = buildPeople({ coordinators, leaders, affiliates }, TODAY)
  const byCedula = Object.fromEntries(people.map((p) => [p.cedula, p]))

  it('cada cédula una vez, con su papel más alto y de quién depende', () => {
    expect(people).toHaveLength(4)
    expect(byCedula['2'].role).toBe('Líder')
    expect([...byCedula['2'].roles].sort()).toEqual(['Afiliado', 'Líder'])
    expect(byCedula['3']).toMatchObject({ role: 'Afiliado', coordName: 'ANA ROJAS', leaderName: 'BETO DIAZ', groupCode: 'G1', age: 26 })
    expect(byCedula['1']).toMatchObject({ role: 'Coordinador', groupCode: 'G1', age: 46 })
    expect(byCedula['4']).toMatchObject({ birth: null, age: null, range: null })
  })

  it('filtra por quiénes', () => {
    expect(people.filter((p) => matchesWho(p, 'equipo')).map((p) => p.cedula)).toEqual(['1', '2'])
    expect(people.filter((p) => matchesWho(p, 'afiliados')).map((p) => p.cedula)).toEqual(['2', '3', '4'])
    expect(people.filter((p) => matchesWho(p, 'todos'))).toHaveLength(4)
  })

  it('resumen por edades con mujeres, hombres y sin fecha', () => {
    const summary = ageSummary(people)
    expect(summary).toMatchObject({ total: 4, dated: 3, youngest: 26, oldest: 46, average: 35.7, hasSex: true })
    const table = summaryTable(summary)
    expect(table.map((r) => r['Rango de edad'])).toEqual([
      '18 a 24 años',
      '25 a 34 años',
      '35 a 44 años',
      '45 a 54 años',
      '55 a 64 años',
      '65 años o más',
      'Sin fecha de nacimiento',
      'TOTAL',
    ])
    expect(table.find((r) => r['Rango de edad'] === '25 a 34 años')).toMatchObject({ Mujeres: 1, Hombres: 0, Total: 1 })
    expect(table.at(-1)).toMatchObject({ Mujeres: 2, Hombres: 1, 'Sin dato de sexo': 1, Total: 4, '%': '100,0%' })
  })

  it('cumpleaños del año en orden de fecha, con subtotal por mes y TOTAL', () => {
    const fields = birthdaySortFields('todo', TODAY)
    const dated = people.filter((p) => inWindow(p.birth, 'todo', TODAY))
    const sorted = sortRows(dated, ['cumple', 'nombre'], fields, (p) => p.cedula)
    expect(sorted.map((p) => p.cedula)).toEqual(['3', '1', '2'])
    const sections = sectionsOf(sorted, 'cumpleanos', 'cumple')
    expect(sections.map((s) => s.title)).toEqual(['Enero', 'Octubre'])
    const rows = personRows(sections, { view: 'cumpleanos', today: TODAY })
    expect(rows.map((r) => r['Cumpleaños'])).toEqual([
      '2 de enero',
      'Subtotal Enero: 1 persona',
      '7 de octubre',
      '12 de octubre',
      'Subtotal Octubre: 2 personas',
      'TOTAL: 3 personas',
    ])
    expect(rows[2]).toMatchObject({ '#': 2, Nombre: 'ANA ROJAS', Edad: 46, Cumple: 46, Rol: 'Coordinador', Coordinador: '' })
  })

  it('próximos 7 días a fin de año: diciembre antes que enero', () => {
    const dec29 = day(2026, 12, 29)
    const rows = [
      { cedula: 'a', birth: parseBirth('1990-01-02') },
      { cedula: 'b', birth: parseBirth('1990-12-30') },
    ]
    const sorted = sortRows(rows, ['cumple'], birthdaySortFields('semana', dec29))
    expect(sorted.map((r) => r.cedula)).toEqual(['b', 'a'])
  })

  it('edades por rango: subtotal en la columna del nombre', () => {
    const sorted = sortRows(people, ['edad'], birthdaySortFields('todo', TODAY), (p) => p.cedula)
    const sections = sectionsOf(sorted, 'edades', 'edad')
    expect(sections.map((s) => s.title)).toEqual(['25 a 34 años', '35 a 44 años', '45 a 54 años', 'Sin fecha de nacimiento'])
    const rows = personRows(sections, { view: 'edades', byLastName: true, today: TODAY })
    expect(rows[0]).toMatchObject({ 'Apellidos y nombres': 'MEJIA, CARLA', 'Fecha de nacimiento': '02/01/2000', Sexo: 'Mujer' })
    expect(rows.at(-1)['Apellidos y nombres']).toBe('TOTAL: 4 personas')
    // Sin ordenar por edad no hay secciones ni subtotales
    expect(sectionsOf(sorted, 'edades', 'apellido')).toHaveLength(1)
    expect(personRows(sectionsOf(sorted, 'edades', 'apellido'), { view: 'edades', today: TODAY })).toHaveLength(5)
  })
})
