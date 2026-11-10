// Coordinadores que digitan los afiliados de sus líderes y su verificación
// (ver backend-eve/src/digitizers/coordinator-digit.service.ts). Lo que no
// depende de la pantalla, para probarlo aparte.
import { isOnline } from './accountStatus.js'
import { SOON_MS, deadlineSentence, remainingText, timeText, untilPhrase } from './accessDeadline.js'
import { whenText } from './digitizers.js'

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

// "15 nov" si es al final del día; si no, "15 nov, 6:00 p. m."
function dayAndTime(iso) {
  const time = timeText(iso)
  return time === '11:59 p. m.' ? shortDay(iso) : `${shortDay(iso)}, ${time}`
}

// Lo que dice la columna «Digitar» de un coordinador
export function digitText(row, now = new Date()) {
  const state = digitState(row, now)
  if (state === 'off') return 'Apagado'
  if (state === 'closed') return `Se cerró el ${dayAndTime(row.digitUntil)}`
  return row.digitUntil ? `Hasta el ${dayAndTime(row.digitUntil)}` : 'Sin fecha límite'
}

// Su cuenta (Credenciales › Plazo) se vence antes que el plazo de digitar
// (until null: sin fecha límite para digitar)
export const accountEndsFirst = (row, until) =>
  Boolean(row?.accessUntil) && (!until || new Date(row.accessUntil).getTime() < new Date(until).getTime())

// "hace un momento" · "hace 12 min" · "hace 3 h" · "ayer" · "hace 4 días" · "3 nov"
export function agoText(value, now = new Date()) {
  if (!value) return ''
  const ms = new Date(now).getTime() - new Date(value).getTime()
  if (ms < 60_000) return 'hace un momento'
  if (ms < 3_600_000) return `hace ${Math.floor(ms / 60_000)} min`
  if (ms < 6 * 3_600_000) return `hace ${Math.floor(ms / 3_600_000)} h`
  return whenText(value, new Date(now))
}

// Debajo del nombre de cada coordinador: si está en línea (tiene la app
// abierta) y cuándo guardó lo último. Sin señal sale desconectado aunque esté
// digitando: lo que guardó llega cuando vuelve la señal.
export function presenceText(row, now = new Date()) {
  if (!row?.hasAccount) return null
  const online = isOnline(row, new Date(now).getTime())
  const seen = online ? '● En línea' : row.lastSeenAt ? `Entró ${agoText(row.lastSeenAt, now)}` : 'Nunca ha entrado'
  return { online, text: row.lastAt ? `${seen} · guardó ${agoText(row.lastAt, now)}` : seen }
}

// Lo liviano que llega cada 30 s (GET /coordinator-access/presence) sobre la lista completa
export function mergePresence(rows, presence) {
  if (!presence) return rows
  const by = new Map((presence.coordinators ?? []).map((p) => [p.cedula, p]))
  return rows.map((r) => {
    const p = by.get(r.cedula)
    if (!p) return { ...r, today: 0 }
    return { ...r, lastSeenAt: p.lastSeenAt ?? r.lastSeenAt, today: p.today, lastAt: p.lastAt ?? r.lastAt }
  })
}

// El resumen de arriba: cuántos en línea y cuántos registros van hoy
export function presenceSummary(rows, now = new Date()) {
  return {
    online: rows.filter((r) => r.hasAccount && isOnline(r, new Date(now).getTime())).length,
    today: rows.reduce((sum, r) => sum + (r.today ?? 0), 0),
  }
}

// Le falta su foto o la de alguno de sus líderes (solo cuenta si digita)
export const lacksPhotos = (row, now = new Date()) => digitState(row, now) !== 'off' && (!row.hasPhoto || row.leadersNoPhoto > 0)

// «📷 Le falta su foto · 6 líderes sin foto»
export function photosText(row) {
  const parts = []
  if (!row.hasPhoto) parts.push('le falta su foto')
  if (row.leadersNoPhoto > 0) parts.push(plural(row.leadersNoPhoto, 'líder sin foto', 'líderes sin foto'))
  const text = parts.join(' · ')
  return text ? `📷 ${text[0].toUpperCase()}${text.slice(1)}` : ''
}

// Sin verificador: no tiene, o el que tenía ya no tiene el permiso
export const lacksVerifier = (row) => !row.verifier || !row.verifierName

// Los filtros de la pestaña «Coordinadores»
export const ACCESS_FILTERS = [
  ['all', 'Todos'],
  ['online', '● En línea'],
  ['digit', 'Pueden digitar'],
  ['noVerifier', 'Sin verificador'],
  ['noPhoto', '📷 Faltan fotos'],
  ['alerts', '⚠ Con alertas'],
  ['notInHidden', '«No entraron» que aún no ven'],
]

