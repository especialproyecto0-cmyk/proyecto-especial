import { accessExpired, accessExpiresSoon } from './accessDeadline.js'

// Cuentas suspendidas (Credenciales › Suspender) o con el plazo de acceso
// vencido (Credenciales › Plazo): no pueden entrar, pero nada suyo se borra.
// Ver suspendedAt y accessUntil en user.entity.ts.

export const isSuspended = (user) => Boolean(user?.suspendedAt)

// No puede entrar: suspendida a mano o con el plazo vencido.
export const isBlocked = (user, now = Date.now()) => isSuspended(user) || accessExpired(user, now)

// Filtro "Todos / Activos / Vence pronto / Suspendidos" de Usuarios con acceso.
// "Suspendidos" incluye a los de plazo vencido (tampoco pueden entrar).
export const ACCOUNT_STATUS_FILTERS = [
  ['todos', 'Todos'],
  ['activos', 'Activos'],
  ['vence', '⏱ Vence pronto'],
  ['suspendidos', 'Suspendidos'],
]

export function matchesAccountStatus(user, filter, now = Date.now()) {
  if (filter === 'activos') return !isBlocked(user, now)
  if (filter === 'vence') return !isSuspended(user) && accessExpiresSoon(user, now)
  if (filter === 'suspendidos') return isBlocked(user, now)
  return true
}

export function accountStatusCounts(users, now = Date.now()) {
  const blocked = users.filter((u) => isBlocked(u, now)).length
  const vence = users.filter((u) => matchesAccountStatus(u, 'vence', now)).length
  return { todos: users.length, activos: users.length - blocked, vence, suspendidos: blocked }
}

// "desde el 13/10/2026"
export function suspendedSince(user) {
  if (!isSuspended(user)) return ''
  return `desde el ${new Date(user.suspendedAt).toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
}
