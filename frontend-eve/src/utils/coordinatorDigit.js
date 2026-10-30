// Coordinadores que digitan los afiliados de sus líderes y su verificación
// (ver backend-eve/src/digitizers/coordinator-digit.service.ts). Lo que no
// depende de la pantalla, para probarlo aparte.

const plural = (n, one, many) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`

// "15 nov" y "15 nov 2026", en Colombia (a mano: cada navegador abrevia distinto)
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const parts = (iso) => {
  const day = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
  return { d: Number(day.slice(8, 10)), m: MONTHS[Number(day.slice(5, 7)) - 1], y: day.slice(0, 4) }
}
export const shortDay = (iso) => (iso ? `${parts(iso).d} ${parts(iso).m}` : '')
export const longDay = (iso) => (iso ? `${parts(iso).d} ${parts(iso).m} ${parts(iso).y}` : '')

// "2026-11-30" → el último minuto de ese día en Colombia; y al revés, para el campo de fecha
export const endOfDay = (date) => (date ? `${date}T23:59:59-05:00` : null)
export const dayOf = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }) : '')

// Si puede digitar hoy: 'off', 'open' o 'closed' (igual que el servidor)
export function digitState(row, now = new Date()) {
  if (!row?.digitEnabled) return 'off'
  if (row.digitUntil && new Date(row.digitUntil).getTime() <= now.getTime()) return 'closed'
  return 'open'
}

// Lo que dice la columna «Digitar» de un coordinador
export function digitText(row, now = new Date()) {
  const state = digitState(row, now)
  if (state === 'off') return 'Apagado'
  if (state === 'closed') return `Se cerró el ${shortDay(row.digitUntil)}`
  return row.digitUntil ? `Hasta el ${shortDay(row.digitUntil)}` : 'Sin fecha límite'
}

// Sin verificador: no tiene, o el que tenía ya no tiene el permiso
export const lacksVerifier = (row) => !row.verifier || !row.verifierName

// Los filtros de la pestaña «Coordinadores»
export const ACCESS_FILTERS = [
  ['all', 'Todos'],
  ['digit', 'Digitando'],
  ['noVerifier', 'Sin verificador'],
  ['notInHidden', '«No entraron» que aún no ven'],
]

export function matchesAccessFilter(row, filter, now = new Date()) {
  if (filter === 'digit') return digitState(row, now) === 'open'
  if (filter === 'noVerifier') return digitState(row, now) !== 'off' && lacksVerifier(row)
  if (filter === 'notInHidden') return row.notIn > 0 && !row.showRejected
  return true
}

const fold = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

export function filterAccess(rows, filter, query, now = new Date()) {
  const q = fold(query).trim()
  const digits = q.replace(/[\s.]/g, '')
  return rows.filter(
    (r) =>
      matchesAccessFilter(r, filter, now) &&
      (!q || fold(`${r.name} ${r.groupName ?? ''}`).includes(q) || (/^\d+$/.test(digits) && r.cedula.includes(digits))),
  )
}

export function accessCounts(rows, now = new Date()) {
  return Object.fromEntries(ACCESS_FILTERS.map(([id]) => [id, rows.filter((r) => matchesAccessFilter(r, id, now)).length]))
}

// El aviso de arriba: coordinadores digitando sin verificador y lo que tienen esperando
export function noVerifierWarning(rows, now = new Date()) {
  const lacking = rows.filter((r) => matchesAccessFilter(r, 'noVerifier', now))
  if (lacking.length === 0) return null
  const waiting = lacking.reduce((sum, r) => sum + (r.toVerify ?? 0), 0)
  return {
    title: `${plural(lacking.length, 'coordinador digita', 'coordinadores digitan')} sin verificador`,
    text: waiting
      ? `${plural(waiting, 'registro está esperando', 'registros están esperando')}: nadie los puede verificar hasta que les asignes uno.`
      : 'Lo que digiten se queda esperando hasta que les asignes uno.',
  }
}

// En la lista de verificadores: con cuánto va cada uno, para repartir parejo
export function verifierLoadText(v) {
  if (!v.coordinators) return 'sin coordinadores'
  return `${plural(v.coordinators, 'coordinador', 'coordinadores')} · ${plural(v.toVerify, 'por verificar', 'por verificar')}`
}

// La tarjeta del digitador en «Equipo»: «Verifica: 2 coordinadores (Sonalis Pérez y Juan Ríos)»
export function verifyingText(verifying) {
  const list = verifying?.coordinators ?? []
  if (list.length === 0) return 'Todavía no tiene coordinadores: asígnaselos en la pestaña «Coordinadores».'
  const names = list.slice(0, 3).map((c) => c.name)
  const rest = list.length - names.length
  const shown =
    rest > 0
      ? `${names.join(', ')} y ${plural(rest, 'más', 'más')}`
      : names.length > 1
        ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`
        : names[0]
  return `${plural(list.length, 'coordinador', 'coordinadores')} (${shown})`
}

