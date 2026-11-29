import { addDays, addMonths, daysInMonth, firstWeekday, MONTH_NAMES, monthOf, WEEKDAYS } from './coordinatorActivity.js'
import { titleCaseName } from './homeSummary.js'

// «Movimientos» de cada campaña (Super Admin, ver backend movements/ y ADR 0010): el calendario del mes, el detalle
// de un día y la curva de afiliados. Los textos de cada movimiento vienen armados del servidor (summary).

const SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const two = (value) => String(value).padStart(2, '0')
const parts = (day) => day.split('-').map(Number)
const plural = (count, one, many) => `${n(count)} ${count === 1 ? one : many}`

// Los botones de arriba: qué cuenta el calendario
export const FILTERS = [
  ['all', 'Todo'],
  ['carga', 'Cargas de Excel'],
  ['borrado', 'Borrados'],
  ['digitacion', 'Uno por uno'],
  ['integracion', 'Integraciones y restauraciones'],
]
const KINDS_OF = {
  all: null,
  carga: ['carga'],
  borrado: ['borrado'],
  digitacion: ['digitacion', 'reconstruido'],
  integracion: ['integracion', 'restauracion'],
}

// Los puntos de cada día (lo que se hace de una vez), con su color y cómo se dice
export const MARKS = [
  ['carga', 'bg-accent', 'carga de Excel', 'cargas de Excel'],
  ['borrado', 'bg-bad', 'borrado', 'borrados'],
  ['integracion', 'bg-violet-600', 'integración', 'integraciones'],
  ['restauracion', 'bg-orange-500', 'restauración', 'restauraciones'],
]

export const KIND_TEXT = { carga: 'Carga de Excel', borrado: 'Borrado', integracion: 'Integración', restauracion: 'Restauración' }

// Cuántos hay de cada cosa en un día, para los botones de su detalle (punto 83, n.º 5): lo hecho de una vez por
// tipo, y lo uno por uno (cada persona que digitó o borró ese día, más lo reconstruido)
export function dayCounts(detail) {
  const movements = detail?.movements ?? []
  const of = (kinds) => movements.filter((m) => kinds.includes(m.kind)).length
  const oneByOne = (detail?.activity?.length ?? 0) + (detail?.reconstructed?.length ?? 0)
  return {
    all: movements.length + oneByOne,
    carga: of(['carga']),
    borrado: of(['borrado']),
    digitacion: oneByOne,
    integracion: of(['integracion', 'restauracion']),
  }
}

export const signed = (value, sign) => `${sign}${n(value)}`

// Lo que entró y salió un día, según el botón
export function dayNumbers(kinds, filter = 'all') {
  const keys = KINDS_OF[filter] ?? null
  let added = 0
  let removed = 0
  for (const [k, v] of Object.entries(kinds ?? {}))
    if (!keys || keys.includes(k)) {
      added += v.added ?? 0
      removed += v.removed ?? 0
    }
  return { added, removed }
}

export function dayMarks(kinds, filter = 'all') {
  const keys = KINDS_OF[filter] ?? null
  return MARKS.filter(([k]) => kinds?.[k]?.n && (!keys || keys.includes(k))).map(([kind, color, one, many]) => ({
    kind,
    color,
    count: kinds[kind].n,
    text: plural(kinds[kind].n, one, many),
  }))
}

// «Martes 10 de noviembre · hoy»
export function dayTitle(day, today) {
  const [, m, d] = parts(day)
  const weekday = WEEKDAYS[(firstWeekday(monthOf(day)) + d - 1) % 7]
  return `${weekday} ${d} de ${MONTH_NAMES[m - 1]}${day === today ? ' · hoy' : ''}`
}

// «10 nov 2026»
export const shortDay = (day) => {
  const [y, m, d] = parts(day)
  return `${d} ${SHORT[m - 1]} ${y}`
}

// La cuadrícula del mes (lunes primero): null = antes del día 1
export function monthCalendar(data, filter = 'all') {
  const month = data.month
  const byDay = new Map((data.days ?? []).map((d) => [d.day, d]))
  const cells = Array.from({ length: firstWeekday(month) }, () => null)
  for (let k = 1; k <= daysInMonth(month); k++) {
    const day = `${month}-${two(k)}`
    const d = byDay.get(day)
    const { added, removed } = dayNumbers(d?.kinds, filter)
    const marks = dayMarks(d?.kinds, filter)
    const rebuilt = !!d?.kinds?.reconstruido && (!KINDS_OF[filter] || KINDS_OF[filter].includes('reconstruido'))
    cells.push({
      day,
      num: k,
      added,
      removed,
      marks,
      rebuilt,
      future: day > data.today,
      empty: added === 0 && removed === 0 && marks.length === 0,
      label: [
        dayTitle(day, data.today),
        added ? `entraron ${n(added)}` : null,
        removed ? `salieron ${n(removed)}` : null,
        ...marks.map((mk) => mk.text),
        rebuilt ? 'reconstruido' : null,
      ]
        .filter(Boolean)
        .join(', '),
    })
  }
  return cells
}

