import { timeText } from './accessDeadline.js'
import { titleCaseName } from './homeSummary.js'
import { helperShortName } from './coordinatorHelpers.js'

// Así queda lo que verifica el admin (ver backend coordinator-digit.rules.ts)
const ADMIN_VERIFIER_NAME = 'EL ADMIN'

// El calendario de actividad de un coordinador (pages/CoordinatorActivity.jsx,
// desde Cargas › Digitadores › Coordinadores): sus plazos con su resumen, la
// tira de meses, el mes en cuadritos, el detalle de un día y las tablas.
// Los datos: GET /coordinator-access/:cedula/activity (un renglón por día; ver
// backend-eve/src/digitizers/coordinator-activity.ts).

export const MONTH_NAMES = [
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
const SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
export const WEEKDAY_HEADERS = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do']

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const dash = (value) => (value ? n(value) : '–')
const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1)
const two = (value) => String(value).padStart(2, '0')

// ---- Fechas (días "2026-10-14", meses "2026-10") ----

export const monthOf = (day) => day.slice(0, 7)
const parts = (day) => day.split('-').map(Number)
const utc = (day) => {
  const [y, m, d] = parts(day)
  return Date.UTC(y, m - 1, d)
}
const fromUtc = (ms) => {
  const date = new Date(ms)
  return `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`
}
export const addDays = (day, k) => fromUtc(utc(day) + k * 86400000)
const dayCount = (from, to) => (to < from ? 0 : Math.round((utc(to) - utc(from)) / 86400000) + 1)

