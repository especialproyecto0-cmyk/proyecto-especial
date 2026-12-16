import { shortDate } from './personPhotos.js'
import { titleCaseName } from './homeSummary.js'
import { REMOVAL_REASON_OPTIONS } from './removalReasons.js'

// Validación › Afiliados eliminados (punto 77; antes «Volvieron a entrar», ADR 0008): los afiliados que se
// eliminaron uno por uno, en tres pestañas. Ver backend affiliate-removals.rules.ts.

export const REMOVED_PAGE = 30

export const REMOVED_TABS = [
  { id: 'revisar', label: 'Por revisar' },
  { id: 'volvieron', label: 'Volvieron a entrar' },
  { id: 'siguen', label: 'Siguen eliminados' },
]

export const TAB_HELP = {
  revisar: 'Entraron directo a la base sin que nadie los viera (un digitador en modo directo). Decide con «Dejarlo» o «Eliminar otra vez».',
  volvieron:
    'Están otra vez en la base, por cualquier camino: digitado directo, planilla, verificado, o tu Excel o a mano. Marca varios para eliminarlos otra vez.',
  siguen: 'Se eliminaron y no han vuelto. Si alguien los vuelve a digitar, te sale el aviso al verificar o al integrar.',
}

// Mismos valores que el servidor (affiliate-removals.rules.ts)
export const SOURCE_OPTIONS = [
  { value: 'pedagogia', label: 'Pedagogía de Afiliados' },
  { value: 'ficha', label: 'Su ficha' },
  { value: 'lista', label: 'Lista de cédulas' },
  { value: 'otra_vez', label: 'Eliminado otra vez' },
]
export const HOW_OPTIONS = [
  { value: 'directo', label: 'Digitado directo' },
  { value: 'planilla', label: 'Planilla integrada' },
  { value: 'coordinador', label: 'Verificado e integrado' },
  { value: 'excel', label: 'Excel del Admin' },
  { value: 'manual', label: 'A mano por el Admin' },
  { value: 'libreta', label: 'Desde la libreta del Visor' },
  { value: 'lider', label: 'Registrado como líder' },
]
export const REASON_FILTER_OPTIONS = [...REMOVAL_REASON_OPTIONS, { value: 'none', label: 'Sin motivo' }]

export const EMPTY_FILTERS = { reason: '', source: '', how: '', coordinator: '', from: '', to: '' }

// Lo que se pide al servidor: la pestaña, la búsqueda y los filtros que tienen algo
export function removedParams(tab, filters = EMPTY_FILTERS, search = '') {
  const params = { tab }
  if (search.trim()) params.search = search.trim()
  for (const [key, value] of Object.entries(filters)) {
    if (!value) continue
    if (key === 'how' && tab === 'siguen') continue
    params[key] = value
  }
  return params
}

// Cuántos filtros hay puestos (el botón «Filtros · 2» en el celular)
export const activeFilters = (tab, filters) => Object.keys(removedParams(tab, filters)).length - 1

// Al abrir: si hay algo por revisar, esa pestaña
export const defaultTab = (pending) => (pending > 0 ? 'revisar' : 'volvieron')

export const personName = (r) => titleCaseName(r.name) || `CC ${r.cedula}`

// «20 nov 2026 · Pedagogía de Afiliados (Ronda 1)»
export const removedWhen = (r) => [shortDate(r.removedAt), r.where].filter(Boolean).join(' · ')

// «No vive aquí · lo marcó Ana Torres»
export const removedWhy = (r) =>
  [r.why, r.who ? r.who.replace(/(lo (?:marcó|eliminó) )(.+)$/, (_, a, b) => a + titleCaseName(b)) : null].filter(Boolean).join(' · ')

// «26 nov 2026 · lo metió Carla Ruiz» / «Era del líder Jorge Pérez»
export function afterText(r, tab) {
  if (tab === 'siguen') return r.leaderName ? `Era del líder ${titleCaseName(r.leaderName)}` : 'Se eliminó sin líder'
  const by = r.returnedByName ? `lo metió ${titleCaseName(r.returnedByName)}` : null
  return [r.returnedAt ? shortDate(r.returnedAt) : null, by].filter(Boolean).join(' · ')
}

// Dónde está ahora (volvió) o con quién estaba (sigue afuera)
export function nowText(r, tab) {
  if (tab === 'siguen') return r.coordinatorName ? `Su coordinador era ${titleCaseName(r.coordinatorName)}` : ''
  const leader = r.nowLeaderName ? `Ahora con el líder ${titleCaseName(r.nowLeaderName)}` : ''
  const coordinator = r.nowCoordinatorName ? `coordinador ${titleCaseName(r.nowCoordinatorName)}` : ''
  return [leader, coordinator].filter(Boolean).join(' · ')
}

// La etiqueta de la fila: cómo volvió, si lo dejó el Admin, o que sigue afuera
export function rowChip(r, tab) {
  if (tab === 'siguen') return { text: 'Afuera', tone: 'muted' }
  if (r.pending) return { text: r.howText ?? 'Digitado directo', tone: 'warn' }
  if (r.kept) return { text: `${r.howText ?? 'Digitado directo'} · lo dejaste`, tone: 'info' }
  return { text: r.howText ?? 'Volvió a entrar', tone: 'info' }
}

// «⬇ Excel»: el nombre del archivo, como el del servidor
export function excelFileName(tab, now = new Date()) {
  const slug = { revisar: 'por-revisar', volvieron: 'volvieron', siguen: 'siguen' }[tab] ?? tab
  return `afiliados-eliminados_${slug}_${now.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}.xlsx`
}

// La ventana de «Eliminar otra vez»: los primeros nombres y cuántos más
export function namesPreview(rows, max = 6) {
  const names = rows.slice(0, max).map(personName)
  const more = rows.length - names.length
  return more > 0 ? `${names.join(', ')} y ${more.toLocaleString('es-CO')} más` : names.join(', ')
}

// La ficha: lo que pasó con esa cédula (lo más nuevo primero). Debajo de «Se eliminó antes como
// afiliado», sin repetirlo: «El 3 nov 2026 · Pedagogía de Afiliados (Ronda 1): …»
export function historyLine(h) {
  const text = String(h.text ?? '').replace(/^Ya se eliminó como afiliado el /, 'El ')
  if (!h.returnedAt) return text
  const how = h.returnedVia === 'admin' ? 'la volvió a subir' : 'la volvió a digitar'
  const who = h.returnedByName ? ` (${how} ${titleCaseName(h.returnedByName)})` : ''
  return `${text} · volvió a entrar el ${shortDate(h.returnedAt)}${who}`
}
