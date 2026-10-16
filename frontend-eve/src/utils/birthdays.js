import { personFields, personName } from './reportSort.js'
import { coordinatorGroupCode } from './groupScope.js'

// Informe de Cumpleaños y Edades: las personas de la campaña (coordinadores,
// líderes y afiliados, cada cédula una sola vez) con su fecha de nacimiento.
// Dos vistas:
//   cumpleanos → quién cumple hoy, esta semana, este mes o en el mes que se
//                elija, en orden de fecha y con subtotal por mes;
//   edades     → cuántos hay en cada rango de edad (con mujeres y hombres) y
//                la lista por edad, con subtotal por rango.
// La fecha llega como 'YYYY-MM-DD': se parte el texto en vez de usar
// new Date(texto), que la puede correr un día por el huso horario.

export const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]

export const WHO = {
  todos: 'Todos',
  equipo: 'Coordinadores y líderes',
  coordinadores: 'Coordinadores',
  lideres: 'Líderes',
  afiliados: 'Afiliados',
}

const ROLE_OF_WHO = { coordinadores: 'Coordinador', lideres: 'Líder', afiliados: 'Afiliado' }
const ROLE_RANK = { Coordinador: 0, Líder: 1, Afiliado: 2 }

// Qué cumpleaños mostrar (?mes=…). Los meses van por nombre, sin tilde.
export const WINDOWS = {
  hoy: 'Hoy',
  semana: 'Próximos 7 días',
  'este-mes': 'Este mes',
  'proximo-mes': 'El próximo mes',
  ...Object.fromEntries(MONTHS.map((m) => [m, m[0].toUpperCase() + m.slice(1)])),
  todo: 'Todo el año',
}

export const AGE_RANGES = [
  { id: 'menores', label: 'Menores de 18', min: 0, max: 17 },
  { id: '18-24', label: '18 a 24 años', min: 18, max: 24 },
  { id: '25-34', label: '25 a 34 años', min: 25, max: 34 },
  { id: '35-44', label: '35 a 44 años', min: 35, max: 44 },
  { id: '45-54', label: '45 a 54 años', min: 45, max: 54 },
  { id: '55-64', label: '55 a 64 años', min: 55, max: 64 },
  { id: '65', label: '65 años o más', min: 65, max: Infinity },
]
export const NO_DATE = 'Sin fecha de nacimiento'

export function parseBirth(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(text ?? ''))
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { year, month, day }
}

const isLeap = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
// El 29 de febrero se celebra el 28 cuando el año no es bisiesto
export const dayIn = (birth, year) => (birth.month === 2 && birth.day === 29 && !isLeap(year) ? 28 : birth.day)
const utc = (year, month, day) => Date.UTC(year, month - 1, day)
const todayUtc = (today) => utc(today.getFullYear(), today.getMonth() + 1, today.getDate())

export function ageOn(birth, today) {
  if (!birth) return null
  const month = today.getMonth() + 1
  const before = month < birth.month || (month === birth.month && today.getDate() < dayIn(birth, today.getFullYear()))
  const age = today.getFullYear() - birth.year - (before ? 1 : 0)
  return age >= 0 && age < 120 ? age : null
}

// Días que faltan para el próximo cumpleaños (0 = hoy)
export function daysUntil(birth, today) {
  const now = todayUtc(today)
  let year = today.getFullYear()
  if (utc(year, birth.month, dayIn(birth, year)) < now) year++
  return Math.round((utc(year, birth.month, dayIn(birth, year)) - now) / 86400000)
}

// El mes con el que arranca la lista (para que "Próximos 7 días" a fin de año
// ponga el 30 de diciembre antes del 2 de enero)
function startMonth(windowId, today) {
  const current = today.getMonth() + 1
  if (windowId === 'todo') return 1
  if (windowId === 'proximo-mes') return (current % 12) + 1
  const named = MONTHS.indexOf(windowId)
  return named >= 0 ? named + 1 : current
}

export function inWindow(birth, windowId, today) {
  if (!birth) return false
  if (windowId === 'todo') return true
  if (windowId === 'hoy') return daysUntil(birth, today) === 0
  if (windowId === 'semana') return daysUntil(birth, today) <= 6
  return birth.month === startMonth(windowId, today)
}

// Los años que cumple en el cumpleaños de la lista: el de este ciclo, que
// empieza el primer día del mes en curso (en octubre, "enero" es el de enero
// que viene; "este mes" incluye a los que ya cumplieron en estos días)
export function turning(birth, today) {
  const current = today.getMonth() + 1
  const year = birth.month >= current ? today.getFullYear() : today.getFullYear() + 1
  return year - birth.year
}

export function rangeOf(age) {
  if (age === null || age === undefined) return null
  return AGE_RANGES.find((r) => age >= r.min && age <= r.max) ?? null
}

export function birthdayLabel(birth) {
  return birth ? `${birth.day} de ${MONTHS[birth.month - 1]}` : ''
}

