// Transporte › Distancia al puesto, a pie como en Google Maps (docs/contexto.md, punto 44;
// backend transport-walk.service.ts): textos de la pantalla.

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// «800 m» · «1,4 km»
export function metersText(meters) {
  if (meters === null || meters === undefined) return '—'
  if (meters < 1000) return `${n(Math.round(meters))} m`
  return `${(meters / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} km`
}

// «12 min» · «1 h 5 min»
export function minutesText(seconds) {
  if (seconds === null || seconds === undefined) return ''
  const min = Math.max(1, Math.round(seconds / 60))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const rest = min % 60
  return rest ? `${h} h ${rest} min` : `${h} h`
}

// «800 m · 12 min»
export function walkText(meters, seconds) {
  if (meters === null || meters === undefined) return '—'
  const min = minutesText(seconds)
  return min ? `${metersText(meters)} · ${min}` : metersText(meters)
}

// «US$0» · «US$1.040» · «US$0,40»
export function usdText(value) {
  const v = Number(value ?? 0)
  return `US$${v.toLocaleString('es-CO', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`
}

export const THRESHOLDS = [500, 1000, 1500, 2000]

// Cada estado, con su texto y su color (ver Badge de transportUi.jsx)
export const WALK_STATES = {
  needs: { label: 'Necesita', tone: 'bad' },
  ok: { label: 'No necesita', tone: 'ok' },
  check: { label: 'Revisa la dirección', tone: 'warn' },
  no_census: { label: 'Sin puesto', tone: 'gray' },
  no_place: { label: 'Puesto sin ubicar', tone: 'gray' },
  no_address: { label: 'Sin dirección', tone: 'gray' },
  no_route: { label: 'Sin camino', tone: 'gray' },
  pending: { label: 'Falta medir', tone: 'blue' },
}

// En qué orden salen los filtros
export const STATE_ORDER = ['needs', 'ok', 'check', 'no_place', 'pending', 'no_address', 'no_census', 'no_route']

// Por qué hay que revisar la dirección: lo que encontró Google
export const REASONS = {
  street: 'Solo encontró la calle',
  barrio: 'Solo el barrio',
  city: 'Solo la ciudad',
  none: 'No la encontró',
}

export function reasonOf(row) {
  if (!row?.home) return 'none'
  return REASONS[row.precision] ? row.precision : 'none'
}

// «Ver la ruta»: Google Maps con el camino a pie (no cuesta)
export function routeUrl(home, place) {
  if (!home || !place) return null
  return `https://www.google.com/maps/dir/?api=1&origin=${home.lat},${home.lng}&destination=${place.lat},${place.lng}&travelmode=walking`
}

// «Buscarlo en Google Maps ↗» (punto 44): la búsqueda de Google Maps con el nombre y la
// dirección que haya, para mirar dónde queda y ponerlo a mano en el mapa. No cuesta.
export function searchUrl(parts) {
  const text = (parts ?? [])
    .map((p) => String(p ?? '').trim())
    .filter(Boolean)
    .join(', ')
  return text ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}` : null
}

// La línea de lo gratis o del tope: «Solo lo gratis: te quedan 7.850 caminos y 9.344 casas este mes»
export function googleLine(google) {
  if (!google) return ''
  if (!google.enabled) return 'El Super Admin tiene apagado Google Maps para esta campaña.'
  const free = google.freeLeft ?? {}
  const left = `te quedan ${n(free.route)} caminos y ${n(free.geocode)} casas gratis este mes`
  if (google.mode === 'budget') return `Con tope de ${usdText(google.budgetUsd)} al mes (llevan ${usdText(google.spentUsd)}): ${left}`
  return `Solo lo gratis: ${left}`
}

// Antes de calcular: lo que va a pasar con lo que queda este mes
export function calcOutlook(summary) {
  const g = summary?.google ?? {}
  const toLocate = summary?.toLocate ?? 0
  const toMeasure = summary?.toMeasure ?? 0
  const can = g.can ?? { geocode: toLocate, route: toMeasure }
  const fits = can.geocode >= toLocate && can.route >= toMeasure
  return {
    toLocate,
    toMeasure,
    cost: g.costUsd ?? 0,
    free: g.freeLeft ?? {},
    fits,
    mode: g.mode ?? 'free',
    nothing: toLocate === 0 && toMeasure === 0,
  }
}

// El progreso de una corrida: «2.300 de 5.500»
export function progressText(done, total) {
  return `${n(done)} de ${n(total)}`
}