export function daysInMonth(month) {
  const [y, m] = parts(month)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

// Lunes = 0
export function firstWeekday(month) {
  const [y, m] = parts(month)
  return (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
}

export function addMonths(month, k) {
  const [y, m] = parts(month)
  const total = y * 12 + (m - 1) + k
  return `${Math.floor(total / 12)}-${two((total % 12) + 1)}`
}

export function monthTitle(month) {
  const [y, m] = parts(month)
  return `${cap(MONTH_NAMES[m - 1])} ${y}`
}

// "14 oct", con el año si no es el de hoy
function shortDay(day, today) {
  const [y, m, d] = parts(day)
  return `${d} ${SHORT[m - 1]}${today && y !== parts(today)[0] ? ` ${y}` : ''}`
}

// ---- Los plazos ----

// El plazo de un día (uno abierto sin fecha límite llega hasta hoy)
export function plazoOf(day, plazos, today) {
  return plazos.find((p) => p.from <= day && day <= (p.to ?? today)) ?? null
}

// "5 al 31 ene" · "20 oct al 15 nov" · "Desde el 1 oct"; ≈ si se armó con lo de antes
export function plazoChip(p, today) {
  const [, m1, d1] = parts(p.from)
  let text
  if (!p.to) text = `Desde el ${shortDay(p.from, today)}`
  else {
    const [, m2] = parts(p.to)
    text =
      m1 === m2 && p.from.slice(0, 4) === p.to.slice(0, 4)
        ? `${d1} al ${shortDay(p.to, today)}`
        : `${shortDay(p.from, today)} al ${shortDay(p.to, today)}`
  }
  return `${p.inferred ? '≈ ' : ''}${text}${p.open ? ' · abierto' : ''}`
}

// Lo que se suma (los del digitador también: ver utils/digitizerActivity.js)
const KEYS = [
  'typed',
  'corrected',
  'approved',
  'notIn',
  'returned',
  'integrated',
  'inBase',
  'crossed',
  'affiliates',
  'leaders',
  'coordinators',
  'alerts',
  // El digitador: lo que verificó de otra campaña antes de integrarla (va también en approved/notIn/returned)
  'otherCampaign',
]
const empty = () => ({ ...Object.fromEntries(KEYS.map((k) => [k, 0])), daysTyped: 0, daysVerified: 0, daysLogin: 0 })

export function sumRange(days, from, until) {
  const t = empty()
  for (const d of days) {
    if (d.day < from || d.day > until) continue
    for (const k of KEYS) t[k] += d[k] ?? 0
    if (d.typed > 0) t.daysTyped += 1
    if ((d.approved ?? 0) + (d.notIn ?? 0) + (d.returned ?? 0) > 0) t.daysVerified += 1
    if (d.login) t.daysLogin += 1
  }
  return t
}

// Cada plazo con lo que pasó desde que empezó hasta que empezó el siguiente
// (o hasta hoy): así cuenta también lo que se revisó e integró después de
// cerrado. Y «Toda la campaña», primero. month: el mes donde abre el calendario.
export function periodList(data) {
  const { plazos, days, today } = data
  const sorted = [...plazos].sort((a, b) => a.from.localeCompare(b.from) || a.id - b.id)
  const periods = sorted.map((p, i) => {
    const until = i + 1 < sorted.length ? addDays(sorted[i + 1].from, -1) : today
    const last = p.to && p.to < today ? p.to : today
    return {
      id: String(p.id),
      chip: plazoChip(p, today),
      inferred: p.inferred,
      plazoDays: dayCount(p.from, last),
      month: monthOf(last),
      ...sumRange(days, p.from, until < p.from ? p.from : until),
    }
  })
  const first = [...sorted.map((p) => p.from), ...days.map((d) => d.day)].sort()[0] ?? today
  const all = {
    id: 'all',
    chip: 'Toda la campaña',
    inferred: false,
    plazoDays: periods.reduce((total, p) => total + p.plazoDays, 0),
    month: periods.length ? periods[periods.length - 1].month : monthOf(today),
    ...sumRange(days, first, today),
  }
  return [all, ...periods]
}

// Los seis números de arriba
export function statTiles(t) {
  return [
    { key: 'days', value: t.plazoDays ? `${n(t.daysTyped)} de ${n(t.plazoDays)}` : n(t.daysTyped), label: 'días digitó' },
    { key: 'typed', value: n(t.typed), label: 'enviados' },
    { key: 'approved', value: n(t.approved), label: 'aprobados' },
    { key: 'notIn', value: n(t.notIn), label: 'no entraron' },
    {
      key: 'returned',
      value: n(t.returned),
      label: !t.returned
        ? 'devueltos'
        : t.corrected >= t.returned
          ? 'devueltos · todos corregidos'
          : `devueltos · ${n(t.corrected)} corregidos`,
    },
    { key: 'integrated', value: n(t.integrated), label: 'ya en la base' },
  ]
}

// "Entró a EVE 21 días" (lo de antes del calendario no sabe qué días entró)
export function loginText(t) {
  return `Entró a la app ${t.daysLogin === 1 ? '1 día' : `${n(t.daysLogin)} días`}`
}

// "Lo verifica: Pedro Mora (antes Ana Gómez)"
export function verifierText(current, history = []) {
  const before = history.filter((name) => name && name !== current)
  if (!current && before.length === 0) return 'Sin verificador'
  const name = current ? titleCaseName(current) : 'nadie'
  return `Lo verifica: ${name}${before.length ? ` (antes ${before.map(titleCaseName).join(', ')})` : ''}`
}

// ---- Los meses ----

// Del primer mes con plazo o actividad hasta el de hoy
export function monthList(data) {
  const end = monthOf(data.today)
  const first = [...data.plazos.map((p) => p.from), ...data.days.map((d) => d.day)].sort()[0]
  const months = []
  for (let m = first ? monthOf(first) : end; m <= end && months.length < 60; m = addMonths(m, 1)) months.push(m)
  return months.length ? months : [end]
}

const monthEnd = (month) => `${month}-${two(daysInMonth(month))}`
const hasPlazoIn = (month, plazos, today) => plazos.some((p) => p.from <= monthEnd(month) && (p.to ?? today) >= `${month}-01`)

// La tira de meses: cuánto digitó en cada uno ('revisión' si solo revisaron o integraron).
// Si pasa de un año a otro (campañas de más de 8 meses), el primer mes y cada enero dicen el
// año («ene 2027»), para que no salgan dos «nov» sin saber cuál es cuál.
export function monthStrip(months, data) {
  const multiYear = new Set(months.map((month) => month.slice(0, 4))).size > 1
  return months.map((month, i) => {
    const t = sumRange(data.days, `${month}-01`, monthEnd(month))
    const other = t.approved + t.notIn + t.returned + t.integrated + t.corrected + t.daysLogin
    const plazo = hasPlazoIn(month, data.plazos, data.today)
    const [year, m] = parts(month)
    const withYear = multiYear && (i === 0 || m === 1)
    const name = multiYear ? `${MONTH_NAMES[m - 1]} de ${year}` : MONTH_NAMES[m - 1]
    return {
      month,
      short: withYear ? `${SHORT[m - 1]} ${year}` : SHORT[m - 1],
      withYear,
      value: t.typed ? n(t.typed) : other ? 'revisión' : '–',
      hasPlazo: plazo,
      label: `${name}: ${t.typed ? `digitó ${n(t.typed)}` : plazo ? 'no digitó' : other ? 'sin plazo, pero hubo revisión' : 'sin plazo ni actividad'}`,
    }
  })
}

const valueOf = (d, view) => (d ? (view === 'coordinator' ? d.typed : d.approved + d.notIn + d.returned) : 0)

export function maxOf(days, view) {
  return days.reduce((max, d) => Math.max(max, valueOf(d, view)), 0)
}

// Qué tan oscuro: 0 (nada) a 5, según su día más alto
export function heatLevel(value, max) {
  if (!value || value <= 0) return 0
  return Math.max(1, Math.min(5, Math.ceil((value / Math.max(max, 1)) * 5)))
}

// El mes en cuadritos, de lunes a domingo (null: antes del 1). empty: sin plazo ni actividad.
// verifies: también verifica (en «Lo que digitó», el día que solo verificó dice cuánto)
export function monthCells(month, data, view, max, { verifies = false } = {}) {
  const byDay = new Map(data.days.map((d) => [d.day, d]))
  const cells = Array.from({ length: firstWeekday(month) }, () => null)
  const [, m] = parts(month)
  let any = false
  for (let k = 1; k <= daysInMonth(month); k++) {
    const day = `${month}-${two(k)}`
    const d = byDay.get(day)
    const inPlazo = !!plazoOf(day, data.plazos, data.today)
    const future = day > data.today
    const value = valueOf(d, view)
    if (inPlazo || d) any = true
    let sub = ''
    const reviewed = d ? d.approved + d.notIn + d.returned : 0
    if (day === data.today) sub = 'hoy'
    else if (verifies && view === 'coordinator' && inPlazo && !d?.typed && reviewed) sub = `verificó ${n(reviewed)}`
    else if (view === 'coordinator' && inPlazo && !d?.typed && d?.login) sub = 'entró'
    // Sin plazo: lo que igual pasó con lo suyo (en «Lo que revisaron» ya se ve el número)
    else if (!inPlazo && view === 'coordinator' && d && d.approved + d.notIn + d.returned)
      sub = `revisaron ${n(d.approved + d.notIn + d.returned)}`
    else if (!inPlazo && d?.integrated) sub = `integró ${n(d.integrated)}`
    const said =
      view === 'coordinator'
        ? value
          ? `digitó ${n(value)}`
          : inPlazo
            ? 'no digitó'
            : 'sin plazo'
        : value
          ? `revisaron ${n(value)}`
          : 'no revisaron nada'
    cells.push({
      day,
      num: k,
      value: value ? n(value) : inPlazo && !future ? '–' : '',
      level: inPlazo ? heatLevel(value, max) : 0,
      inPlazo,
      future,
      dot: (d?.returned ?? 0) > 0,
      // Lo frenó el límite por consultar cédulas más rápido de lo normal (digitadores)
      alert: (d?.alerts ?? 0) > 0,
      sub,
      label: `${k} de ${MONTH_NAMES[m - 1]}: ${said}${d?.returned ? `, devolvieron ${n(d.returned)}` : ''}${d?.integrated ? `, el admin integró ${n(d.integrated)}` : ''}`,
    })
  }
  return { cells, empty: !any }
}

// El día que se ve al abrir un mes: el último con algo (o hoy, o el 1)
export function defaultDay(month, data) {
  if (monthOf(data.today) === month) return data.today
  const inMonth = data.days.filter((d) => monthOf(d.day) === month)
  if (inMonth.length) return inMonth[inMonth.length - 1].day
  const plazo = data.plazos.find((p) => monthOf(p.from) <= month && (!p.to || monthOf(p.to) >= month))
  return plazo && monthOf(plazo.from) === month ? plazo.from : `${month}-01`
}

// ---- El detalle de un día ----

const firstName = (name) => titleCaseName(String(name ?? '').split(' ')[0] ?? '')

export function dayDetail(day, data) {
  const d = data.days.find((x) => x.day === day) ?? null
  const [, m, k] = parts(day)
  const weekday = WEEKDAYS[(firstWeekday(monthOf(day)) + k - 1) % 7]
  const inPlazo = !!plazoOf(day, data.plazos, data.today)
  const future = day > data.today
  const coordName = firstName(data.coordinator.name)
  const sinceDay = data.since ? new Date(new Date(data.since).getTime() - 5 * 3600000).toISOString().slice(0, 10) : null
  const before = sinceDay && day < sinceDay

  const coordinator = []
  if (d?.typed) {
    const same = d.firstAt && d.lastAt && timeText(new Date(d.firstAt)) === timeText(new Date(d.lastAt))
    const sub =
      d.firstAt && d.lastAt
        ? same
          ? `a las ${timeText(new Date(d.firstAt))}`
          : `de ${timeText(new Date(d.firstAt))} a ${timeText(new Date(d.lastAt))}`
        : ''
    coordinator.push({ key: 'typed', text: `Digitó ${n(d.typed)}`, sub, list: 'typed', count: d.typed })
    // Con ayudantes o líderes que digitan su propia gente (punto 91): cuánto fue de él y cuánto de
    // cada uno («Él 40 · María Pérez 24 · Pedro Gómez (líder) 4»)
    const helpers = (d.helpers ?? []).filter((h) => h.typed > 0)
    const leaders = (d.leaders ?? []).filter((h) => h.typed > 0)
    if (helpers.length || leaders.length) {
      const own = Math.max(0, d.typed - [...helpers, ...leaders].reduce((s, h) => s + h.typed, 0))
      const parts = [
        `Él ${n(own)}`,
        ...helpers.map((h) => `${helperShortName(h.name)} ${n(h.typed)}`),
        ...leaders.map((h) => `${helperShortName(h.name)} (líder) ${n(h.typed)}`),
      ]
      const withHelpers = helpers.length === 1 ? 'su ayudante' : 'sus ayudantes'
      const withLeaders = leaders.length === 1 ? 'un líder' : 'sus líderes'
      const sub = helpers.length && leaders.length ? `Con ${withHelpers} y ${withLeaders}` : `Con ${helpers.length ? withHelpers : withLeaders}`
      coordinator.push({ key: 'byWho', text: parts.join(' · '), sub })
    }
  }
  if (d?.corrected) coordinator.push({ key: 'corrected', text: `Corrigió ${n(d.corrected)} de los que le devolvieron`, sub: '' })
  if (!d?.typed && !d?.corrected) {
    let text
    if (future) text = 'Todavía no llega este día'
    else if (!inPlazo) text = d?.login ? 'No tenía plazo para digitar, pero entró a la app' : 'No tenía plazo para digitar'
    else if (d?.login) text = 'Entró a la app, pero no digitó'
    else text = before ? 'No digitó' : 'No entró a la app'
    coordinator.push({ key: 'none', text, sub: '' })
  }

  // Lo que verificó el admin él mismo (Cargas › Digitadores › Verificar) sale a su nombre, no como un verificador más
  const verifiers = (d?.verifiers ?? []).map((v) => ({
    key: `v-${v.name}`,
    who: v.name === ADMIN_VERIFIER_NAME ? 'El admin · verificó él mismo' : `${titleCaseName(v.name)} · verificador`,
    ...(v.name === ADMIN_VERIFIER_NAME ? { role: 'admin', initials: 'AD' } : {}),
    lines: [
      v.approved && { key: 'approved', text: `${n(v.approved)} ${v.approved === 1 ? 'aprobado' : 'aprobados'}`, sub: '' },
      v.notIn && { key: 'notIn', text: `${n(v.notIn)} no ${v.notIn === 1 ? 'entra' : 'entran'}`, sub: '' },
      v.returned && { key: 'returned', text: `${n(v.returned)} ${v.returned === 1 ? 'devuelto' : 'devueltos'} para corregir`, sub: '' },
    ].filter(Boolean),
  }))
  if (verifiers.length === 0)
    verifiers.push({
      key: 'v-none',
      who: 'El verificador',
      lines: [{ key: 'none', text: `No revisó nada de ${coordName} este día`, sub: '' }],
    })

  const admins = (d?.admins ?? []).map((a) => ({
    key: `a-${a.name}`,
    who: `${titleCaseName(a.name)} · admin`,
    lines: [{ key: 'integrated', text: `Integró ${n(a.integrated)} a la base`, sub: '' }],
  }))
  if (admins.length === 0)
    admins.push({ key: 'a-none', who: 'El admin', lines: [{ key: 'none', text: `No integró nada de ${coordName} este día`, sub: '' }] })

  return {
    title: `${weekday} ${k} de ${MONTH_NAMES[m - 1]}${day === data.today ? ' · hoy' : ''}${inPlazo ? '' : ' · sin plazo'}`,
    blocks: [
      { key: 'c', who: `${coordName} · coordinador`, role: 'coordinator', lines: coordinator },
      ...verifiers.map((v) => ({ role: 'verifier', ...v })),
      ...admins.map((a) => ({ ...a, role: 'admin' })),
    ],
  }
}

// ---- Las tablas ----

function row(key, label, t, current = false) {
  return {
    key,
    label,
    typed: dash(t.typed),
    approved: dash(t.approved),
    returned: dash(t.returned),
    integrated: dash(t.integrated),
    inBase: dash(t.inBase),
    verified: dash(t.approved + t.notIn + t.returned),
    notIn: dash(t.notIn),
    current,
  }
}

// Semana a semana (de lunes a domingo) del mes que se ve, con el total
export function weekRows(month, data, selected) {
  const [, m] = parts(month)
  const total = daysInMonth(month)
  const rows = []
  for (let a = 1; a <= total; ) {
    const b = Math.min(total, a + (6 - ((firstWeekday(month) + a - 1) % 7)))
    const from = `${month}-${two(a)}`
    const to = `${month}-${two(b)}`
    rows.push(
      row(from, `${a === b ? a : `${a} al ${b}`} ${SHORT[m - 1]}`, sumRange(data.days, from, to), selected >= from && selected <= to),
    )
    a = b + 1
  }
  rows.push({ ...row('total', `Todo ${MONTH_NAMES[m - 1]}`, sumRange(data.days, `${month}-01`, monthEnd(month))), total: true })
  return rows
}

// Mes a mes (solo los que tuvieron algo), con el total de la campaña
export function monthRows(months, data, current) {
  const rows = months
    .map((month) => {
      const t = sumRange(data.days, `${month}-01`, monthEnd(month))
      const [, m] = parts(month)
      const plazo = hasPlazoIn(month, data.plazos, data.today)
      const any = t.typed + t.approved + t.notIn + t.returned + t.integrated + t.corrected + t.inBase + t.crossed + t.alerts + t.daysLogin
      return any ? row(month, `${cap(MONTH_NAMES[m - 1])}${plazo ? '' : ' (sin plazo)'}`, t, month === current) : null
    })
    .filter(Boolean)
  rows.push({ ...row('total', 'Toda la campaña', sumRange(data.days, '0000-01-01', data.today)), total: true })
  return rows
}
