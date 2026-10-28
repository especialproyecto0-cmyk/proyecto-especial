import { foldText } from './affiliateSearch.js'

// Digitar sin internet (ver OfflineExcelPanel y backend-eve/src/digitizers/
// digitizer-excel.rules.ts): las columnas de la plantilla, cómo se escribe
// cada líder en su lista y los textos de la revisión y de la subida.

// Las columnas, con los nombres de la carga masiva (el servidor las lee así)
export const TEMPLATE_COLUMNS = [
  { key: 'LIDER', field: 'leader', width: 42 },
  { key: 'CEDULA', field: 'cedula', width: 14 },
  { key: 'NOMBRES', field: 'firstName', width: 22 },
  { key: 'APELLIDOS', field: 'lastName', width: 22 },
  { key: 'TELCELU', field: 'phone', width: 14 },
  { key: 'DIRECCION', field: 'address', width: 30 },
  { key: 'BARRIO', field: 'neighborhood', width: 24 },
  { key: 'CIUDAD', field: 'municipality', width: 20 },
]

// Filas listas para digitar en la plantilla (con sus listas y reglas)
export const TEMPLATE_ROWS = 2000

// Las mismas que manda el servidor por cada envío al subir
export const IMPORT_CHUNK = 100

// Cómo sale cada líder en la lista desplegable: «ADRIANA RAMOS — 1045678»
// (el servidor toma la cédula del final)
export const leaderOption = (leader) => `${leader.name || 'SIN NOMBRE'} — ${leader.cedula}`

// «plantilla-sin-internet-ana-torres.xlsx»
export function templateFileName(name, errors = false) {
  const slug = foldText(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `${errors ? 'corregir' : 'plantilla-sin-internet'}${slug ? `-${slug}` : ''}.xlsx`
}

const n = (value) => Number(value ?? 0).toLocaleString('es-CO')
const plural = (count, one, many) => `${n(count)} ${count === 1 ? one : many}`

// Lo que dice cada tipo en la revisión (antes de subir)
export const CHECK_KINDS = {
  new: { label: 'Nuevos', tone: 'ok' },
  cross: { label: 'Cruces', tone: 'warn' },
  same: { label: 'Ya estaban', tone: 'muted' },
  error: { label: 'Con error', tone: 'bad' },
}

// Cuántas se mandan al dar «Subir»: las nuevas y los cruces (así quedan anotados)
export const toUploadCount = (counts) => (counts?.new ?? 0) + (counts?.cross ?? 0)

// El botón: «Subir 45 (y anotar 2 cruces)»
export function uploadLabel(counts, inSheets) {
  const fresh = counts?.new ?? 0
  const crosses = counts?.cross ?? 0
  const verb = inSheets ? 'Pasar a mi planilla' : 'Subir'
  if (fresh && crosses) return `${verb} ${n(fresh)} y anotar ${plural(crosses, 'cruce', 'cruces')}`
  if (fresh) return `${verb} ${n(fresh)}`
  if (crosses) return `Anotar ${plural(crosses, 'cruce', 'cruces')}`
  return 'Nada para subir'
}

// Partir las filas para mandarlas de a pocas
export function chunks(rows, size = IMPORT_CHUNK) {
  const out = []
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size))
  return out
}

// Al terminar de subir: «Entraron 45 · 2 cruces anotados · 1 con error»
export function importSummary(results, inSheets) {
  const count = (kind) => results.filter((r) => r.kind === kind).length
  const parts = []
  const created = count('created') + count('pending')
  if (created) parts.push(inSheets ? `${plural(created, 'quedó', 'quedaron')} en la planilla` : `${created === 1 ? 'Entró' : 'Entraron'} ${n(created)}`)
  if (count('cross')) parts.push(`${plural(count('cross'), 'cruce anotado', 'cruces anotados')}`)
  if (count('same')) parts.push(`${n(count('same'))} ya ${count('same') === 1 ? 'estaba' : 'estaban'}`)
  if (count('error')) parts.push(`${n(count('error'))} con error`)
  return parts.join(' · ') || 'No había nada para subir'
}
