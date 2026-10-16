import { fullName } from './pedagogyUtils.js'
import { MONTHS, parseBirth, daysUntil, dayIn } from './birthdays.js'

// Cumpleaños de coordinadores y líderes (Buscar y cumpleaños, ver
// BirthdayCalendar.jsx): primero quién cumple hoy, luego los próximos 7 días,
// y el calendario del mes con cuántos cumplen cada día.

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const capitalize = (text) => (text ? text[0].toLocaleUpperCase('es') + text.slice(1) : '')

// Coordinadores y líderes con fecha de nacimiento, una sola vez cada cédula
// (la misma persona puede ser Coordinador y Líder: roles trae los dos).
export function staffBirthdays(leaders, coordinators) {
  const byCedula = new Map()
  const groupOfCoordinator = new Map(coordinators.map((c) => [c.personCedula, c.group?.name ?? null]))
  const base = (cedula, person) => ({
    cedula,
    name: fullName(person),
    firstName: person?.firstName ?? '',
    lastName: person?.lastName ?? '',
    phone: person?.phone ?? null,
    address: person?.address ?? null,
    neighborhood: person?.neighborhood ?? null,
    birth: parseBirth(person?.birthDate),
  })
  for (const c of coordinators) {
    const p = base(c.personCedula, c.person)
    if (!p.birth) continue
    byCedula.set(p.cedula, { ...p, roles: ['Coordinador'], coordinatorName: null, groupName: c.group?.name ?? null })
  }
  for (const l of leaders) {
    const coordinatorName = fullName(l.coordinator?.person) || null
    const existing = byCedula.get(l.personCedula)
    if (existing) {
      existing.roles.push('Líder')
      continue
    }
    const p = base(l.personCedula, l.person)
    if (!p.birth) continue
    byCedula.set(p.cedula, { ...p, roles: ['Líder'], coordinatorName, groupName: groupOfCoordinator.get(l.coordinatorCedula) ?? null })
  }
  return [...byCedula.values()]
}

export const BIRTHDAY_FILTERS = [
  { id: 'todos', label: 'Todos', match: () => true },
  { id: 'coordinadores', label: 'Coordinadores', match: (p) => p.roles.includes('Coordinador') },
  { id: 'lideres', label: 'Líderes', match: (p) => p.roles.includes('Líder') },
]

// Coordinador primero; luego por nombre
const byRoleThenName = (a, b) =>
  Number(b.roles.includes('Coordinador')) - Number(a.roles.includes('Coordinador')) || a.name.localeCompare(b.name, 'es')

// Su próximo cumpleaños (hoy incluido): en cuántos días, qué fecha y cuántos años cumple
export function nextBirthday(birth, today) {
  const days = daysUntil(birth, today)
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days)
  const turns = date.getFullYear() - birth.year
  return { days, date, turns: turns > 0 && turns < 120 ? turns : null }
}

// Los que cumplen de hoy a `horizon` días (0 = hoy), en orden de fecha
export function upcomingBirthdays(people, today, horizon = 7) {
  return people
    .map((p) => ({ ...p, next: nextBirthday(p.birth, today) }))
    .filter((p) => p.next.days <= horizon)
    .sort((a, b) => a.next.days - b.next.days || byRoleThenName(a, b))
}

// El primero que cumple después de hoy (para "Hoy nadie cumple · el próximo es…")
export function nextAfterToday(people, today) {
  let best = null
  for (const p of people) {
    const next = nextBirthday(p.birth, today)
    if (next.days === 0) continue
    if (!best || next.days < best.next.days || (next.days === best.next.days && byRoleThenName(p, best) < 0)) best = { ...p, next }
  }
  return best
}

// Por día: [{ days, date, people }]
export function groupByDays(upcoming) {
  const groups = []
  for (const p of upcoming) {
    const last = groups[groups.length - 1]
    if (last && last.days === p.next.days) last.people.push(p)
    else groups.push({ days: p.next.days, date: p.next.date, people: [p] })
  }
  return groups
}

// "Mañana · sábado 17" · "Domingo 18" · "Martes 3 de noviembre"
export function dayLabel(date, days, today) {
  const weekday = WEEKDAYS[date.getDay()]
  const otherMonth = date.getMonth() !== today.getMonth() ? ` de ${MONTHS[date.getMonth()]}` : ''
  if (days === 0) return `Hoy · ${weekday} ${date.getDate()}${otherMonth}`
  if (days === 1) return `Mañana · ${weekday} ${date.getDate()}${otherMonth}`
  return `${capitalize(weekday)} ${date.getDate()}${otherMonth}`
}

// "Viernes 16 de octubre"
export function fullDayLabel(year, month, day) {
  return `${capitalize(WEEKDAYS[new Date(year, month - 1, day).getDay()])} ${day} de ${MONTHS[month - 1]}`
}

// Los que cumplen en ese mes de ese año, con el día en que lo celebran (el 29
// de febrero, el 28 si el año no es bisiesto) y cuántos años cumplen
export function monthBirthdays(people, year, month) {
  return people
    .filter((p) => p.birth.month === month)
    .map((p) => {
      const turns = year - p.birth.year
      return { ...p, day: dayIn(p.birth, year), turns: turns > 0 && turns < 120 ? turns : null }
    })
    .sort((a, b) => a.day - b.day || byRoleThenName(a, b))
}

export function countsByDay(monthList) {
  const counts = new Map()
  for (const p of monthList) counts.set(p.day, (counts.get(p.day) ?? 0) + 1)
  return counts
}

// Del mes en curso: los que ya cumplieron y los que vienen después de los
// próximos 7 días (hoy y esos 7 días ya salen arriba)
export function splitCurrentMonth(monthList, today) {
  const day = today.getDate()
  return {
    passed: monthList.filter((p) => p.day < day),
    later: monthList.filter((p) => p.day > day + 7),
  }
}

export function groupByDay(monthList) {
  const groups = []
  for (const p of monthList) {
    const last = groups[groups.length - 1]
    if (last && last.day === p.day) last.people.push(p)
    else groups.push({ day: p.day, people: [p] })
  }
  return groups
}

// "Coord." · "Líder" · "Coord. y Líder"
export function roleShort(roles) {
  return roles.map((r) => (r === 'Coordinador' ? 'Coord.' : r)).join(' y ')
}

// "MARÍA FERNANDA" → "María" (para el saludo)
export function greetingName(firstName) {
  const word =
    String(firstName ?? '')
      .trim()
      .split(/\s+/)[0] ?? ''
  return word ? capitalize(word.toLocaleLowerCase('es')) : ''
}

// Celular colombiano (10 dígitos que empiezan por 3) → WhatsApp con el saludo ya escrito.
// null si no es un celular (un fijo no tiene WhatsApp).
export function whatsappUrl(phone, firstName) {
  const digits = String(phone ?? '').replace(/\D/g, '')
  const local = digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits
  if (!/^3\d{9}$/.test(local)) return null
  const name = greetingName(firstName)
  const text = `¡Hola${name ? ` ${name}` : ''}! 🎂 Te deseamos un muy feliz cumpleaños. ¡Un abrazo!`
  return `https://wa.me/57${local}?text=${encodeURIComponent(text)}`
}

export function telUrl(phone) {
  const digits = String(phone ?? '').replace(/[^\d+]/g, '')
  return digits ? `tel:${digits}` : null
}
