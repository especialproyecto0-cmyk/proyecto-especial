import { hasWords, searchText, searchWords } from './search.js'
// Transporte del día de elecciones (ver docs/adr/0002 a 0005): lo que comparten
// las pantallas del Super Admin, el admin, el coordinador y el encargado del punto.

// «kfm-482» → «KFM482»; null si no parece placa (las mismas reglas que el servidor)
export function normalizePlate(text) {
  const plate = String(text ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (plate.length < 5 || plate.length > 7 || !/[A-Z]/.test(plate) || !/[0-9]/.test(plate)) return null
  return plate
}

// «KFM482» → «KFM 482», como se ve en la placa
export const plateLabel = (plate) => (plate && plate.length > 3 ? `${plate.slice(0, 3)} ${plate.slice(3)}` : (plate ?? ''))

// Mientras escribe: en mayúscula, con el espacio después de las 3 letras
export function plateTyping(text) {
  const raw = String(text ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 7)
  return raw.length > 3 ? `${raw.slice(0, 3)} ${raw.slice(3)}` : raw
}

// «3005550142» → «300 555 0142»
export function phoneLabel(phone) {
  const d = String(phone ?? '').replace(/\D/g, '')
  if (d.length === 10) return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`
  return d
}

// Para buscar sin importar tildes ni mayúsculas
export const fold = (text) =>
  String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

// «MARÍA FERNANDA GIL» → «María Fernanda Gil»
export function titleName(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase())
}

// Las iniciales para el círculo: «María Fernanda Gil» → «MG»
export function initials(name) {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return '?'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

// Hora corta de Colombia: «9:12 a. m.»
export function timeLabel(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d
    .toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/Bogota' })
    .replace(/\s/g, ' ')
    .replace('a.m.', 'a. m.')
    .replace('p.m.', 'p. m.')
}

// Una hora del día como se guarda («06:30», «18:05») a como se lee: «6:30 a. m.», «6:05 p. m.»
export function clockLabel(value) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim())
  if (!m) return ''
  const h = Number(m[1])
  if (h > 23 || Number(m[2]) > 59) return ''
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'a. m.' : 'p. m.'}`
}

// «domingo 31 de octubre de 2027»
export function dayLabel(day, { weekday = true, year = true } = {}) {
  if (!day) return ''
  const d = new Date(`${day}T12:00:00-05:00`)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('es-CO', {
    weekday: weekday ? 'long' : undefined,
    day: 'numeric',
    month: 'long',
    year: year ? 'numeric' : undefined,
    timeZone: 'America/Bogota',
  })
}

// Fecha corta de Colombia: «23 oct»
export function shortDate(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }).formatToParts(d)
  const get = (type) => (parts.find((p) => p.type === type)?.value ?? '').replace('.', '')
  return `${get('day')} ${get('month')}`
}

// Fecha y hora: «sáb 23 oct, 6:00 p. m.»
export function dateTimeLabel(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const weekday = new Intl.DateTimeFormat('es-CO', { weekday: 'short', timeZone: 'America/Bogota' }).format(d).replace('.', '')
  return `${weekday} ${shortDate(d)}, ${timeLabel(d)}`
}

// «45 min», «2 h», «15 h 20 min»
export function minutesLabel(minutes) {
  const m = Math.max(0, Math.round(minutes ?? 0))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
}

