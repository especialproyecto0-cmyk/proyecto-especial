export const STATUS_OPTIONS = [
  { value: 'ok', label: 'Seguro (todo bien)', color: 'bg-green-100 text-green-800 border-green-300' },
  { value: 'revisit', label: 'Volver a verlo', color: 'bg-yellow-100 text-yellow-800 border-yellow-300' },
  { value: 'flagged', label: 'Marcar para eliminar', color: 'bg-red-100 text-red-800 border-red-300' },
]

export const STATUS_LABELS = Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.label]))
export const STATUS_BADGE_CLASSES = Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.color]))

export function fullName(person) {
  if (!person) return ''
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
}

export function formatDate(dateString) {
  return new Date(dateString).toLocaleString('es-CO')
}