// ---- El coordinador ----

// Al escribir la cédula (el servidor no dice de quién es ni con qué líder está)
export function coordinatorNotice(result) {
  if (!result) return null
  if (result.status === 'invalid') return { tone: 'bad', title: result.message }
  if (result.status === 'same')
    return { tone: 'warn', title: 'Ya está en la base con este líder', text: 'No hace falta digitarla otra vez.' }
  if (result.status === 'other')
    return { tone: 'bad', title: 'Ya está con otro líder', text: 'No se puede digitar aquí: se queda con quien la tenía primero.' }
  if (result.status === 'pending-same')
    return result.mine
      ? { tone: 'warn', title: 'Ya la digitaste para este líder', text: 'Si hay que cambiar algo, búscala abajo y dale «Corregir».' }
      : { tone: 'bad', title: 'Ya la digitaron para este líder', text: 'Ya está esperando su revisión: no se repite.' }
  if (result.status === 'new') {
    if (result.before)
      return {
        tone: 'warn',
        title: `La vez pasada no entró: ${result.before.reason}`,
        text: 'Revisa bien la cédula y los nombres antes de guardarla otra vez.',
      }
    if (result.inBase)
      return {
        tone: 'warn',
        title: 'Ya está en la base',
        text: 'Sus nombres y datos no cambian: lo que escribas solo llena lo que le falte.',
      }
  }
  return null
}

// Cómo le sale cada registro suyo
export const DRAFT_STATES = {
  'to-verify': { label: 'Por verificar', className: 'bg-field text-ink-2' },
  reviewed: { label: 'Revisado', className: 'bg-field text-ink-2' },
  verified: { label: '✓ Verificado', className: 'bg-green-50 text-green-800' },
  'in-base': { label: '✓ Entró', className: 'bg-green-50 text-green-800' },
  'not-in': { label: '✗ No entró', className: 'bg-red-50 text-red-800' },
}

// ---- El verificador ----

export const DECISIONS = {
  ok: { label: '✓ Correcto', done: 'Correcto: entra' },
  unlisted: { label: '⚠ No aparece en ningún sistema', done: 'Entra, para verificar después' },
  rejected: { label: '✗ No entra', done: 'No entra' },
}

export const REJECT_OPTIONS = [
  ['name_mismatch', 'La cédula no coincide con el nombre'],
  ['bad_cedula', 'Cédula no existe o mal escrita'],
  ['duplicate', 'Repetido'],
  ['other', 'Otro (escribe el motivo)'],
]

// «2.º intento · antes: La cédula no coincide con el nombre (3 nov)»
export function attemptText(record) {
  if (!record?.before?.length) return null
  const last = record.before[0]
  return `${record.attempt}.º intento · antes: ${last.reason}${last.at ? ` (${shortDay(last.at)})` : ''}`
}

// ---- El Admin ----

// El Excel de «No entraron»
export const NOT_IN_COLUMNS = [
  'COORDINADOR',
  'CEDULA COORDINADOR',
  'LIDER',
  'CEDULA LIDER',
  'CEDULA',
  'NOMBRE',
  'MOTIVO',
  'VERIFICO',
  'DIGITADO',
  'DECIDIDO',
]

export function notInExcelRows(rows) {
  return rows.map((r) => ({
    COORDINADOR: r.coordinatorName,
    'CEDULA COORDINADOR': r.coordinatorCedula,
    LIDER: r.leaderName,
    'CEDULA LIDER': r.leaderCedula,
    CEDULA: r.cedula,
    NOMBRE: r.name,
    MOTIVO: r.reason ?? '',
    VERIFICO: r.verifiedByName ?? '',
    DIGITADO: longDay(r.registeredAt),
    DECIDIDO: longDay(r.decidedAt),
  }))
}

export async function downloadNotIn(rows, filename) {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(notInExcelRows(rows), { header: NOT_IN_COLUMNS }), 'No entraron')
  XLSX.writeFile(workbook, filename)
}

// "No entraron - Sonalis Perez - 2026-11-10.xlsx"
export function notInFilename(name, now = new Date()) {
  const clean = String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
  return `No entraron${clean ? ` - ${clean}` : ''} - ${now.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}.xlsx`
}
