import { accessExpired, accessExpiresSoon } from './accessDeadline.js'
import { unbrokenTime } from './loginPause.js'

// Cuentas suspendidas (Credenciales › Suspender) o con el plazo de acceso
// vencido (Credenciales › Plazo): no pueden entrar, pero nada suyo se borra.
// Ver suspendedAt y accessUntil en user.entity.ts.

export const isSuspended = (user) => Boolean(user?.suspendedAt)

// Si el heartbeat de esa persona llegó hace menos de esto, está "en línea".
// La app manda uno cada 30s, así que 90s da margen de sobra sin marcar a
// alguien como desconectado solo porque justo no le tocaba mandar el siguiente.
export const ONLINE_THRESHOLD_MS = 90_000

// Cuidado: no pasarla directo a filter (users.filter(isOnline)): el segundo dato sería la posición
// de la fila y contaría a todos los que alguna vez entraron (punto 50). Mejor accountStatusCounts.
export function isOnline(user, now = Date.now()) {
  if (!user?.lastSeenAt) return false
  return new Date(now).getTime() - new Date(user.lastSeenAt).getTime() < ONLINE_THRESHOLD_MS
}

// No puede entrar: suspendida a mano o con el plazo vencido.
export const isBlocked = (user, now = Date.now()) => isSuspended(user) || accessExpired(user, now)

// Filtro "Todos / En línea / Activos / Vence pronto / Suspendidos" de Usuarios
// con acceso. "Suspendidos" incluye a los de plazo vencido (tampoco pueden entrar).
export const ACCOUNT_STATUS_FILTERS = [
  ['todos', 'Todos'],
  ['online', '● En línea'],
  ['activos', 'Activos'],
  ['vence', '⏱ Vence pronto'],
  ['suspendidos', 'Suspendidos'],
]

export function matchesAccountStatus(user, filter, now = Date.now()) {
  if (filter === 'online') return isOnline(user, now)
  if (filter === 'activos') return !isBlocked(user, now)
  if (filter === 'vence') return !isSuspended(user) && accessExpiresSoon(user, now)
  if (filter === 'suspendidos') return isBlocked(user, now)
  return true
}

export function accountStatusCounts(users, now = Date.now()) {
  const blocked = users.filter((u) => isBlocked(u, now)).length
  const vence = users.filter((u) => matchesAccountStatus(u, 'vence', now)).length
  const online = users.filter((u) => isOnline(u, now)).length
  return { todos: users.length, online, activos: users.length - blocked, vence, suspendidos: blocked }
}

// La fila de quien está mirando la lista («Tú»). Dando soporte, el Super Admin no es el Admin.
export const isMe = (user, me) => Boolean(me?.username) && !me.impersonatedBy && user?.username === me.username

// "desde el 13/10/2026"
export function suspendedSince(user) {
  if (!isSuspended(user)) return ''
  return `desde el ${new Date(user.suspendedAt).toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
}

// En pausa por intentos fallidos al entrar: al 5.º seguido queda 15 minutos
// sin poder entrar (ver backend auth/login-attempts.service.ts). «Desbloquear»
// en Credenciales, o una contraseña nueva, la quita.
export function isLoginPaused(user, now = Date.now()) {
  return Boolean(user?.loginPausedUntil) && new Date(user.loginPausedUntil).getTime() > now
}

// "hasta las 3:45 p. m." (la hora sin partirse)
export function loginPausedText(user, now = Date.now()) {
  return isLoginPaused(user, now) ? `hasta las ${unbrokenTime(user.loginPausedUntil)}` : ''
}
