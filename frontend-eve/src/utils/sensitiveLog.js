import api from '../api/axios.js'
import { canonical } from './exportOptions.js'
import { sheetColumns } from './exportPreview.js'
import { deviceTitle } from './openSessions.js'
import { parseHash, screenFromPath } from './hashRoute.js'
import { navLabel } from './navigation.js'

// «Historial» de lo delicado (docs/contexto.md, punto 11; backend sensitive-log): quién descargó,
// borró, pasó o cambió permisos, cuándo y desde qué equipo. Aquí, lo que usan las pantallas y lo que
// la vista previa le avisa al servidor al descargar, imprimir o compartir (solo cuántas filas y qué
// columnas: nunca los datos).

// ---- Lo que avisa la vista previa (pages/ExportPreview.jsx) ----

export function exportColumns(preview, built, options) {
  if (built?.sheets?.length) return sheetColumns(built.sheets.flatMap((s) => s.rows.slice(0, 50))).filter((c) => String(c).trim())
  const hidden = options?.columns?.hidden ?? []
  return (preview?.columns ?? []).filter((c) => !hidden.includes(canonical(c)))
}

export function exportRowCount(preview, built) {
  if (built?.sheets) return built.sheets.reduce((s, sh) => s + sh.rows.length, 0)
  if (typeof built?.partial?.total === 'number') return built.partial.total
  return typeof preview?.rowCount === 'number' ? preview.rowCount : null
}

// action: 'descargar' | 'imprimir' | 'compartir'
export function exportPayload({ preview, built, options, action, screen = null }) {
  if (!preview?.filename || preview.kind === 'empty') return null
  return {
    fileName: preview.filename,
    format: preview.kind === 'pdf' ? 'pdf' : 'excel',
    action,
    rows: exportRowCount(preview, built),
    columns: exportColumns(preview, built, options).slice(0, 80),
    screen,
  }
}

// "Informes", "Mapa de planeación": la pantalla donde se está (si es una del menú)
export function currentScreen() {
  try {
    return navLabel(screenFromPath(parseHash(window.location.hash).path).item)
  } catch {
    return null
  }
}

// El usuario que está en la app (para decir «Tú» en lo suyo)
export const currentUsername = () => storedUser()?.username ?? null

function storedUser() {
  try {
    return JSON.parse(localStorage.getItem('user') || 'null')
  } catch {
    return null
  }
}

// Sin esperar respuesta: la descarga nunca se frena por esto. El Super Admin en su panel no es de
// ninguna campaña (lo suyo de soporte sí va, entra como el Admin).
export function reportExport(payload) {
  if (!payload) return
  const user = storedUser()
  if (!user || (user.role === 'superadmin' && !user.impersonatedBy)) return
  api.post('/history/exports', payload).catch(() => {})
}

// ---- La pantalla ----

export const KIND = {
  descarga: { label: 'Descarga', badge: 'bg-blue-50 text-blue-800' },
  borrado: { label: 'Borrado', badge: 'bg-red-50 text-red-800' },
  traspaso: { label: 'Traspaso', badge: 'bg-amber-50 text-amber-900' },
  cuenta: { label: 'Cuenta o permiso', badge: 'bg-violet-50 text-violet-800' },
  config: { label: 'Configuración', badge: 'bg-gray-100 text-gray-800' },
  soporte: { label: 'Soporte', badge: 'bg-teal-50 text-teal-800' },
}

export const ADMIN_FILTERS = [
  ['', 'Todo'],
  ['descarga', 'Descargas'],
  ['borrado', 'Borrados'],
  ['traspaso', 'Traspasos'],
  ['cuenta', 'Cuentas y permisos'],
  ['config', 'Configuración'],
]
export const PLATFORM_FILTERS = [...ADMIN_FILTERS, ['soporte', 'Soporte']]

export const RANGES = [
  ['7', 'Últimos 7 días'],
  ['30', 'Últimos 30 días'],
  ['month', 'Este mes'],
  ['all', 'Desde el principio'],
  ['custom', 'Escoger fechas…'],
]

const ROLE = {
  admin: 'Admin',
  supervisor: 'Supervisor',
  viewer: 'Visor',
  coordinator: 'Coordinador',
  leader: 'Líder',
  reviewer: 'Revisor de fotos',
  pedagogo: 'Pedagogo de Líderes',
  pedagogo_afiliados: 'Pedagogo de Afiliados',
  llamador: 'Llamador',
  digitador: 'Digitador',
  ayudante: 'Ayudante',
  encargado_punto: 'Encargado de punto',
  superadmin: 'Super Admin',
}
export const roleText = (role) => (role ? (ROLE[role] ?? role) : '')

const TZ = 'America/Bogota'
const dayKey = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
export const colombiaToday = (now = new Date()) => dayKey(now)

const addDays = (day, n) => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// El rango de fechas (en Colombia) de cada opción de «Fechas»
export function rangeDays(range, now = new Date(), custom = {}) {
  const today = colombiaToday(now)
  if (range === '7') return { from: addDays(today, -6), to: today }
  if (range === '30') return { from: addDays(today, -29), to: today }
  if (range === 'month') return { from: `${today.slice(0, 8)}01`, to: today }
  if (range === 'custom') return { from: custom.from || null, to: custom.to || null }
  return { from: null, to: null }
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1)

