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

// Para copiar y mandarle a cada digitador. En una campaña discreta (ver
// utils/look.js), sin EVE y con la dirección para entrar.
export function credentialsText({ name, username, password }, { discreet = false, address = '' } = {}) {
  const first = discreet ? [name, ...(address ? [`Entra a ${address}`] : [])] : [`EVE · ${name}`]
  return [...first, `Usuario: ${username}`, `Contraseña: ${password}`].join('\n')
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

// ¿Ya digitó algo en este líder? (afiliados o planillas)
export const isStarted = (leader) => (leader?.mine ?? 0) > 0

// Arriba de su lista, un grupo por coordinador: cuántos líderes le tocan de
// él, si se lo dieron completo (whole) o algunos sueltos, cuántos tiene el
// coordinador en total y en cuántos ya empezó.
export function coordinatorSummaries(leaders) {
  return groupByCoordinator(leaders).map((g) => ({
    coordinatorCedula: g.coordinatorCedula,
    coordinatorName: g.coordinatorName,
    count: g.leaders.length,
    whole: g.leaders.some((l) => !l.loose),
    total: Math.max(g.leaders[0]?.coordinatorLeaders ?? 0, g.leaders.length),
    started: g.leaders.filter(isStarted).length,
  }))
}

// «todos sus líderes» o «10 de sus 18 líderes»
export function shareText(summary) {
  if (summary.whole || summary.count >= summary.total) return 'todos sus líderes'
  return `${summary.count} de sus ${summary.total} líderes`
}

// Al lado del nombre del coordinador: «11 líderes · empezaste 2» o «10 de sus 18 líderes · empezaste 4»
export function coordinatorMeta(summary) {
  const leaders = summary.whole || summary.count >= summary.total ? `${summary.count} ${summary.count === 1 ? 'líder' : 'líderes'}` : shareText(summary)
  return `${leaders} · empezaste ${summary.started}`
}

// Con más de estos coordinadores, se elige con un buscador (no con botones)
// y en «Todos» van plegados
export const FEW_COORDINATORS = 5

// «Donde trabajaste hace poco»: los coordinadores donde digitó por última
// vez, del más reciente al más viejo (cédulas)
export function recentCoordinators(leaders, limit = 3) {
  const last = new Map()
  for (const l of leaders) {
    if (!l.lastAt) continue
    const at = new Date(l.lastAt).getTime()
    if (!(last.get(l.coordinatorCedula) >= at)) last.set(l.coordinatorCedula, at)
  }
  return [...last.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([cedula]) => cedula)
}

// Debajo del nombre del líder: cuántos afiliados tiene y, si ya empezó,
// cuántos lleva y cuándo («Sin empezar» ya lo dice la etiqueta de al lado)
export function leaderLine(leader, now = new Date()) {
  const affiliates = leader.affiliates ?? 0
  const count = `${affiliates.toLocaleString('es-CO')} ${affiliates === 1 ? 'afiliado' : 'afiliados'}`
  if (isStarted(leader)) return [count, `tú: ${leader.mine.toLocaleString('es-CO')}`, whenText(leader.lastAt, now)].filter(Boolean).join(' · ')
  return affiliates ? count : 'sin afiliados aún'
}

// «Seguir donde quedaste»: el líder donde digitó por última vez (o null)
export function lastWorked(leaders) {
  let last = null
  for (const l of leaders) {
    if (!l.lastAt) continue
    if (!last || new Date(l.lastAt) > new Date(last.lastAt)) last = l
  }
  return last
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
  if (!result) return null
  // Nueva aquí, pero ya está en la base con otro rol: sus datos no cambian
  // (sin rol no se avisa: queda con lo que escriba; ver personRoles en el servidor)
  if (result.status === 'new') {
    if (!result.existingAs) return null
    return {
      tone: 'warn',
      title: `Ya está en la base como ${result.existingAs}`,
      text: 'Sus nombres y datos no cambian: lo que escribas solo llena lo que le falte. Si algo está mal, avísale al admin.',
    }
  }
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
  // Con otro líder es un cruce: no se repite, pero se puede anotar (cross)
  // para que este líder lo vea en «Cruzado no ingresado»
  const crossText = 'Si te llegó en la planilla de este líder, anótala como cruce.'
  if (result.status === 'pending-other') {
    return {
      tone: 'bad',
      title: `${result.mine ? 'Ya la digitaste' : `Ya la digitó ${titleCaseName(result.by)}`} para otro líder: ${result.parentName || '—'}`,
      text: `No se repite: se queda con quien la digitó primero. ${crossText}`,
      cross: true,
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
  const cross = kind === 'affiliate'
  return {
    tone: 'bad',
    title: `Ya es ${other}: ${result.parentName || '—'}`,
    text: `No se repite: se queda con quien la registró primero.${cross ? ` ${crossText}` : ''}`,
    ...(cross ? { cross: true } : {}),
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

// Las veces que el freno paró a un digitador esta semana (consultó más rápido
// de lo humano; ver backend digitizer-rate.ts): «3 veces esta semana · la última hoy 4:10 p. m.»
export function alertText(alerts, now = new Date()) {
  if (!alerts?.count) return ''
  return `${alerts.count === 1 ? '1 vez' : `${alerts.count} veces`} esta semana · la última ${whenText(alerts.lastAt, now)}`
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
