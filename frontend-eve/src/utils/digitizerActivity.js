import { timeText } from './accessDeadline.js'
import { titleCaseName } from './homeSummary.js'
import { firstWeekday, monthOf, MONTH_NAMES, plazoOf, WEEKDAYS } from './coordinatorActivity.js'

// El calendario de actividad de un digitador (pages/DigitizerActivity.jsx,
// desde Cargas › Digitadores › Equipo): lo que digitó, lo que verificó de sus
// coordinadores y lo que el admin integró de sus planillas. Los plazos, los
// meses, el mes en cuadritos y las tablas son los del coordinador
// (utils/coordinatorActivity.js). Los datos: GET /digitizers/:cedula/activity.

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const firstName = (name) => titleCaseName(String(name ?? '').split(' ')[0] ?? '')
const reviewed = (t) => (t?.approved ?? 0) + (t?.notIn ?? 0) + (t?.returned ?? 0)
const join = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}` : (list[0] ?? ''))

// Qué hace: digita (algo de lo que le dejaste o ya digitó) y/o verifica
export function digitizerKind(data) {
  const scope = data.digitizer.scope ?? {}
  return {
    types: !!(scope.affiliates || scope.leaders || scope.coordinators) || data.days.some((d) => d.typed > 0),
    verifies: !!scope.verify || data.days.some((d) => reviewed(d) > 0),
  }
}

// El bloque «El admin» solo si trabaja con planillas (en modo directo todo entra de una vez)
export const usesSheets = (data) => data.digitizer.waiting > 0 || data.days.some((d) => d.integrated > 0 || d.crossed > 0)

// "Digita afiliados y líderes · Verifica a Carlos Ruiz y Marta Díaz · Entra hasta el 30 nov"
export function scopeLine(digitizer) {
  const scope = digitizer.scope ?? {}
  const kinds = [scope.affiliates && 'afiliados', scope.leaders && 'líderes', scope.coordinators && 'coordinadores'].filter(Boolean)
  const parts = []
  if (kinds.length) parts.push(`Digita ${join(kinds)}`)
  if (scope.verify) {
    const names = (digitizer.verifying ?? []).map((c) => titleCaseName(c.name))
    parts.push(names.length ? `${kinds.length ? 'Verifica' : 'Solo verifica'} a ${join(names)}` : 'Verifica (todavía sin coordinadores)')
  }
  if (digitizer.suspended) parts.push('Suspendido')
  else if (digitizer.accessUntil) {
    const day = new Date(new Date(digitizer.accessUntil).getTime() - 5 * 3600000)
    parts.push(`Entra hasta el ${day.getUTCDate()} ${SHORT[day.getUTCMonth()]}`)
  } else parts.push('Sin fecha límite para entrar')
  return parts.join(' · ')
}

// Los números de arriba: los de lo que digita (y verifica), o los de quien solo verifica
export function digitizerTiles(t, kind) {
  const days = (count) => (t.plazoDays ? `${n(count)} de ${n(t.plazoDays)}` : n(count))
  if (!kind.types) {
    return [
      { key: 'days', value: days(t.daysVerified), label: 'días verificó' },
      { key: 'verified', value: n(reviewed(t)), label: 'verificados' },
      { key: 'approved', value: n(t.approved), label: 'aprobados' },
      { key: 'notIn', value: n(t.notIn), label: 'no entran' },
      { key: 'returned', value: n(t.returned), label: 'devueltos para corregir' },
    ]
  }
  const tiles = [
    { key: 'days', value: days(t.daysTyped), label: 'días digitó' },
    { key: 'typed', value: n(t.typed), label: 'digitados' },
    { key: 'inBase', value: n(t.inBase), label: 'ya en la base' },
    { key: 'crossed', value: n(t.crossed), label: 'cruces (eran de otro líder)' },
  ]
  if (kind.verifies) {
    tiles.push({ key: 'verified', value: reviewed(t) ? n(reviewed(t)) : '–', label: 'verificados' })
    tiles.push({ key: 'returned', value: n(t.returned), label: 'devolvió para corregir' })
  }
  return tiles
}

// "803 afiliados y 29 líderes · Entró a EVE 25 días · 18 esperan que el admin integre · 2 veces consultó cédulas…"
export function digitizerLine(t, kind, waiting = 0) {
  const parts = []
  if (kind.types) {
    const kinds = [
      t.affiliates && `${n(t.affiliates)} ${t.affiliates === 1 ? 'afiliado' : 'afiliados'}`,
      t.leaders && `${n(t.leaders)} ${t.leaders === 1 ? 'líder' : 'líderes'}`,
      t.coordinators && `${n(t.coordinators)} ${t.coordinators === 1 ? 'coordinador' : 'coordinadores'}`,
    ].filter(Boolean)
    if (kinds.length) parts.push(join(kinds))
  }
  parts.push(`Entró a la app ${t.daysLogin === 1 ? '1 día' : `${n(t.daysLogin)} días`}`)
  if (waiting > 0) parts.push(`${n(waiting)} ${waiting === 1 ? 'espera' : 'esperan'} que el admin integre`)
  if (t.otherCampaign > 0) parts.push(`${n(t.otherCampaign)} ${t.otherCampaign === 1 ? 'verificado' : 'verificados'} de otra campaña`)
  if (t.alerts > 0) parts.push(`${t.alerts === 1 ? '1 vez' : `${n(t.alerts)} veces`} consultó cédulas más rápido de lo normal`)
  return parts.join(' · ')
}

// Lo que decidió de cada persona de otra campaña («Ver los N» de lo verificado)
export const VERIFIED_STATES = {
  ok: { label: '✓ Entra', className: 'bg-green-50 text-green-800' },
  unlisted: { label: '⚠ Verificar después', className: 'bg-amber-50 text-amber-900' },
  rejected: { label: '✗ No entra', className: 'bg-red-50 text-red-800' },
  returned: { label: '↩ Devuelto', className: 'bg-blue-50 text-blue-900' },
}

// En qué va cada uno de «Ver los N»
export const TYPED_STATES = {
  waiting: { label: 'En planilla', className: 'bg-field text-ink-2' },
  'in-base': { label: '✓ En la base', className: 'bg-green-50 text-green-800' },
  cross: { label: '✗ Cruce', className: 'bg-red-50 text-red-800' },
  'not-in': { label: '✗ No entró', className: 'bg-red-50 text-red-800' },
}
export const KIND_LABELS = { affiliate: 'afiliado', leader: 'líder', coordinator: 'coordinador' }

// El detalle de un día: lo que digitó, lo que verificó y lo que el admin integró de sus planillas
export function digitizerDayDetail(day, data, kind, showAdmin) {
  const d = data.days.find((x) => x.day === day) ?? null
  const [, m, k] = day.split('-').map(Number)
  const weekday = WEEKDAYS[(firstWeekday(monthOf(day)) + k - 1) % 7]
  const inPlazo = !!plazoOf(day, data.plazos, data.today)
  const future = day > data.today
  const first = firstName(data.digitizer.name)
  const initials = String(data.digitizer.name ?? '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
  const sinceDay = data.since ? new Date(new Date(data.since).getTime() - 5 * 3600000).toISOString().slice(0, 10) : null
  const before = sinceDay && day < sinceDay
  const absent = () => {
    if (future) return 'Todavía no llega este día'
    if (!inPlazo) return 'No tenía plazo para entrar'
    if (d?.login) return null
    return before ? null : 'No entró a la app'
  }

  const blocks = []
  if (kind.types) {
    const lines = []
    if (d?.typed) {
      const same = d.firstAt && d.lastAt && timeText(new Date(d.firstAt)) === timeText(new Date(d.lastAt))
      const sub =
        d.firstAt && d.lastAt
          ? same
            ? `a las ${timeText(new Date(d.firstAt))}`
            : `de ${timeText(new Date(d.firstAt))} a ${timeText(new Date(d.lastAt))}`
          : ''
      lines.push({ key: 'typed', text: `Digitó ${n(d.typed)}`, sub, list: 'typed', count: d.typed })
      const kinds = [
        d.affiliates && `${n(d.affiliates)} ${d.affiliates === 1 ? 'afiliado' : 'afiliados'}`,
        d.leaders && `${n(d.leaders)} ${d.leaders === 1 ? 'líder' : 'líderes'}`,
        d.coordinators && `${n(d.coordinators)} ${d.coordinators === 1 ? 'coordinador' : 'coordinadores'}`,
      ].filter(Boolean)
      lines.push({ key: 'kinds', text: kinds.join(' · '), sub: '', small: true })
    } else lines.push({ key: 'none', text: absent() ?? (d?.login ? 'Entró a la app, pero no digitó' : 'No digitó'), sub: '' })
    if (d?.alerts)
      lines.push({
        key: 'alert',
        text: `Consultó cédulas más rápido de lo normal (${d.alerts === 1 ? '1 vez' : `${n(d.alerts)} veces`})`,
        sub: '',
        tone: 'bad',
      })
    blocks.push({ key: 'd', role: 'digitizer', who: `${first} · lo que digitó`, initials, lines })
  }
  if (kind.verifies) {
    const lines = (d?.byCoordinator ?? []).map((c) => {
      const bits = [`${n(c.approved)} ${c.approved === 1 ? 'aprobado' : 'aprobados'}`]
      if (c.notIn) bits.push(`${n(c.notIn)} no ${c.notIn === 1 ? 'entra' : 'entran'}`)
      if (c.returned) bits.push(`${n(c.returned)} ${c.returned === 1 ? 'devuelto' : 'devueltos'}`)
      // De otra campaña antes de integrarla: con su lista («Ver los N»)
      if (c.campaign)
        return {
          key: `v-${c.cedula}`,
          text: `De la campaña ${c.name}: ${bits.join(' · ')}`,
          sub: '',
          list: `campaign:${c.sourceId}`,
          count: c.approved + c.notIn + c.returned,
        }
      return { key: `v-${c.cedula}`, text: `De ${titleCaseName(c.name)}: ${bits.join(' · ')}`, sub: '' }
    })
    if (lines.length === 0) {
      const text = kind.types
        ? 'No verificó nada este día'
        : (absent() ?? (d?.login ? 'Entró a la app, pero no verificó nada' : 'No verificó nada este día'))
      lines.push({ key: 'none', text, sub: '' })
    }
    blocks.push({ key: 'v', role: 'verifier', who: `${first} · lo que verificó`, initials, lines })
  }
  if (showAdmin) {
    blocks.push({
      key: 'a',
      role: 'admin',
      who: 'El admin',
      lines: [
        d?.integrated || d?.crossed
          ? {
              key: 'integrated',
              text: `Integró sus planillas: ${n(d.integrated)} en la base`,
              sub: d.crossed ? `${n(d.crossed)} ${d.crossed === 1 ? 'cruce' : 'cruces'}` : '',
            }
          : { key: 'none', text: `No integró planillas de ${first} este día`, sub: '' },
      ],
    })
  }
  return { title: `${weekday} ${k} de ${MONTH_NAMES[m - 1]}${day === data.today ? ' · hoy' : ''}${inPlazo ? '' : ' · sin plazo'}`, blocks }
}