// En el celular: solo los días con algo, del más nuevo al más viejo
export const monthDays = (data, filter = 'all') =>
  monthCalendar(data, filter)
    .filter((c) => c && !c.empty)
    .reverse()

// «Entraron 1.290 · Salieron 302 · 1 carga de Excel · 1 borrado»
export function monthSummaryText(summary) {
  if (!summary) return ''
  const bits = [`Entraron ${n(summary.added)}`, `Salieron ${n(summary.removed)}`]
  if (summary.uploads) bits.push(plural(summary.uploads, 'carga de Excel', 'cargas de Excel'))
  if (summary.deletions) bits.push(plural(summary.deletions, 'borrado', 'borrados'))
  if (summary.integrations) bits.push(plural(summary.integrations, 'integración', 'integraciones'))
  if (summary.restores) bits.push(plural(summary.restores, 'restauración', 'restauraciones'))
  return bits.join(' · ')
}

// Los meses que se pueden ver: del primero con algo al de hoy
export function monthRange(firstDay, today) {
  const last = monthOf(today)
  let month = firstDay ? monthOf(firstDay) : last
  if (month > last) month = last
  const out = []
  for (; month <= last && out.length < 60; month = addMonths(month, 1)) out.push(month)
  return out
}

// La curva de afiliados: un punto por día, del primero medido a hoy (un día sin medir lleva el anterior)
export function chartPoints(days, today) {
  if (!days?.length) return []
  const byDay = new Map(days.map((d) => [d.day, d]))
  const multiYear = days[0].day.slice(0, 4) !== today.slice(0, 4)
  const points = []
  let last = null
  for (let day = days[0].day; day <= today && points.length < 1500; day = addDays(day, 1)) {
    last = byDay.get(day) ?? last
    const [y, m, d] = parts(day)
    points.push({ label: `${d} ${SHORT[m - 1]}${multiYear ? ` ${y}` : ''}`, value: last?.affiliates ?? 0, rebuilt: !!last?.reconstructed })
  }
  return points
}

// «10:32»
export const timeText = (at) => new Date(at).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' })

// «Ana Gómez (Admin)»
export const whoText = (m) =>
  [m.actorName ? titleCaseName(m.actorName) : null, m.actorRole ? `(${m.actorRole})` : null].filter(Boolean).join(' ')

// Lo uno por uno viene con el nombre en mayúsculas: «PEDRO PÉREZ digitó…» → «Pedro Pérez digitó…»
export function activityText(line) {
  if (!line.actorName) return line.text
  return line.text.replace(line.actorName, titleCaseName(line.actorName))
}

// «Al cierre: 1.488 afiliados (−300) · 10 líderes · 1 coordinador»
export function closingText(totals, previous) {
  if (!totals) return ''
  const diff = previous ? totals.affiliates - previous.affiliates : 0
  const change = diff > 0 ? ` (${signed(diff, '+')})` : diff < 0 ? ` (${signed(-diff, '−')})` : ''
  return `${plural(totals.affiliates, 'afiliado', 'afiliados')}${change} · ${plural(totals.leaders, 'líder', 'líderes')} · ${plural(
    totals.coordinators,
    'coordinador',
    'coordinadores',
  )}`
}

// ---- Descargar ----

// "movimientos-concejo-2026-2026-11-01-a-2026-11-30.xlsx" (igual que el servidor)
export function movementsFileName(name, from, to) {
  const slug =
    String(name ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'campana'
  const when = from || to ? `-${from ?? 'inicio'}-a-${to ?? 'hoy'}` : ''
  return `movimientos-${slug}${when}.xlsx`
}

// El rango del Excel: 'month' (el que se ve), 'all' o 'range' (dos fechas)
export function exportRange(choice, month, from, to) {
  if (choice === 'month') return { from: `${month}-01`, to: `${month}-${two(daysInMonth(month))}` }
  if (choice === 'range') {
    const a = from || null
    const b = to || null
    return a && b && a > b ? { from: b, to: a } : { from: a, to: b }
  }
  return { from: null, to: null }
}
