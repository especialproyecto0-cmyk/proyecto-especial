export const STATUS_OPTIONS = [
  { value: 'ok', label: 'Seguro (todo bien)', color: 'bg-green-100 text-green-800 border-green-300' },
  { value: 'revisit', label: 'Volver a verlo', color: 'bg-yellow-100 text-yellow-800 border-yellow-300' },
  { value: 'flagged', label: 'Marcar para eliminar', color: 'bg-red-100 text-red-800 border-red-300' },
]

export const STATUS_LABELS = Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.label]))
export const STATUS_BADGE_CLASSES = Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.color]))

// Filtros rápidos por estado de Pedagogía (ver utils/showMore.js): los que
// faltan por visitar primero, que es lo que el Pedagogo busca en campo.
export const PEDAGOGY_STATUS_CHIPS = [
  { id: 'unvisited', label: 'Sin visitar', match: (l) => !l.pedagogyStatus },
  { id: 'revisit', label: 'Volver a verlo', match: (l) => l.pedagogyStatus === 'revisit' },
  { id: 'flagged', label: 'Para eliminar', match: (l) => l.pedagogyStatus === 'flagged' },
  { id: 'ok', label: 'Seguros', match: (l) => l.pedagogyStatus === 'ok' },
]

// Motivos para marcar a un AFILIADO "para eliminar" en Pedagogía de Afiliados
// — estructurado a propósito (no nota libre), para que el Admin filtre y
// entienda el panorama sin leer caso por caso. Mismos valores que
// PedagogyFlagReason en affiliate.entity.ts.
export const AFFILIATE_FLAG_REASONS = [
  { value: 'fallecio', label: 'Falleció' },
  { value: 'no_vive_aqui', label: 'No vive en la ciudad / no vive ahí' },
  { value: 'otro_compromiso', label: 'Otro compromiso / no quiere participar' },
  { value: 'no_ubicado', label: 'No se pudo ubicar' },
  { value: 'otro', label: 'Otro' },
]

export const AFFILIATE_FLAG_REASON_LABEL = Object.fromEntries(AFFILIATE_FLAG_REASONS.map((r) => [r.value, r.label]))

export function fullName(person) {
  if (!person) return ''
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
}

export function formatDate(dateString) {
  return new Date(dateString).toLocaleString('es-CO')
}
