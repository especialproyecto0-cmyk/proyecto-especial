import api from '../api/axios.js'
import { DRAFT_STATES } from './coordinatorDigit.js'
import { TYPED_STATES } from './digitizerActivity.js'

// El «Historial» y «Descargar» de la actividad de un coordinador o de un digitador (ver
// pages/ActivityHistory.jsx, pages/ActivityDownload.jsx y backend digitizers/activity-history.ts).

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// Los botones de «Cómo va» del coordinador (con cuántos hay de cada uno)
export const COORD_HISTORY_CHIPS = [
  ['', 'Todos'],
  ['to-verify', 'Por verificar'],
  ['returned', 'Por corregir'],
  ['verified', 'Verificados'],
  ['in-base', 'Entraron'],
  ['not-in', 'No entraron'],
]

// Los del digitador: qué hizo
export const DIGITIZER_HISTORY_CHIPS = [
  ['', 'Todo'],
  ['typed', 'Lo que digitó'],
  ['verified', 'Lo que verificó'],
]

export const WHAT_LABELS = {
  affiliate: 'Digitó un afiliado',
  leader: 'Digitó un líder',
  coordinator: 'Digitó un coordinador',
  'coordinator-draft': 'Verificó lo de un coordinador',
  campaign: 'Verificó de otra campaña',
}

const VERIFIED_STATES = {
  approved: { label: '✓ Aprobó', className: 'bg-green-50 text-green-800' },
  rejected: { label: '✗ No entra', className: 'bg-red-50 text-red-800' },
  returned: { label: '↩ Devolvió', className: 'bg-amber-50 text-amber-900' },
}

// El estado de una fila del historial, con su texto y su color
export function historyState(mode, row) {
  if (mode === 'coordinator') return DRAFT_STATES[row.state] ?? DRAFT_STATES.reviewed
  if (row.kind === 'verified') return VERIFIED_STATES[row.state] ?? VERIFIED_STATES.approved
  return TYPED_STATES[row.state] ?? TYPED_STATES['in-base']
}

// Los chips con su número: «Por verificar · 78»
export function chipsWithCounts(chips, counts) {
  return chips.map(([id, label]) => [id, `${label} · ${n(counts?.[id || 'all'] ?? 0)}`])
}

// Lo que se manda al servidor (sin lo vacío)
export function historyParams(filters, offset = 0) {
  const out = {}
  for (const [k, v] of Object.entries(filters)) if (v) out[k] = v
  if (offset) out.offset = offset
  return out
}

// "1–50 de 1.284"
export function pageText(offset, count, total) {
  if (!total) return 'Nada con esos filtros'
  return `${n(offset + 1)}–${n(offset + count)} de ${n(total)}`
}

const dayFmt = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' })
const timeFmt = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' })
// "5 nov · 3:42 p. m."
export function whenShort(value) {
  if (!value) return '—'
  const d = new Date(value)
  return `${dayFmt.format(d).replace('.', '')} · ${timeFmt.format(d)}`
}

// ---- Descargar ----

