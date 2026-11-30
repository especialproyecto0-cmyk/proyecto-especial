import { searchMatcher } from './search.js'
import { keptKey } from './offlineData.js'
// «Mi libreta» del Visor (ver pages/NotebookPanel.jsx): lo que no es pantalla.
// Fechas de Colombia, «¿Te lo recuerdo?», cómo se ve la lista al pasar lista
// (por coordinador, por rol, Faltan/Llegaron) y lo que queda en el celular
// cuando no hay señal hasta que se sube.

// Una nota cambió en otra ventana (p. ej. «Anotar» en la ficha abierta encima de Mi libreta): la lista se vuelve a pedir
export const NOTEBOOK_CHANGED = 'eve:libreta-cambio'
export const notifyNotebookChanged = () => window.dispatchEvent(new Event(NOTEBOOK_CHANGED))

export const ROLE_LABEL = { coordinator: 'Coordinador', leader: 'Líder', affiliate: 'Afiliado', other: 'Sin rol' }
const ROLE_ORDER = { coordinator: 0, leader: 1, affiliate: 2, other: 3 }

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const WEEKDAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MONTHS_LONG = [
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

const HOUR = 3600 * 1000
const DAY = 24 * HOUR

// La fecha y hora de Colombia (UTC-5, sin horario de verano), leída con getUTC*
const bogota = (value) => new Date(new Date(value).getTime() - 5 * HOUR)

export const colombiaToday = (now = new Date()) => bogota(now).toISOString().slice(0, 10)

// Una fecha que se puede leer (lo que llega vacío o mal no rompe la pantalla: sale vacío)
const validDate = (value) => value != null && value !== '' && !Number.isNaN(new Date(value).getTime())

export function addDays(day, n) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
}

const dayParts = (day) => new Date(`${day}T00:00:00Z`)

// «hoy» · «mañana» · «ayer» · «sáb 15 nov» (y el año si no es este)
export function dayLabel(day, now = new Date()) {
  if (!day || !validDate(`${day}T00:00:00Z`)) return ''
  const today = colombiaToday(now)
  if (day === today) return 'hoy'
  if (day === addDays(today, 1)) return 'mañana'
  if (day === addDays(today, -1)) return 'ayer'
  const d = dayParts(day)
  const year = day.slice(0, 4) !== today.slice(0, 4) ? ` ${day.slice(0, 4)}` : ''
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}`
}

// «el sábado 15 de noviembre»
export function longDay(day) {
  const d = dayParts(day)
  return `el ${WEEKDAYS_LONG[d.getUTCDay()]} ${d.getUTCDate()} de ${MONTHS_LONG[d.getUTCMonth()]}`
}

// «3:00 p. m.»
export function timeLabel(value) {
  if (!validDate(value)) return ''
  const d = bogota(value)
  const h = d.getUTCHours()
  const m = String(d.getUTCMinutes()).padStart(2, '0')
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`
}

// «sáb 8 nov · 3:00 p. m.»
export const meetingWhen = (startsAt, now = new Date()) =>
  validDate(startsAt) ? `${dayLabel(colombiaToday(new Date(startsAt)), now)} · ${timeLabel(startsAt)}` : ''

// «8 nov» (el día en que se escribió una nota)
export function shortDate(value, now = new Date()) {
  if (!validDate(value)) return ''
  const day = colombiaToday(new Date(value))
  const label = dayLabel(day, now)
  return label === 'hoy' || label === 'ayer'
    ? label
    : `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}${day.slice(0, 4) !== colombiaToday(now).slice(0, 4) ? ` ${day.slice(0, 4)}` : ''}`
}

// Lo que va en el campo de fecha y hora (datetime-local) y de vuelta
export function toLocalInput(value) {
  return bogota(value).toISOString().slice(0, 16)
}
export function fromLocalInput(text) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text ?? '')) return null
  const at = new Date(`${text}:00.000-05:00`)
  return Number.isNaN(at.getTime()) ? null : at.toISOString()
}

// ---- «¿Te lo recuerdo?» ----

export function remindChoices(now = new Date()) {
  const today = colombiaToday(now)
  return [
    { id: 'no', label: 'No', day: null },
    { id: 'tomorrow', label: 'Mañana', day: addDays(today, 1) },
    { id: 'week', label: 'En una semana', day: addDays(today, 7) },
  ]
}

// Lo que dice la nota de su recordatorio
export function remindStatus(note, now = new Date()) {
  if (!note?.remindOn || note.remindDone) return null
  const today = colombiaToday(now)
  if (note.remindOn === today) return { tone: 'due', text: 'Recordar: hoy' }
  if (note.remindOn < today) return { tone: 'late', text: `Atrasado: ${dayLabel(note.remindOn, now)}` }
  return {
    tone: 'later',
    text: `Te lo recuerdo ${dayLabel(note.remindOn, now) === 'mañana' ? 'mañana' : `el ${dayLabel(note.remindOn, now)}`}`,
  }
}