// Cuántos días faltan (de Colombia) para una fecha «AAAA-MM-DD»
export function daysUntil(day, now = new Date()) {
  if (!day) return null
  const today = new Date(now.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10)
  return Math.round((new Date(`${day}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86_400_000)
}

// Para un <input type="datetime-local"> en hora de Colombia, y de vuelta
export function toLocalInput(value) {
  if (!value) return ''
  const d = new Date(new Date(value).getTime() - 5 * 3600 * 1000)
  return d.toISOString().slice(0, 16)
}
export const fromLocalInput = (text) => (text ? new Date(`${text}:00-05:00`).toISOString() : null)

// El id de una entrega o un pedido: lo pone el celular, así si sin señal se manda dos veces no se guarda dos veces
export function newClientId() {
  const rand = globalThis.crypto?.randomUUID?.().replace(/-/g, '').slice(0, 16) ?? Math.random().toString(36).slice(2, 18)
  return `t${Date.now().toString(36)}${rand}`
}

// Busca líderes guardados en el celular ([cédula, nombre, coordinador]) por nombre o cédula, como
// todos los buscadores (utils/search.js). Solo con números: desde 3 cifras, y primero las cédulas
// que empiezan así (lo que escribe el encargado con la cédula en la mano).
export function searchLeaders(leaders, query, limit = 20) {
  const words = searchWords(query)
  if (words.length === 0) return []
  const digits = words.length === 1 && /^\d+$/.test(words[0]) ? words[0] : null
  if (digits && digits.length < 3) return []
  const first = []
  const rest = []
  for (const row of leaders ?? []) {
    const [cedula, name] = row
    if (!hasWords(words, searchText(name, cedula))) continue
    if (digits && !String(cedula).startsWith(digits)) rest.push(row)
    else first.push(row)
    if (first.length >= limit) break
  }
  return [...first, ...rest].slice(0, limit)
}

// La cédula sin mostrarla entera: «termina en 418»
export const cedulaTail = (cedula) => (cedula ? `termina en ${String(cedula).slice(-3)}` : '')

// Cómo va un punto en el panel del admin
export const POINT_STATES = {
  request: { label: 'Pidió carros', tone: 'bad' },
  quiet: { label: 'Sin entregas hace rato', tone: 'warn' },
  ok: { label: 'Bien', tone: 'ok' },
  complete: { label: 'Completo', tone: 'ok' },
}

export const pct = (part, total) => (total > 0 ? Math.min(100, Math.round((part * 100) / total)) : 0)

// «1 carro» / «3 carros»
export const carsText = (n) => `${n} ${n === 1 ? 'carro' : 'carros'}`

// La cédula como se lee: «79123456» → «79.123.456»
export const cedulaLabel = (cedula) => (cedula && /^\d+$/.test(String(cedula)) ? Number(cedula).toLocaleString('es-CO') : (cedula ?? ''))

// Escoger quién puede recomendar carros (ver docs/adr/0017): lo que cambió en la
// ventana. original: cédula → si estaba escogido (de lo que se ha visto);
// added/removed: solo los que de verdad cambian. Escoger o quitar uno que ya
// estaba así no cuenta como cambio.
export function toggleChosen(changes, cedula, wasChosen, choose) {
  const added = new Set(changes.added)
  const removed = new Set(changes.removed)
  if (choose) {
    removed.delete(cedula)
    if (!wasChosen) added.add(cedula)
  } else {
    added.delete(cedula)
    if (wasChosen) removed.add(cedula)
  }
  return { added, removed }
}

export const isChosenNow = (changes, cedula, wasChosen) => changes.added.has(cedula) || (wasChosen && !changes.removed.has(cedula))

// Lo que se ve en el punto = lo último del servidor + lo que sigue en fila en el
// celular (sin señal todavía): entregas, carros que llegaron, pedidos y cierres.
export function applyPending(state, ops) {
  if (!state) return state
  const out = {
    ...state,
    counts: { ...state.counts },
    coordinators: state.coordinators.map((c) => ({ ...c })),
    waiting: [...state.waiting],
    recent: [...state.recent],
  }
  // Lo que el servidor ya tiene (aunque siga en la fila, por ejemplo subiendo la foto) no se cuenta otra vez
  const known = new Set(
    [...state.waiting, ...state.recent, state.request].filter(Boolean).flatMap((x) => [x.clientId, x.deliverClientId].filter(Boolean)),
  )
  for (const op of ops ?? []) {
    if (op.sent || known.has(op.id)) continue
    const b = op.body ?? {}
    if (op.kind === 'delivery') {
      const hasLeader = !!(b.leaderCedula || b.leaderName)
      if (!hasLeader) {
        out.waiting.push({ clientId: op.id, plate: b.plate, arrivedAt: op.at, arrivedBy: b.by, pending: true })
        out.counts.waiting++
        continue
      }
      const waitIdx = out.waiting.findIndex((w) => (b.waitingClientId ? w.clientId === b.waitingClientId : w.plate === b.plate))
      if (waitIdx >= 0) {
        out.waiting.splice(waitIdx, 1)
        out.counts.waiting = Math.max(0, out.counts.waiting - 1)
      }
      out.counts.delivered++
      const c = out.coordinators.find((x) => x.cedula === b.coordinatorCedula)
      if (c) {
        c.delivered++
        c.remaining = Math.max(0, c.cars - c.delivered)
      }
      out.recent.unshift({
        clientId: op.id,
        plate: b.plate,
        leaderName: b.leaderDisplay ?? b.leaderName,
        coordinatorName: c?.name ?? null,
        deliveredAt: op.at,
        deliveredBy: b.by,
        hasPhoto: !!op.photo,
        pending: true,
      })
    } else if (op.kind === 'request') {
      out.request = {
        id: null,
        clientId: op.id,
        howMany: b.howMany ?? null,
        note: b.note ?? null,
        requestedBy: b.by,
        createdAt: op.at,
        reply: null,
        pending: true,
      }
    } else if (op.kind === 'resolve') {
      out.request = null
    }
  }
  out.counts.missing = Math.max(0, out.counts.need - out.counts.delivered - out.counts.waiting)
  out.recent = out.recent.slice(0, 5)
  return out
}

// La dirección del punto en una línea: «Cra 71D con Cl 6 Sur · Kennedy»
export function pointAddress(point) {
  if (!point) return ''
  return [point.address, point.zone].filter(Boolean).join(' · ')
}

// «Cómo llegar»: abre Google Maps con el punto (gratis: no usa la cuenta de Google de EVE)
export function directionsUrl(point) {
  if (!point) return null
  if (point.lat !== null && point.lat !== undefined && point.lng !== null && point.lng !== undefined)
    return `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`
  const text = [point.address, point.zone, point.city].filter(Boolean).join(', ')
  return text ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(text)}` : null
}

// En el mapa de puntos: con encargado, sin encargado o desactivado
export function pointMapState(plan) {
  if (plan.point && !plan.point.active) return 'off'
  return plan.managerName ? 'ok' : 'noManager'
}
