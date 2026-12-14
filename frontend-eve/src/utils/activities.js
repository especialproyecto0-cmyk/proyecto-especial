import { titleCaseName } from './homeSummary.js'
import { searchMatcher } from './search.js'
import { words } from './words.js'

// «Actividades» con los líderes (docs/contexto.md, punto 64): los textos y las cuentas de las
// pantallas del Admin y del celular. Funciones puras (las pantallas están en
// pages/ActivitiesPanel.jsx y pages/FieldActivities.jsx).

export const WHO_TEXT = {
  coordinators: 'Los coordinadores',
  pedagogos: 'Los pedagogos de líderes',
  both: 'Coordinadores y pedagogos',
}
export const WHO_HINT = {
  coordinators: 'Cada uno a sus propios líderes.',
  pedagogos: 'Cada uno a los líderes que tiene asignados.',
  both: 'Si un líder lo tienen los dos, cuenta el primero que la entregue.',
}
// Con las palabras neutras, «gestor» y «visitador de promotores» (punto 94, utils/words.js)
const roleText = (role, w = words()) =>
  ({ coordinator: w.coordinator.one, pedagogo: `${w.pedagogo.one} de ${w.leader.many}`, admin: 'desde la oficina' })[role]
export const VIEW_TEXT = {
  both: 'Visitas y Actividades',
  visits: 'Solo Visitas',
  activities: 'Solo Actividades',
}
// El orden de «Qué ve cada pedagogo» (punto 87: sin tocar, «Solo Visitas»)
export const VIEWS = ['visits', 'both', 'activities']

// Los textos del celular según a quién va la actividad: a los líderes (se «entrega») o a los
// coordinadores (punto 87: se «registra»; el «líder» de la lista es el coordinador)
// Con las palabras neutras, «tus promotores» (punto 94): se arman con las palabras de quien mira
const fieldTexts = (w) => ({
  leaders: {
    progress: `de tus ${w.leader.many} ya la tienen`,
    progressLabel: `Cuántos de tus ${w.leader.many} ya la tienen`,
    search: `Buscar ${w.leader.one} por nombre, barrio o cédula`,
    give: 'Entregar',
    given: '✓ Entregada',
    chipDone: 'Entregadas',
    mine: 'La entregaste tú',
    by: 'La entregó',
    none: `No tienes ${w.leader.many} para esta actividad.`,
    allDone: `¡Listo! Ya la tienen todos tus ${w.leader.many}.`,
    noneYet: 'Todavía no hay entregadas.',
    more: 'busca por nombre para encontrar a los demás',
    sheet: 'Entregar',
    photo: 'Foto de la entrega *',
    photoHint: `Que se vea ${w.leader.the} recibiéndola.`,
    save: 'Guardar entrega',
    alreadyMine: 'Entregada por ti',
    alreadyOther: 'Ya la entregó',
    noAction: `No tienes que hacer nada con este ${w.leader.one}.`,
    oneEach: `Cada ${w.leader.one} recibe una sola por actividad. Si crees que hay un error, avísale al admin: él la puede borrar.`,
    whom: w.leader.the,
  },
  coordinators: {
    progress: `${w.coordinator.many} que te tocan ya la tienen`,
    progressLabel: `Cuántos de tus ${w.coordinator.many} ya la tienen`,
    search: `Buscar ${w.coordinator.one} o cédula`,
    give: 'Registrar',
    given: '✓ Registrada',
    chipDone: 'Registradas',
    mine: 'La registraste tú',
    by: 'La registró',
    none: `No tienes ${w.coordinator.many} repartidos para esta actividad.`,
    allDone: `¡Listo! Ya la tienen todos tus ${w.coordinator.many}.`,
    noneYet: 'Todavía no hay registradas.',
    more: 'busca por nombre para encontrar a los demás',
    sheet: 'Registrar',
    photo: 'Foto *',
    photoHint: `Que se vea ${w.coordinator.the} con lo que recibió.`,
    save: 'Guardar',
    alreadyMine: 'Registrada por ti',
    alreadyOther: 'Ya la registró',
    noAction: `No tienes que hacer nada con este ${w.coordinator.one}.`,
    oneEach: `Cada ${w.coordinator.one} la tiene una sola vez. Si crees que hay un error, avísale al admin: él la puede borrar.`,
    whom: w.coordinator.the,
  },
})
export const fieldText = (target) => fieldTexts(words())[target === 'coordinators' ? 'coordinators' : 'leaders']

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const BOGOTA_MS = 5 * 3600 * 1000

// El día en Colombia, como 'AAAA-MM-DD'
export const bogotaDay = (at) => new Date(new Date(at).getTime() - BOGOTA_MS).toISOString().slice(0, 10)

// '2026-12-20' → '20 dic'
export function dayText(ymd) {
  if (!ymd) return ''
  const [, m, d] = String(ymd).slice(0, 10).split('-').map(Number)
  return m && d ? `${d} ${MONTHS[m - 1]}` : ''
}

// «hasta el 20 dic», «venció el 20 dic» o «sin fecha límite»
export function deadlineText(deadline, now = new Date()) {
  if (!deadline) return 'sin fecha límite'
  return String(deadline).slice(0, 10) < bogotaDay(now) ? `venció el ${dayText(deadline)}` : `hasta el ${dayText(deadline)}`
}
export const isOverdue = (deadline, now = new Date()) => !!deadline && String(deadline).slice(0, 10) < bogotaDay(now)