export function birthDateLabel(birth) {
  if (!birth) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(birth.day)}/${pad(birth.month)}/${birth.year}`
}

export const SEX_LABELS = { F: 'Mujer', M: 'Hombre' }
const sexOf = (value) => {
  const v = String(value ?? '')
    .trim()
    .toUpperCase()
  return v === 'F' || v === 'M' ? v : null
}

// Cada cédula una sola vez, con su papel más alto (Coordinador > Líder >
// Afiliado) y de quién depende. Recibe lo mismo que los otros informes:
// GET /coordinators, GET /leaders y los afiliados de getReportAffiliates.
export function buildPeople({ coordinators = [], leaders = [], affiliates = [] }, today = new Date()) {
  const coordinatorsByCedula = new Map(coordinators.map((c) => [c.personCedula, c]))
  const leadersByCedula = new Map(leaders.map((l) => [l.personCedula, l]))
  const byCedula = new Map()

  function add(cedula, person, role, links) {
    if (!cedula) return
    const existing = byCedula.get(cedula)
    if (existing) {
      existing.roles.add(role)
      if (ROLE_RANK[role] < ROLE_RANK[existing.role]) Object.assign(existing, { role, ...links })
      if (!existing.person?.birthDate && person?.birthDate) existing.person = person
      return
    }
    byCedula.set(cedula, { cedula, person: person ?? {}, role, roles: new Set([role]), ...links })
  }

  const coordinatorLinks = (coordCedula) => {
    const coordinator = coordinatorsByCedula.get(coordCedula)
    return {
      coordCedula: coordCedula ?? null,
      coordName: personName(coordinator?.person),
      groupCode: coordinatorGroupCode(coordinator),
    }
  }

  for (const c of coordinators) add(c.personCedula, c.person, 'Coordinador', { ...coordinatorLinks(c.personCedula), leaderName: '' })
  for (const l of leaders) {
    const links = coordinatorLinks(l.coordinatorCedula)
    if (!links.coordName) links.coordName = personName(l.coordinator?.person)
    if (!links.groupCode) links.groupCode = l.coordinator?.groupCode ?? null
    add(l.personCedula, l.person, 'Líder', { ...links, leaderName: '' })
  }
  for (const a of affiliates) {
    const leader = a.leader ?? leadersByCedula.get(a.leaderCedula)
    const links = coordinatorLinks(leader?.coordinatorCedula)
    if (!links.coordName) links.coordName = personName(leader?.coordinator?.person)
    if (!links.groupCode) links.groupCode = leader?.coordinator?.groupCode ?? null
    add(a.personCedula, a.person, 'Afiliado', { ...links, leaderName: personName(leader?.person) })
  }

  return [...byCedula.values()].map((p) => {
    const birth = parseBirth(p.person?.birthDate)
    const age = ageOn(birth, today)
    return { ...p, birth, age: birth ? age : null, sex: sexOf(p.person?.sex), range: rangeOf(birth ? age : null) }
  })
}

export function matchesWho(person, who) {
  if (who === 'equipo') return person.roles.has('Coordinador') || person.roles.has('Líder')
  const role = ROLE_OF_WHO[who]
  return role ? person.roles.has(role) : true
}

// Campos para ordenar (ver utils/reportSort.js). windowId: la ventana de
// cumpleaños elegida — de ella depende cuál mes va primero.
export function birthdaySortFields(windowId = 'todo', today = new Date()) {
  const start = startMonth(windowId, today)
  return [
    {
      id: 'cumple',
      label: 'Fecha de cumpleaños',
      type: 'number',
      get: (p) => (p.birth ? ((p.birth.month - start + 12) % 12) * 100 + p.birth.day : null),
      dirLabels: { asc: 'por fecha', desc: 'al revés' },
    },
    {
      id: 'edad',
      label: 'Edad',
      type: 'number',
      get: (p) => p.age,
      dirLabels: { asc: 'jóvenes primero', desc: 'mayores primero' },
    },
    ...personFields(
      (p) => p.person,
      (p) => p.cedula,
    ),
    {
      id: 'rol',
      label: 'Rol',
      type: 'number',
      get: (p) => ROLE_RANK[p.role],
      dirLabels: { asc: 'coordinadores primero', desc: 'afiliados primero' },
    },
    { id: 'coordinador', label: 'Coordinador y líder', type: 'text', get: (p) => [p.coordName, p.leaderName] },
    { id: 'barrio', label: 'Barrio', type: 'text', get: (p) => p.person?.neighborhood },
  ]
}

// Cuántos hay en cada rango de edad, con mujeres y hombres. Los rangos vacíos
// también salen (un cero también dice algo), salvo "Menores de 18" si no hay.
export function ageSummary(people) {
  const rows = AGE_RANGES.map((range) => ({ range, label: range.label, women: 0, men: 0, unknownSex: 0, total: 0 }))
  const noDate = { range: null, label: NO_DATE, women: 0, men: 0, unknownSex: 0, total: 0 }
  let sum = 0
  let dated = 0
  let youngest = null
  let oldest = null
  for (const p of people) {
    const row = p.range ? rows[AGE_RANGES.indexOf(p.range)] : noDate
    row.total++
    if (p.sex === 'F') row.women++
    else if (p.sex === 'M') row.men++
    else row.unknownSex++
    if (p.range) {
      sum += p.age
      dated++
      youngest = youngest === null ? p.age : Math.min(youngest, p.age)
      oldest = oldest === null ? p.age : Math.max(oldest, p.age)
    }
  }
  const shown = rows.filter((r) => r.total > 0 || r.range.id !== 'menores')
  if (noDate.total > 0) shown.push(noDate)
  return {
    rows: shown,
    total: people.length,
    dated,
    average: dated > 0 ? Math.round((sum / dated) * 10) / 10 : null,
    youngest,
    oldest,
    hasSex: people.some((p) => p.sex),
  }
}

// Las filas de la tabla del resumen (pantalla, PDF y Excel), con su TOTAL
export function summaryTable(summary) {
  const pct = (n) => (summary.total > 0 ? `${((n / summary.total) * 100).toFixed(1).replace('.', ',')}%` : '')
  const unknownSex = summary.hasSex && summary.rows.some((r) => r.unknownSex > 0)
  const row = (label, r) => ({
    'Rango de edad': label,
    ...(summary.hasSex ? { Mujeres: r.women, Hombres: r.men } : {}),
    ...(unknownSex ? { 'Sin dato de sexo': r.unknownSex } : {}),
    Total: r.total,
    '%': pct(r.total),
  })
  const totals = summary.rows.reduce(
    (s, r) => ({ women: s.women + r.women, men: s.men + r.men, unknownSex: s.unknownSex + r.unknownSex, total: s.total + r.total }),
    { women: 0, men: 0, unknownSex: 0, total: 0 },
  )
  return [...summary.rows.map((r) => row(r.label, r)), row('TOTAL', totals)]
}

// Secciones de la lista: por mes (si se ordena por fecha de cumpleaños) o por
// rango de edad (si se ordena por edad); si no, una sola sin título.
export function sectionsOf(people, view, primarySpec) {
  const id = String(primarySpec ?? '').replace(/-desc$/, '')
  const keyOf =
    view === 'cumpleanos' && id === 'cumple'
      ? (p) => (p.birth ? MONTHS[p.birth.month - 1] : NO_DATE)
      : view === 'edades' && id === 'edad'
        ? (p) => p.range?.label ?? NO_DATE
        : null
  if (!keyOf) return [{ title: null, people }]
  const sections = []
  for (const p of people) {
    const key = keyOf(p)
    const last = sections[sections.length - 1]
    if (last && last.key === key) last.people.push(p)
    else sections.push({ key, title: view === 'cumpleanos' && key !== NO_DATE ? key[0].toUpperCase() + key.slice(1) : key, people: [p] })
  }
  return sections
}

const count = (n) => `${n.toLocaleString('es-CO')} ${n === 1 ? 'persona' : 'personas'}`

// Las filas del PDF y del Excel. Con secciones, un Subtotal al cerrar cada
// una (si hay más de una) y el TOTAL al final.
export function personRows(sections, { view, byLastName = false, today = new Date() }) {
  const nameHeader = byLastName ? 'Apellidos y nombres' : 'Nombre'
  const first = view === 'cumpleanos' ? 'Cumpleaños' : nameHeader
  const blank = (row) => Object.fromEntries(Object.keys(row).map((k) => [k, '']))
  const out = []
  let n = 0
  const make = (p) => ({
    '#': ++n,
    ...(view === 'cumpleanos' ? { Cumpleaños: birthdayLabel(p.birth) } : {}),
    [nameHeader]: personName(p.person, byLastName),
    Cédula: p.cedula,
    Edad: p.age ?? '',
    ...(view === 'cumpleanos'
      ? { Cumple: p.birth ? turning(p.birth, today) : '' }
      : { 'Fecha de nacimiento': birthDateLabel(p.birth), Sexo: SEX_LABELS[p.sex] ?? '' }),
    Rol: p.role,
    Teléfono: p.person?.phone || '',
    Coordinador: p.role === 'Coordinador' ? '' : p.coordName,
    Líder: p.leaderName,
    Barrio: p.person?.neighborhood || '',
  })
  const subtotals = sections.length > 1
  for (const section of sections) {
    for (const p of section.people) out.push(make(p))
    if (subtotals && out.length > 0) {
      out.push({ ...blank(out[out.length - 1]), [first]: `Subtotal ${section.title}: ${count(section.people.length)}` })
    }
  }
  if (out.length > 0) {
    out.push({ ...blank(out[0]), [first]: `TOTAL: ${count(n)}` })
  }
  return out
}