export function matchesAccessFilter(row, filter, now = new Date()) {
  if (filter === 'online') return Boolean(row.hasAccount) && isOnline(row, new Date(now).getTime())
  if (filter === 'noPhoto') return lacksPhotos(row, now)
  if (filter === 'digit') return digitState(row, now) === 'open'
  if (filter === 'noVerifier') return digitState(row, now) !== 'off' && lacksVerifier(row)
  if (filter === 'notInHidden') return row.notIn > 0 && !row.showRejected
  if (filter === 'alerts') return row.alerts?.withAlerts > 0
  return true
}

const fold = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

// Con «⚠ Con alertas», primero el que más tiene
export function filterAccess(rows, filter, query, now = new Date()) {
  const q = fold(query).trim()
  const digits = q.replace(/[\s.]/g, '')
  const shown = rows.filter(
    (r) =>
      matchesAccessFilter(r, filter, now) &&
      (!q || fold(`${r.name} ${r.groupName ?? ''}`).includes(q) || (/^\d+$/.test(digits) && r.cedula.includes(digits))),
  )
  return filter === 'alerts' ? shown.sort((a, b) => b.alerts.withAlerts - a.alerts.withAlerts) : shown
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
    waiting,
    text: waiting
      ? `${plural(waiting, 'registro está esperando', 'registros están esperando')}. Los puedes verificar tú, o asignarles un verificador.`
      : 'Lo que digiten lo verificas tú (en «Verificar»), hasta que les asignes un verificador.',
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

// En Digitar se ve un solo plazo: el que se vence primero, el de digitar o el
// de su cuenta (Credenciales › Plazo, el del día importante). Pasado
// cualquiera de los dos, ya no puede digitar.
export function digitDeadline(me) {
  const options = [me?.digit === 'open' ? me.digitUntil : null, me?.accessUntil].filter(Boolean).map((at) => new Date(at))
  if (options.length === 0) return null
  return new Date(Math.min(...options.map((d) => d.getTime())))
}

// La línea de arriba en Digitar: azul («Puedes digitar hasta el martes 03/11
// a las 11:59 p. m.») o, con menos de 24 horas, naranja y con lo que le queda
export function digitBanner(me, now = new Date()) {
  const until = digitDeadline(me)
  if (!until || until.getTime() <= new Date(now).getTime()) return null
  const left = until.getTime() - new Date(now).getTime()
  if (left < SOON_MS) return { tone: 'soon', text: `Te quedan ${remainingText(left)} para digitar (hasta ${deadlineSentence(until, now)})` }
  return { tone: 'info', text: `Puedes digitar ${untilPhrase(until, now)}` }
}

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
  returned: { label: '↩ Por corregir', className: 'bg-amber-50 text-amber-900' },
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
  returned: { label: '↩ Devolver para corregir', done: 'Devuelto para corregir' },
}

// «Devolver para corregir»: qué dato está mal (ver backend coordinator-digit.rules.ts)
export const RETURN_OPTIONS = [
  ['phone', 'El celular', 'repetido, mal escrito o no es de la persona'],
  ['address', 'La dirección', 'incompleta (sin apto o casa) o mal escrita'],
  ['name', 'El nombre', 'mal escrito o incompleto'],
  ['photo', 'La foto', 'falta o no se ve bien'],
  ['other', 'Otro dato', 'escribe cuál'],
]

// Lo que cambió al corregir lo devuelto: «Celular: antes 300… → ahora 301…»
export const CORRECTION_LABELS = {
  firstName: 'Nombres',
  lastName: 'Apellidos',
  phone: 'Celular',
  address: 'Dirección',
  neighborhood: 'Barrio',
  municipality: 'Ciudad',
}

// Para resaltar en el formulario lo que hay que corregir
export const RETURN_FIELD_KEYS = { phone: ['phone'], address: ['address', 'neighborhood'], name: ['firstName', 'lastName'] }

// «20 por corregir» / «1 por corregir»
export const returnedText = (count) => `${(count ?? 0).toLocaleString('es-CO')} por corregir`

export const REJECT_OPTIONS = [
  ['name_mismatch', 'La cédula no coincide con el nombre'],
  ['bad_cedula', 'Cédula no existe o mal escrita'],
  ['duplicate', 'Repetido: ya estaba digitado o en la base'],
  // Solo al verificar lo de los coordinadores: sale con la alerta «Ya se eliminó como afiliado…»
  ['removed_before', 'Ya se había eliminado como afiliado'],
  ['deceased', 'Fallecido'],
  ['cancelled', 'Cédula cancelada o suspendida: no puede votar'],
  ['public_force', 'Policía o militar activo: no vota'],
  ['minor', 'Menor de edad'],
  ['fake_data', 'Datos repetidos o inventados'],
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
