import { describe, it, expect } from 'vitest'
import {
  staffBirthdays,
  nextBirthday,
  upcomingBirthdays,
  nextAfterToday,
  groupByDays,
  dayLabel,
  fullDayLabel,
  monthBirthdays,
  countsByDay,
  splitCurrentMonth,
  roleShort,
  greetingName,
  whatsappUrl,
  telUrl,
} from './birthdayCalendar.js'

const person = (firstName, lastName, birthDate, phone = '3001234567') => ({ firstName, lastName, birthDate, phone })
const coordinators = [
  { personCedula: '1', person: person('ANA', 'RUIZ', '1981-10-16'), group: { name: 'Norte' } },
  { personCedula: '2', person: person('SIN', 'FECHA', null), group: null },
]
const leaders = [
  { personCedula: '1', coordinatorCedula: '1', person: person('ANA', 'RUIZ', '1981-10-16'), coordinator: coordinators[0] }, // también Líder
  { personCedula: '3', coordinatorCedula: '1', person: person('MARÍA FERNANDA', 'GÓMEZ', '1990-10-17'), coordinator: coordinators[0] },
  { personCedula: '4', coordinatorCedula: '1', person: person('LUIS', 'PÉREZ', '1975-10-23'), coordinator: coordinators[0] },
  { personCedula: '5', coordinatorCedula: '1', person: person('JOSÉ', 'DÍAZ', '1988-10-02'), coordinator: coordinators[0] },
  { personCedula: '6', coordinatorCedula: '1', person: person('KAREN', 'SOTO', '2000-11-01'), coordinator: coordinators[0] },
  { personCedula: '7', coordinatorCedula: '1', person: person('PEDRO', 'RÚA', '1996-02-29'), coordinator: coordinators[0] },
]
const today = new Date(2026, 9, 16) // viernes 16 de octubre de 2026
const people = staffBirthdays(leaders, coordinators)

describe('cumpleaños — quiénes', () => {
  it('una vez cada cédula, con sus roles; sin fecha no sale', () => {
    expect(people.map((p) => p.cedula).sort()).toEqual(['1', '3', '4', '5', '6', '7'])
    const ana = people.find((p) => p.cedula === '1')
    expect(ana.roles).toEqual(['Coordinador', 'Líder'])
    expect(ana.groupName).toBe('Norte')
    const maria = people.find((p) => p.cedula === '3')
    expect(maria).toMatchObject({ roles: ['Líder'], coordinatorName: 'ANA RUIZ', groupName: 'Norte' })
  })
})

describe('cumpleaños — hoy y los próximos días', () => {
  it('cuántos años cumple y en cuántos días', () => {
    expect(nextBirthday({ year: 1981, month: 10, day: 16 }, today)).toMatchObject({ days: 0, turns: 45 })
    const next = nextBirthday({ year: 1988, month: 10, day: 2 }, today) // ya pasó: el del otro año
    expect(next.days).toBe(351)
    expect(next.turns).toBe(39)
  })

  it('hoy primero, luego en orden de fecha; el horizonte es de 7 días', () => {
    const upcoming = upcomingBirthdays(people, today, 7)
    expect(upcoming.map((p) => [p.cedula, p.next.days])).toEqual([
      ['1', 0],
      ['3', 1],
      ['4', 7],
    ])
    expect(groupByDays(upcoming).map((g) => [g.days, g.people.length])).toEqual([
      [0, 1],
      [1, 1],
      [7, 1],
    ])
  })

  it('si hoy nadie cumple, quién es el próximo', () => {
    const sinAna = people.filter((p) => p.cedula !== '1')
    expect(nextAfterToday(sinAna, today).cedula).toBe('3')
  })

  it('cómo se lee el día', () => {
    expect(dayLabel(new Date(2026, 9, 16), 0, today)).toBe('Hoy · viernes 16')
    expect(dayLabel(new Date(2026, 9, 17), 1, today)).toBe('Mañana · sábado 17')
    expect(dayLabel(new Date(2026, 9, 18), 2, today)).toBe('Domingo 18')
    expect(dayLabel(new Date(2026, 10, 1), 16, today)).toBe('Domingo 1 de noviembre')
    expect(fullDayLabel(2026, 10, 22)).toBe('Jueves 22 de octubre')
  })
})

describe('cumpleaños — el calendario del mes', () => {
  it('los del mes, en orden de día, y cuántos cada día', () => {
    const october = monthBirthdays(people, 2026, 10)
    expect(october.map((p) => [p.day, p.cedula])).toEqual([
      [2, '5'],
      [16, '1'],
      [17, '3'],
      [23, '4'],
    ])
    expect([...countsByDay(october)]).toEqual([
      [2, 1],
      [16, 1],
      [17, 1],
      [23, 1],
    ])
    // El 23 cae en los próximos 7 días (17 al 23): sale arriba, no en "Más adelante"
    const { passed, later } = splitCurrentMonth(october, today)
    expect(passed.map((p) => p.cedula)).toEqual(['5'])
    expect(later).toEqual([])
    const more = splitCurrentMonth([...october, { cedula: '9', day: 24 }, { cedula: '10', day: 31 }], today)
    expect(more.later.map((p) => p.cedula)).toEqual(['9', '10'])
  })

  it('el 29 de febrero se celebra el 28 si el año no es bisiesto', () => {
    expect(monthBirthdays(people, 2027, 2)[0]).toMatchObject({ cedula: '7', day: 28, turns: 31 })
    expect(monthBirthdays(people, 2028, 2)[0]).toMatchObject({ cedula: '7', day: 29, turns: 32 })
  })
})

describe('cumpleaños — llamar y WhatsApp', () => {
  it('rol corto y nombre del saludo', () => {
    expect(roleShort(['Coordinador', 'Líder'])).toBe('Coord. y Líder')
    expect(roleShort(['Líder'])).toBe('Líder')
    expect(greetingName('MARÍA FERNANDA')).toBe('María')
    expect(greetingName('')).toBe('')
  })

  it('WhatsApp solo con celular, y con el saludo escrito', () => {
    const url = whatsappUrl('300 123 4567', 'MARÍA FERNANDA')
    expect(url.startsWith('https://wa.me/573001234567?text=')).toBe(true)
    expect(decodeURIComponent(url.split('text=')[1])).toBe('¡Hola María! 🎂 Te deseamos un muy feliz cumpleaños. ¡Un abrazo!')
    expect(whatsappUrl('573001234567', 'ANA')).toContain('wa.me/573001234567')
    expect(whatsappUrl('6053334455', 'ANA')).toBeNull() // fijo
    expect(whatsappUrl(null, 'ANA')).toBeNull()
    expect(telUrl('300 123 4567')).toBe('tel:3001234567')
    expect(telUrl('')).toBeNull()
  })
})