// Las fechas escogidas: { from, to } (null = sin límite). period: 'all' | id de un plazo | 'range'
export function rangeOf(period, plazos, from, to) {
  if (period === 'all') return { from: null, to: null }
  if (period === 'range') {
    const a = from || null
    const b = to || null
    return a && b && a > b ? { from: b, to: a } : { from: a, to: b }
  }
  const p = plazos.find((x) => String(x.id) === String(period))
  return p ? { from: p.from, to: p.to ?? null } : { from: null, to: null }
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
// "2026-10-14" → "14 oct 2026"
export function isoDayShort(day) {
  if (!day) return ''
  const [y, m, d] = day.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

// "Del 1 oct 2026 al 5 nov 2026" · "Todo"
export function rangeText({ from, to }, firstDay, today) {
  if (!from && !to) return firstDay ? `Todo: del ${isoDayShort(firstDay)} al ${isoDayShort(today)}` : 'Todo'
  return `Del ${isoDayShort(from ?? firstDay)} al ${isoDayShort(to ?? today)}`
}

export const inRange = (day, { from, to }) => (!from || day >= from) && (!to || day <= to)

// El Excel lo arma el servidor; aquí solo se baja, con el nombre que se le da aquí (activityFileName)
export async function downloadActivityExcel(base, range, fallbackName) {
  const res = await api.get(`${base}/export.xlsx`, { params: historyParams(range), responseType: 'blob' })
  const url = URL.createObjectURL(res.data)
  const link = document.createElement('a')
  link.href = url
  link.download = fallbackName
  link.click()
  URL.revokeObjectURL(url)
}

// "actividad-carlos-ruiz.pdf"
export function pdfName(name) {
  const slug =
    String(name ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'actividad'
  return `actividad-${slug}.pdf`
}

// "actividad-carlos-ruiz-2026-10-01-a-2026-11-05.xlsx" (el navegador no deja leer el nombre que manda
// el servidor, por eso se arma aquí, igual que allá)
export function activityFileName(name, ext, range = {}) {
  const base = pdfName(name).replace(/\.pdf$/, '')
  const when = range.from || range.to ? `-${range.from ?? 'inicio'}-a-${range.to ?? 'hoy'}` : ''
  return `${base}${when}.${ext}`
}

// El resumen del PDF: totales y la tabla día por día, de las fechas escogidas
export function coordinatorSummary(data, range) {
  const days = data.days.filter((d) => d.typed || d.approved || d.notIn || d.returned || d.integrated).filter((d) => inRange(d.day, range))
  const sum = (k) => days.reduce((s, d) => s + (d[k] ?? 0), 0)
  return {
    tiles: [
      ['días digitó', n(days.filter((d) => d.typed > 0).length)],
      ['enviados', n(sum('typed'))],
      ['aprobados', n(sum('approved'))],
      ['no entraron', n(sum('notIn'))],
      ['devueltos', n(sum('returned'))],
      ['ya en la base', n(sum('integrated'))],
    ],
    head: ['Día', 'Digitó', 'Él', 'Ayudantes', 'Líderes', 'Aprob.', 'No entr.', 'Devuel.', 'A la base'],
    body: days.map((d) => {
      const helpers = (d.helpers ?? []).reduce((s, h) => s + h.typed, 0)
      // Los líderes que digitan su propia gente (punto 91)
      const leaders = (d.leaders ?? []).reduce((s, h) => s + h.typed, 0)
      return [
        isoDayShort(d.day),
        n(d.typed),
        n(d.typed - helpers - leaders),
        n(helpers),
        n(leaders),
        n(d.approved),
        n(d.notIn),
        n(d.returned),
        n(d.integrated),
      ]
    }),
  }
}

export function digitizerSummary(data, range) {
  const days = data.days
    .filter((d) => d.typed || d.approved || d.notIn || d.returned || d.inBase || d.integrated)
    .filter((d) => inRange(d.day, range))
  const sum = (k) => days.reduce((s, d) => s + (d[k] ?? 0), 0)
  return {
    tiles: [
      ['días digitó', n(days.filter((d) => d.typed > 0).length)],
      ['digitó', n(sum('typed'))],
      ['en la base', n(sum('inBase'))],
      ['verificó: aprobó', n(sum('approved'))],
      ['no entra', n(sum('notIn'))],
      ['devolvió', n(sum('returned'))],
    ],
    head: ['Día', 'Digitó', 'Afiliados', 'Líderes', 'Coord.', 'En la base', 'Aprobó', 'No entra', 'Devolvió'],
    body: days.map((d) => [
      isoDayShort(d.day),
      n(d.typed),
      n(d.affiliates),
      n(d.leaders),
      n(d.coordinators),
      n(d.inBase),
      n(d.approved),
      n(d.notIn),
      n(d.returned),
    ]),
  }
}

// Los plazos que tocan esas fechas
export function plazoRows(plazos, range, today) {
  return plazos
    .filter((p) => (!range.to || p.from <= range.to) && (!range.from || !p.to || p.to >= range.from))
    .map((p) => [`${isoDayShort(p.from)} – ${p.to ? isoDayShort(p.to) : isoDayShort(today)}`, p.open ? 'Abierto' : 'Cerrado'])
}