// «hoy, 4:35 p. m.», «ayer, 9:20 a. m.» o «12 dic, 9:20 a. m.»
export function whenText(at, now = new Date()) {
  if (!at) return ''
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const local = new Date(d.getTime() - BOGOTA_MS)
  let h = local.getUTCHours()
  const min = String(local.getUTCMinutes()).padStart(2, '0')
  const ampm = h < 12 ? 'a. m.' : 'p. m.'
  h = h % 12 || 12
  const time = `${h}:${min} ${ampm}`
  const day = bogotaDay(d)
  const today = bogotaDay(now)
  const yesterday = bogotaDay(new Date(now.getTime() - 86400000))
  if (day === today) return `hoy, ${time}`
  if (day === yesterday) return `ayer, ${time}`
  return `${dayText(day)}, ${time}`
}

// «Ana Ruiz (pedagogo de líderes)»
export function byText(name, role) {
  const who = name ? titleCaseName(name) : 'Otra persona'
  const text = roleText(role)
  return text ? `${who} (${text})` : who
}

// En una actividad para coordinadores: quién se la registró a un coordinador
// («el coordinador mismo», «Sandra Molina (pedagogo de líderes)», «la oficina (Ana Ruiz)»)
export function registeredByText(name, role) {
  if (role === 'coordinator') return `${words().coordinator.the} mismo`
  if (role === 'admin') return name ? `la oficina (${titleCaseName(name)})` : 'la oficina'
  return byText(name, role)
}

// Las tarjetas de arriba y el reparto de una actividad para coordinadores
export const HANDOUT_CHIPS = [
  ['all', 'Todos', 'total'],
  ['unassigned', 'Sin pedagoga', 'unassigned'],
  ['missing', 'Faltan', 'missing'],
  ['delivered', 'Registradas', 'delivered'],
]

// «Kit de campaña diciembre · 3 coordinadores» (lo que se le repartió a un pedagogo)
export function handoutsText(handouts) {
  if (!handouts?.length) return '—'
  return handouts.map((h) => `${h.name} · ${countText(h.coordinators, 'coordinador', 'coordinadores')}`).join(' / ')
}

// «Qué ve cada pedagogo»: cuántos hay en cada opción (sin los suspendidos) y a cuáles prenderles
// «Actividades» cuando se crea una para pedagogos
export function viewCounts(rows) {
  const out = { all: 0, visits: 0, both: 0, activities: 0 }
  for (const r of rows ?? []) {
    out.all++
    out[r.view] = (out[r.view] ?? 0) + 1
  }
  return out
}
export function blindPedagogos(rows) {
  const active = (rows ?? []).filter((r) => !r.suspended)
  return { active: active.length, blind: active.filter((r) => r.view === 'visits') }
}

export const pct = (done, total) => (total > 0 ? Math.round((done / total) * 100) : 0)

// «1 coordinador», «6 coordinadores», «1.200 líderes»
export const countText = (n, one, many) => `${Number(n || 0).toLocaleString('es-CO')} ${Number(n) === 1 ? one : many}`

// «312 de 487» y el porcentaje
export function progressText(done, total) {
  return `${Number(done || 0).toLocaleString('es-CO')} de ${Number(total || 0).toLocaleString('es-CO')}`
}

// Sin tildes ni mayúsculas, para buscar
export function fold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

// ---- El celular ----

// Cómo está cada líder en la lista del celular: 'pending' (guardada en el celular, por subir),
// 'mine' (la entregó él), 'other' (la entregó otra persona) o 'missing' (falta)
export function leaderState(row, pendingLeaders) {
  if (pendingLeaders?.has?.(row.cedula)) return row.delivery && !row.delivery.byMe ? 'other' : 'pending'
  if (!row.delivery) return 'missing'
  return row.delivery.byMe ? 'mine' : 'other'
}

// Los botones de arriba de la lista: Faltan y Entregadas (con lo que está por subir)
export function chipCounts(rows, pendingLeaders) {
  let missing = 0
  for (const r of rows) if (leaderState(r, pendingLeaders) === 'missing') missing++
  return { missing, delivered: rows.length - missing, all: rows.length }
}

// La lista según el botón y lo que se busca (nombre, barrio o cédula)
export function filterLeaders(rows, { chip = 'missing', search = '' } = {}, pendingLeaders) {
  const match = searchMatcher(search)
  return rows.filter((r) => {
    const state = leaderState(r, pendingLeaders)
    if (chip === 'missing' && state !== 'missing') return false
    if (chip === 'delivered' && state === 'missing') return false
    return !match || match(r.name, r.neighborhood, r.cedula)
  })
}

// El pedagogo ve sus líderes por coordinador (la lista ya viene ordenada así)
export function groupByCoordinator(rows) {
  const groups = []
  for (const r of rows) {
    const last = groups[groups.length - 1]
    if (last && last.cedula === r.coordinatorCedula) last.rows.push(r)
    else groups.push({ cedula: r.coordinatorCedula, name: r.coordinatorName, rows: [r] })
  }
  return groups
}

// El id que pone el celular a cada entrega o foto (el servidor no la guarda dos veces)
export function newMark() {
  const rand = globalThis.crypto?.randomUUID?.().replace(/-/g, '') ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
  return `a${rand.slice(0, 23)}`
}

// ---- El Admin ----

// Las del Admin: primero las abiertas
export function splitActivities(list) {
  const open = []
  const closed = []
  for (const a of list ?? []) (a.open ? open : closed).push(a)
  return { open, closed }
}

// La leyenda de una foto de entrega (la ficha y el visor). target: 'coordinators' dice «la registró»
export function deliveryCaption({ activityName, byName, byRole, at, target }, now = new Date()) {
  const by =
    target === 'coordinators'
      ? `la registró ${registeredByText(byName, byRole)}`
      : byName
        ? `la entregó ${byText(byName, byRole)}`
        : null
  return [activityName ? `«${activityName}»` : 'Actividad', by, whenText(at, now)].filter(Boolean).join(' · ')
}
