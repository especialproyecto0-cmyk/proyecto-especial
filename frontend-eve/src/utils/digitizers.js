import { foldText } from './affiliateSearch.js'
import { titleCaseName } from './homeSummary.js'

// Digitadores (ver backend-eve/src/digitizers): lo que muestran Cargas ›
// Digitadores, la tarjeta de Manual, el Super Admin y la pantalla del digitador.

export const SCOPE_LABELS = { affiliates: 'Afiliados', leaders: 'Líderes', coordinators: 'Coordinadores' }
export const SCOPE_KEYS = Object.keys(SCOPE_LABELS)

// { affiliates: true, leaders: true } → ['Afiliados', 'Líderes']
export function scopeList(scope) {
  return SCOPE_KEYS.filter((k) => scope?.[k]).map((k) => SCOPE_LABELS[k])
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// "3 permitidos · 2 creados · te queda 1"
export function quotaText(quota, used) {
  const left = Math.max(0, quota - used)
  const leftText = left === 0 ? 'no te quedan' : left === 1 ? 'te queda 1' : `te quedan ${left}`
  return `${plural(quota, 'permitido', 'permitidos')} · ${plural(used, 'creado', 'creados')} · ${leftText}`
}

// Qué decir en la tarjeta de Cargas › Manual (y arriba de Digitadores):
// - ask: nunca ha pedido (o ya no le queda nada pendiente) y no tiene equipo
// - pending: esperando al Super Admin
// - rejected: la última solicitud no se aprobó (con el motivo)
// - team: tiene cupo (y si aprobaron hace poco, cuántos puede crear)
export function teamStatus(overview) {
  if (!overview) return null
  const { quota = 0, used = 0, request } = overview
  // Apagado por el Super Admin: sin invitación ni «solicitar de nuevo»
  const canRequest = overview.requestsEnabled !== false
  if (request?.status === 'pending') return { kind: 'pending', count: request.count }
  if (request?.status === 'rejected' && quota === 0) return canRequest ? { kind: 'rejected', note: request.decisionNote } : null
  if (quota > 0)
    return {
      kind: 'team',
      quota,
      used,
      left: Math.max(0, quota - used),
      rejectedNote: request?.status === 'rejected' ? request.decisionNote : null,
    }
  return canRequest ? { kind: 'ask' } : null
}

// Qué dice hoy la tarjeta de Manual, como clave. Si el Admin la cerró con la
// × estando en esa misma clave, no sale; cuando hay noticias (otra solicitud,
// una respuesta del Super Admin, otro cupo) la clave cambia y vuelve a salir.
export function cardKey(overview) {
  const status = teamStatus(overview)
  if (!status) return null
  if (status.kind === 'ask') return 'ask'
  const request = overview.request
  if (status.kind === 'team') return `team:${status.quota}:${request?.id ?? 0}:${request?.status ?? ''}`
  return `${status.kind}:${request?.id ?? 0}`
}

// Para copiar y mandarle a cada digitador
export function credentialsText({ name, username, password }) {
  return [`EVE · ${name}`, `Usuario: ${username}`, `Contraseña: ${password}`].join('\n')
}

export function initials(name) {
  return String(name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
}

// Los líderes del digitador, agrupados por coordinador (en el orden en que vienen)
export function groupByCoordinator(leaders) {
  const groups = []
  const byCedula = new Map()
  for (const l of leaders) {
    let group = byCedula.get(l.coordinatorCedula)
    if (!group) {
      group = { coordinatorCedula: l.coordinatorCedula, coordinatorName: l.coordinatorName, leaders: [] }
      byCedula.set(l.coordinatorCedula, group)
      groups.push(group)
    }
    group.leaders.push(l)
  }
  return groups
}

// La lista del digitador: primero los coordinadores que le tocaron completos
// (con sus líderes) y aparte "Otros líderes que te tocan" (los sueltos).
export function splitLeaders(leaders) {
  return { groups: groupByCoordinator(leaders.filter((l) => !l.loose)), loose: leaders.filter((l) => l.loose) }
}

// Debajo del nombre del líder: cuándo digitó ahí por última vez
export function leaderHint(leader, now = new Date()) {
  if (leader.lastAt) return `tú: ${leader.mine} · ${whenText(leader.lastAt, now)}`
  return leader.affiliates ? 'todavía no digitas aquí' : 'sin afiliados aún'
}

// Lo que se manda al corregir: los campos que se ven, vacíos incluidos (así
// borrar un dato lo borra de verdad), sin la cédula ni los avisos del formulario.
export function correctionPayload(data, omit = []) {
  const out = {}
  for (const key of ['firstName', 'lastName', 'phone', 'phone2', 'email', 'address', 'neighborhood', 'municipality', 'birthDate', 'sex']) {
    if (!omit.includes(key)) out[key] = data[key] ?? ''
  }
  return out
}

// Buscar por nombre (sin tildes) o por cédula
export function matchesPerson(item, query) {
  const q = foldText(query)
  if (!q) return true
  return foldText(item.name).includes(q) || String(item.cedula ?? '').includes(q.replace(/\D/g, '') || '\u0000')
}

// Lo que se dice al escribir la cédula. null = nada (es nueva).
// mode 'sheets' (modo planilla): lo que ya está en la base no se corrige aquí.
export function checkNotice(result, kind = 'affiliate', mode = 'direct') {
  if (!result || result.status === 'new') return null
  if (result.status === 'invalid') return { tone: 'bad', title: result.message }
  // En una planilla pendiente (modo planilla), de él o de otro digitador
  if (result.status === 'pending-same') {
    if (result.mine)
      return { tone: 'warn', title: 'Ya la digitaste en esta planilla', text: 'Si hay que cambiar algo, dale «Corregir».', mine: true }
    return {
      tone: 'bad',
      title: `${titleCaseName(result.by)} ya la digitó en su planilla de este líder`,
      text: 'No se repite: ya está esperando la revisión del admin.',
    }
  }
  if (result.status === 'pending-other') {
    return {
      tone: 'bad',
      title: `${result.mine ? 'Ya la digitaste' : `Ya la digitó ${titleCaseName(result.by)}`} para otro líder: ${result.parentName || '—'}`,
      text: 'No se repite: se queda con quien la digitó primero.',
    }
  }
  if (result.status === 'same' && mode === 'sheets' && kind === 'affiliate') {
    return { tone: 'warn', title: 'Ya está en la base con este líder', text: 'No hace falta digitarla otra vez.' }
  }
  const place = kind === 'affiliate' ? 'en esta planilla' : kind === 'leader' ? 'con este coordinador' : 'como coordinador'
  if (result.status === 'same') {
    const who = result.mine
      ? 'La digitaste tú: si hay que cambiar algo, dale «Corregir».'
      : result.by
        ? `La digitó ${result.by}.`
        : 'Ya estaba cargada.'
    return { tone: 'warn', title: `Ya está ${place}`, text: who, mine: !!result.mine }
  }
  const other = kind === 'affiliate' ? 'afiliada de otro líder' : 'líder de otro coordinador'
  return {
    tone: 'bad',
    title: `Ya es ${other}: ${result.parentName || '—'}`,
    text: 'No se repite: se queda con quien la registró primero.',
  }
}

// "hoy 9:41" · "ayer" · "hace 3 días" · "12 oct"
export function whenText(value, now = new Date()) {
  if (!value) return ''
  const d = new Date(value)
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(now) - day(d)) / 86_400_000)
  if (days <= 0) return `hoy ${d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })}`
  if (days === 1) return 'ayer'
  if (days < 7) return `hace ${days} días`
  return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })
}

// Varias cédulas seguidas que ya había digitado otra persona: seguramente a
// los dos les tocó la misma planilla en papel. streak: { by, count, last }.
export const STREAK_ALERT = 3

export function repeatStreak(streak, cedula, result) {
  if (streak?.last === cedula) return streak
  const repeated = ['same', 'pending-same'].includes(result?.status) && !result.mine && result.by
  if (!repeated) return { by: null, count: 0, last: cedula }
  return { by: result.by, count: streak?.by === result.by ? streak.count + 1 : 1, last: cedula }
}

export function streakNotice(streak) {
  if (!streak || streak.count < STREAK_ALERT) return null
  return {
    title: `Parece que ${titleCaseName(streak.by)} ya está digitando esta misma planilla`,
    text: `Las últimas ${streak.count} cédulas ya las había digitado. Confirma con el admin antes de seguir.`,
  }
}
