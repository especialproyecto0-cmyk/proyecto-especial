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
// Lo más larga que puede ser la explicación de «Marcar para eliminar» (el servidor tiene el mismo tope, n.º 63)
export const AFFILIATE_FLAG_COMMENT_MAX = 500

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

// Con el historial de visitas apagado (Configuración), el pedagogo solo ve sus propias visitas a un líder:
// { title: 'Tú lo visitaste 2 veces', last: 'La última, el 3 de noviembre.' }. now: para saber si va el año.
export function myVisitsText(visits, now = new Date()) {
  const count = visits?.count ?? 0
  if (count === 0) return { title: 'Todavía no lo has visitado', last: null }
  const title = count === 1 ? 'Tú lo visitaste 1 vez' : `Tú lo visitaste ${count.toLocaleString('es-CO')} veces`
  if (!visits.lastAt) return { title, last: null }
  const at = new Date(visits.lastAt)
  const sameYear = at.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', year: 'numeric' }) ===
    now.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', year: 'numeric' })
  const day = at.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) })
  return { title, last: count === 1 ? `Fue el ${day}.` : `La última, el ${day}.` }
}

// Qué tan exacta quedó la ubicación de una persona (person.geoPrecision; ver google-maps.rules.ts en el
// servidor). Las aproximadas pueden quedar lejos de la casa: se ven distinto en el mapa y el Admin las
// puede poner a mano (punto 81).
export const PRECISION_LABELS = {
  exact: 'La casa',
  street: 'Solo la calle',
  barrio: 'Solo el barrio',
  city: 'Solo la ciudad',
  manual: 'Puesta en el mapa',
}
export const isApproximate = (person) => ['street', 'barrio', 'city'].includes(person?.geoPrecision)