// "Hoy · sábado 14 de noviembre", "Ayer · viernes 13 de noviembre", "Miércoles 11 de noviembre"
export function dayHeading(day, now = new Date()) {
  const today = colombiaToday(now)
  const d = new Date(`${day}T12:00:00Z`)
  const base = `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}${day.slice(0, 4) !== today.slice(0, 4) ? ` de ${day.slice(0, 4)}` : ''}`
  if (day === today) return `Hoy · ${base}`
  if (day === addDays(today, -1)) return `Ayer · ${base}`
  return capital(base)
}

// "10:42 a. m."
export function timeText(iso) {
  const d = new Date(iso)
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d)
  const get = (type) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('hour')}:${get('minute')}\u00a0${get('dayPeriod').toLowerCase() === 'am' ? 'a.\u00a0m.' : 'p.\u00a0m.'}`
}

// "Hoy, sábado 14 de noviembre, a las 10:42 a. m."
export function whenText(iso, now = new Date()) {
  const heading = dayHeading(dayKey(new Date(iso)), now).replace(' · ', ', ')
  return `${heading}, a las ${timeText(iso)}`
}

export function groupByDay(entries, now = new Date()) {
  const groups = []
  for (const e of entries) {
    const key = dayKey(new Date(e.at))
    let g = groups[groups.length - 1]
    if (!g || g.key !== key) {
      g = { key, label: dayHeading(key, now), entries: [] }
      groups.push(g)
    }
    g.entries.push(e)
  }
  return groups
}

// "Computador con Windows · Chrome"
export function deviceLine(d) {
  if (!d?.device) return ''
  const title = deviceTitle(d)
  return d.browser ? `${title} · ${d.browser}` : title
}

// Las marcas que avisan algo (celular, dirección, claves) van en naranja
export const warnTag = (tag) => /^Con (celular|dirección|claves)/.test(tag)

const n = (v) => (v ?? 0).toLocaleString('es-CO')

// Lo de arriba (últimos 7 días)
export function adminTiles(summary) {
  const s = (k) => summary?.[k] ?? { count: 0, contact: 0, people: 0 }
  return [
    {
      kind: 'descarga',
      label: 'Descargas e impresiones',
      value: s('descarga').count,
      sub: s('descarga').contact ? `${n(s('descarga').contact)} con celular o dirección` : 'Ninguna con celular ni dirección',
    },
    {
      kind: 'borrado',
      label: 'Borrados',
      value: s('borrado').count,
      sub: s('borrado').people ? `${n(s('borrado').people)} registros` : 'Nada borrado',
    },
    { kind: 'cuenta', label: 'Cuentas y permisos', value: s('cuenta').count, sub: 'Cuentas, claves y permisos' },
    { kind: 'traspaso', label: 'Traspasos', value: s('traspaso').count, sub: 'A otro líder, coordinador o digitador' },
  ]
}

export function platformTiles(summary) {
  const s = (k) => summary?.[k] ?? { count: 0, big: 0, bigCampaigns: 0, people: 0, campaigns: 0 }
  const plural = (v, one, many) => `${n(v)} ${v === 1 ? one : many}`
  return [
    {
      kind: 'descarga',
      label: 'Descargas grandes con celular o dirección',
      value: s('descarga').big,
      sub: s('descarga').big ? `En ${plural(s('descarga').bigCampaigns, 'campaña', 'campañas')}` : 'Ninguna de más de 1.000 personas',
    },
    {
      kind: 'borrado',
      label: 'Borrados',
      value: s('borrado').count,
      sub: s('borrado').people ? `${n(s('borrado').people)} registros` : 'Nada borrado',
    },
    {
      kind: 'cuenta',
      label: 'Cuentas y permisos',
      value: s('cuenta').count,
      sub: s('cuenta').count ? `En ${plural(s('cuenta').campaigns, 'campaña', 'campañas')}` : '—',
    },
    { kind: 'soporte', label: 'Entradas de soporte', value: s('soporte').count, sub: 'Solo las ve el Super Admin: el Admin no' },
  ]
}

// Los filtros, como los pide el servidor
export function historyParams({ kind = '', who = '', range = '7', custom = {}, q = '', campaignId = '', big = false }, now = new Date()) {
  const { from, to } = rangeDays(range, now, custom)
  const params = {}
  if (kind) params.kind = kind
  if (who) params.who = who
  if (from) params.from = from
  if (to) params.to = to
  if (q.trim()) params.q = q.trim()
  if (campaignId) params.campaignId = campaignId
  if (big) params.big = 'true'
  return params
}

export function resultText(count, more, rangeLabel) {
  const what = count === 1 ? '1 acción' : `${n(count)}${more ? '+' : ''} acciones`
  return `${what} · ${rangeLabel.toLowerCase()}`
}

// ---- El aviso de descargas grandes (Inicio del Admin) ----

// "Laura Gómez descargó 12.430 personas con celular y dirección"
export function alertHeadline(e) {
  const verb = (e.title ?? '').split(' ')[0]?.toLowerCase() || 'descargó'
  const contact = e.hasPhone && e.hasAddress ? 'con celular y dirección' : e.hasPhone ? 'con celular' : 'con dirección'
  return `${e.actorName ?? e.actorUsername ?? 'Alguien'} ${verb} ${n(e.people)} personas ${contact}`
}

// "Hoy, sábado 14 de noviembre, a las 10:42 a. m. · «General de Afiliados» en Excel · Computador con Windows · Chrome"
export function alertDetail(e, now = new Date()) {
  const what = (e.title ?? '').replace(/^\S+\s+/, '')
  return [whenText(e.at, now), what, deviceLine(e.device)].filter(Boolean).join(' · ')
}