// ---- Pasar lista ----

export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

// «Ana María Pérez» → «AM»
export const initials = (name) =>
  String(name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()

const firstWords = (name, n = 2) =>
  String(name ?? '')
    .split(/\s+/)
    .slice(0, n)
    .join(' ')

export const groupTitle = (groupName) => (groupName ? `${groupName} y sus líderes` : 'Otros coordinadores y sueltos')

// Lo que se ve al pasar lista. filter: { group: 'all' | groupCedula | '', tab: 'all'|'missing'|'here', query }
export function attendanceView(attendees, { group = 'all', tab = 'all', query = '' } = {}) {
  const groups = new Map()
  const roles = { coordinator: [0, 0], leader: [0, 0], affiliate: [0, 0], other: [0, 0] }
  let here = 0
  for (const a of attendees) {
    const key = a.groupCedula ?? ''
    if (!groups.has(key)) groups.set(key, { key, name: a.groupName ?? null, here: 0, total: 0, people: [] })
    const g = groups.get(key)
    g.total++
    g.people.push(a)
    const role = roles[a.role] ?? roles.other
    role[1]++
    if (a.arrivedAt) {
      g.here++
      here++
      role[0]++
    }
  }
  // Primero los grupos de cada coordinador (por nombre), al final «Otros»
  const ordered = [...groups.values()].sort((a, b) =>
    a.key === '' ? 1 : b.key === '' ? -1 : (a.name ?? '').localeCompare(b.name ?? '', 'es'),
  )
  const single = ordered.length <= 1
  const match = searchMatcher(query)
  const inGroup = group === 'all' ? attendees : attendees.filter((a) => (a.groupCedula ?? '') === group)
  const groupHere = inGroup.filter((a) => a.arrivedAt).length

  const sections = []
  for (const g of ordered) {
    if (group !== 'all' && g.key !== group) continue
    const rows = g.people
      .filter((a) => (tab === 'missing' ? !a.arrivedAt : tab === 'here' ? !!a.arrivedAt : true))
      .filter((a) => !match || match(a.name, a.cedula))
      .sort((a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) || a.name.localeCompare(b.name, 'es'))
    if (rows.length) sections.push({ key: g.key, title: single ? 'En la lista' : groupTitle(g.name), here: g.here, total: g.total, rows })
  }

  // Los botones por coordinador: las dos primeras palabras del nombre; si dos quedan iguales, el nombre completo
  const short = new Map(ordered.map((g) => [g.key, firstWords(g.name)]))
  const repeated = new Set([...short.values()].filter((label, i, all) => all.indexOf(label) !== i))
  const chipLabel = (g) => (g.key === '' ? 'Otros' : repeated.has(short.get(g.key)) ? g.name : short.get(g.key))

  return {
    total: attendees.length,
    here,
    missing: attendees.length - here,
    roles,
    chips: single
      ? []
      : [
          { key: 'all', label: 'Todos', here, total: attendees.length },
          ...ordered.map((g) => ({ key: g.key, label: chipLabel(g), here: g.here, total: g.total })),
        ],
    tabs: { all: inGroup.length, missing: inGroup.length - groupHere, here: groupHere },
    sections,
    shown: sections.reduce((n, s) => n + s.rows.length, 0),
  }
}

// «Coordinadores 3 de 4 · Líderes 14 de 22 · Afiliados 1 de 1» (solo los roles que hay)
export function rolesLine(roles) {
  const names = { coordinator: 'Coordinadores', leader: 'Líderes', affiliate: 'Afiliados', other: 'Sin rol' }
  return Object.entries(names)
    .filter(([key]) => roles[key]?.[1] > 0)
    .map(([key, label]) => `${label} ${roles[key][0]} de ${roles[key][1]}`)
    .join(' · ')
}

// «4 coordinadores, 22 líderes y 1 afiliado»
export function summaryLine(summary) {
  const parts = [
    [summary.coordinators, 'coordinador', 'coordinadores'],
    [summary.leaders, 'líder', 'líderes'],
    [summary.affiliates, 'afiliado', 'afiliados'],
    [summary.others, 'sin rol', 'sin rol'],
  ]
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`)
  if (parts.length <= 1) return parts[0] ?? ''
  return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`
}

// '2026-11-03' → '3 nov'
export function dayShort(day) {
  const [, m, d] = String(day ?? '').split('-').map(Number)
  return m && d ? `${d} ${MONTHS[m - 1]}` : ''
}

// «Del 3 nov al 9 nov» · «Desde el 3 nov» · «Hasta el 9 nov»
export function rangeLabel(from, to) {
  if (from && to) return `Del ${dayShort(from)} al ${dayShort(to)}`
  if (from) return `Desde el ${dayShort(from)}`
  if (to) return `Hasta el ${dayShort(to)}`
  return ''
}

// La marca de una reunión en la lista: próxima, de hoy o pasada sin «Terminar»
export function meetingBadge(m, now = new Date()) {
  if (!validDate(m.startsAt)) return null
  const day = colombiaToday(new Date(m.startsAt))
  const today = colombiaToday(now)
  if (new Date(m.startsAt).getTime() >= now.getTime()) return { text: 'Próxima', tone: 'accent' }
  if (day === today) return { text: 'Hoy', tone: 'accent' }
  if (!m.finishedAt) return { text: 'Sin terminar', tone: 'warn' }
  return null
}

// ---- En la ficha ----

// Cómo le fue en una reunión: fue (con la hora), no llegó o próxima
export function meetingStateText(m) {
  if (m.state === 'went') return { text: m.arrivedAt ? `✓ Llegó a las ${timeLabel(m.arrivedAt)}` : '✓ Fue', tone: 'ok' }
  if (m.state === 'missed') return { text: '× No llegó', tone: 'bad' }
  return { text: `Próxima · ${timeLabel(m.startsAt)}`, tone: 'next' }
}

// «Fue a 14 de 20 · 70 %» (las próximas no cuentan)
export function attendedLine(meetings) {
  const done = meetings.went + meetings.missed
  if (!done) return null
  return { went: meetings.went, done, pct: Math.round((meetings.went / done) * 100) }
}

// «fue a 5 de 7» · «nunca ha estado en tus listas»
export function leaderAttendanceText(l) {
  if (!l.invited) return 'No ha estado en tus listas'
  if (!l.went) return `Nunca ha ido · 0 de ${l.invited}`
  return `Fue a ${l.went} de ${l.invited}`
}

// ---- Los grupos con que se arma (o se agranda) la lista de una reunión ----

export const EMPTY_GROUPS = { leadersOf: [], withCoordinator: true, coordinators: [], allCoordinators: false, people: [], copyFrom: null }

// Lo que se manda al servidor: solo las cédulas (y el id de la reunión para copiar)
export const groupsForServer = (g) => ({
  leadersOf: g.leadersOf.map((c) => c.cedula),
  withCoordinator: g.withCoordinator,
  coordinators: g.coordinators.map((c) => c.cedula),
  allCoordinators: g.allCoordinators,
  people: g.people.map((p) => p.cedula),
  copyFrom: g.copyFrom?.id ?? null,
})

export const hasGroups = (g) =>
  g.leadersOf.length > 0 || g.coordinators.length > 0 || g.allCoordinators || g.people.length > 0 || !!g.copyFrom

// «Se agregan 23: 1 coordinador y 22 líderes» · «Todos ya estaban en la lista»
export function addPreviewText(preview) {
  if (!preview) return ''
  if (preview.total === 0) return preview.already > 0 ? 'Todos ya estaban en la lista.' : 'No hay a quién agregar con eso.'
  const line = summaryLine(preview)
  return `Se ${preview.total === 1 ? 'agrega' : 'agregan'} ${preview.total.toLocaleString('es-CO')}${line ? `: ${line}` : ''}`
}

// ---- Sin señal: lo que queda en el celular hasta subirse ----
// estado: { marks: [{ meetingId, cedula, here, at }], guests: [{ meetingId, clientId, name, phone, note, at }] }

const EMPTY = { marks: [], guests: [] }
export const pendingKey = (owner) => `eve:libreta:porSubir:${owner}`

export function readPending(owner, storage = globalThis.localStorage) {
  if (!owner || !storage) return EMPTY
  try {
    const parsed = JSON.parse(storage.getItem(pendingKey(owner)) ?? 'null')
    return { marks: Array.isArray(parsed?.marks) ? parsed.marks : [], guests: Array.isArray(parsed?.guests) ? parsed.guests : [] }
  } catch {
    return EMPTY
  }
}

// false: no se pudo guardar en el equipo (sin espacio)
export function writePending(owner, state, storage = globalThis.localStorage) {
  if (!owner || !storage) return false
  try {
    if (!state.marks.length && !state.guests.length) storage.removeItem(pendingKey(owner))
    else storage.setItem(pendingKey(owner), JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

// La misma persona marcada otra vez: queda la última marca
export function queueMark(state, mark) {
  const others = state.marks.filter((m) => !(m.meetingId === mark.meetingId && m.cedula === mark.cedula))
  return { ...state, marks: [...others, mark] }
}

export const queueGuest = (state, guest) => ({ ...state, guests: [...state.guests.filter((g) => g.clientId !== guest.clientId), guest] })

// Ya subidas: salen las que se mandaron (si se volvió a marcar después, la nueva se queda)
export function dropSentMarks(state, meetingId, sent) {
  const sentAt = new Map(sent.map((m) => [m.cedula, m.at]))
  return {
    ...state,
    marks: state.marks.filter((m) => !(m.meetingId === meetingId && sentAt.has(m.cedula) && m.at <= sentAt.get(m.cedula))),
  }
}

export const dropGuest = (state, clientId) => ({ ...state, guests: state.guests.filter((g) => g.clientId !== clientId) })

export const pendingFor = (state, meetingId) => ({
  marks: state.marks.filter((m) => m.meetingId === meetingId),
  guests: state.guests.filter((g) => g.meetingId === meetingId),
})

// La reunión como la ve el celular: lo del servidor más lo que falta subir
export function withPending(detail, state) {
  if (!detail) return detail
  const { marks, guests } = pendingFor(state, detail.meeting.id)
  if (!marks.length && !guests.length) return detail
  const byCedula = new Map(marks.map((m) => [m.cedula, m]))
  const attendees = detail.attendees.map((a) => {
    const m = byCedula.get(a.cedula)
    if (!m || (a.markedAt && a.markedAt > m.at)) return a
    return { ...a, arrivedAt: m.here ? (a.arrivedAt ?? m.at) : null, markedAt: m.at, pending: true }
  })
  const known = new Set(detail.guests.map((g) => g.clientId))
  const extra = guests.filter((g) => !known.has(g.clientId)).map((g) => ({ ...g, id: null, createdAt: g.at, pending: true }))
  return { ...detail, attendees, guests: [...detail.guests, ...extra] }
}

// La lista guardada en el celular, para abrir la reunión sin señal (las 3 más recientes). Va con lo demás que se
// guarda de una persona (keptKey): se borra al salir y cuando entra otra (hallazgo n.º 68)
const CACHE_KEEP = 3
export const cacheKey = (owner) => keptKey(owner, 'libreta:reuniones')

export function readCachedMeeting(owner, id, storage = globalThis.localStorage) {
  if (!owner || !storage) return null
  try {
    const all = JSON.parse(storage.getItem(cacheKey(owner)) ?? '{}')
    return all?.[id]?.detail ?? null
  } catch {
    return null
  }
}

export function writeCachedMeeting(owner, detail, storage = globalThis.localStorage, now = new Date()) {
  if (!owner || !storage || !detail?.meeting) return false
  let all
  try {
    all = JSON.parse(storage.getItem(cacheKey(owner)) ?? '{}') ?? {}
  } catch {
    all = {}
  }
  all[detail.meeting.id] = { savedAt: now.toISOString(), detail: { ...detail, photos: [] } }
  const keep = Object.entries(all)
    .sort((a, b) => (b[1].savedAt ?? '').localeCompare(a[1].savedAt ?? ''))
    .slice(0, CACHE_KEEP)
  for (let n = keep.length; n > 0; n--) {
    try {
      storage.setItem(cacheKey(owner), JSON.stringify(Object.fromEntries(keep.slice(0, n))))
      return true
    } catch {
      // sin espacio: se guardan menos
    }
  }
  return false
}

export function newClientId() {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return random.replace(/[^A-Za-z0-9_-]/g, '')
}

// ---- Excel y PDF de una reunión ----

export const EXPORT_COLUMNS = ['Nombre', 'Cédula', 'Celular', 'Rol', 'Detalle', 'Coordinador', 'Grupo', '¿Llegó?', 'Hora']

export function exportRows(detail) {
  const view = attendanceView(detail.attendees)
  const people = view.sections.flatMap((s) =>
    s.rows.map((a) => ({
      Nombre: a.name,
      Cédula: a.cedula,
      Celular: a.phone ?? '',
      Rol: ROLE_LABEL[a.role] ?? '',
      Detalle: a.detail ?? '',
      Coordinador: a.role === 'coordinator' ? '' : (a.coordinatorName ?? ''),
      Grupo: s.title,
      '¿Llegó?': a.arrivedAt ? 'Sí' : 'No',
      Hora: a.arrivedAt ? timeLabel(a.arrivedAt) : '',
    })),
  )
  const guests = detail.guests.map((g) => ({
    Nombre: g.name,
    Cédula: '',
    Celular: g.phone ?? '',
    Rol: 'No está en la campaña',
    Detalle: g.note ?? '',
    Coordinador: '',
    Grupo: 'No están en la campaña',
    '¿Llegó?': 'Sí',
    Hora: g.createdAt ? timeLabel(g.createdAt) : '',
  }))
  return [...people, ...guests]
}

// «Reunión con líderes del sur - 2026-11-08»
export function exportName(meeting) {
  const clean = String(meeting?.name ?? 'Reunión')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
  return `${clean || 'Reunion'} - ${colombiaToday(new Date(meeting.startsAt))}`
}
