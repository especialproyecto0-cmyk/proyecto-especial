// Cuentas suspendidas (Credenciales › Suspender): no pueden entrar, pero nada
// suyo se borra y se pueden reactivar. Ver suspendedAt en user.entity.ts.

export const isSuspended = (user) => Boolean(user?.suspendedAt)

// Filtro "Todos / Activos / Suspendidos" de Usuarios con acceso.
export const ACCOUNT_STATUS_FILTERS = [
  ['todos', 'Todos'],
  ['activos', 'Activos'],
  ['suspendidos', 'Suspendidos'],
]

export function matchesAccountStatus(user, filter) {
  if (filter === 'activos') return !isSuspended(user)
  if (filter === 'suspendidos') return isSuspended(user)
  return true
}

export function accountStatusCounts(users) {
  const suspendidos = users.filter(isSuspended).length
  return { todos: users.length, activos: users.length - suspendidos, suspendidos }
}

// "desde el 13/10/2026"
export function suspendedSince(user) {
  if (!isSuspended(user)) return ''
  return `desde el ${new Date(user.suspendedAt).toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
}
