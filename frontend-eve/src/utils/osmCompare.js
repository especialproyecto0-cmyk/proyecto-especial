// Comparar Google con OpenStreetMap en la distancia a pie (docs/contexto.md, punto 45, BORRADOR).
// Corre en el navegador de quien lo usa: toma los afiliados ya medidos con Google y le pregunta a
// los servicios gratis de OpenStreetMap (Nominatim para la casa, OSRM a pie para el camino), de a
// una consulta por segundo como piden sus reglas. No guarda nada ni gasta Google.

export const OSM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search'
export const OSM_WALK_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/driving'
export const OSM_MAX = 200
export const OSM_GAP_MS = 1100

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// «CARRERA 2B #90-106» + municipio → «CARRERA 2B 90-106, Barranquilla, Colombia» (el # confunde a Nominatim)
export function osmQuery(row) {
  const address = String(row?.address ?? '')
    .replace(/#/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return [address, row?.municipality, 'Colombia'].filter(Boolean).join(', ')
}

// Qué tan exacta quedó la casa en OpenStreetMap, por el nivel del resultado (place_rank)
export function osmPrecision(result) {
  if (!result) return 'none'
  const rank = Number(result.place_rank ?? 0)
  if (rank >= 28) return 'exact'
  if (rank >= 26) return 'street'
  if (rank >= 17) return 'barrio'
  return 'city'
}

export const OSM_PRECISION_TEXT = {
  exact: 'Encontró la casa',
  street: 'Solo la calle',
  barrio: 'Solo el barrio',
  city: 'Solo la ciudad',
  none: 'No la encontró',
}

// Metros en línea recta entre dos puntos
export function gapMeters(a, b) {
  if (!a || !b) return null
  const R = 6371000
  const rad = (d) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)))
}

// Espera entre consultas: nunca dos en menos de `gap` ms
export function makePacer(gap = OSM_GAP_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now()) {
  let last = -Infinity
  return async () => {
    const wait = last + gap - now()
    if (wait > 0) await sleep(wait)
    last = now()
  }
}

// La casa en OpenStreetMap: { kind: 'found', point, precision } | { kind: 'none' } | { kind: 'error' }
export async function osmGeocode(row, fetchFn) {
  const url = `${OSM_SEARCH_URL}?format=jsonv2&limit=1&countrycodes=co&q=${encodeURIComponent(osmQuery(row))}`
  try {
    const res = await fetchFn(url, { headers: { Accept: 'application/json' } })
    if (!res.ok) return { kind: 'error' }
    const data = await res.json()
    const first = Array.isArray(data) ? data[0] : null
    if (!first) return { kind: 'none' }
    const point = { lat: Number(first.lat), lng: Number(first.lon) }
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return { kind: 'none' }
    return { kind: 'found', point, precision: osmPrecision(first) }
  } catch {
    return { kind: 'error' }
  }
}

// El camino a pie en OpenStreetMap: { kind: 'ok', meters, seconds } | { kind: 'none' } | { kind: 'error' }
export async function osmWalk(from, to, fetchFn) {
  const url = `${OSM_WALK_URL}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`
  try {
    const res = await fetchFn(url)
    if (!res.ok) return { kind: 'error' }
    const data = await res.json()
    const route = data?.code === 'Ok' ? data.routes?.[0] : null
    if (!route || !Number.isFinite(Number(route.distance))) return { kind: 'none' }
    return { kind: 'ok', meters: Math.round(Number(route.distance)), seconds: Math.round(Number(route.duration)) }
  } catch {
    return { kind: 'error' }
  }
}

// Un afiliado: el camino con los mismos puntos, su casa en OpenStreetMap y el camino desde esa casa
export async function compareRow(row, { fetchFn, pace }) {
  const out = {
    row,
    same: null,
    house: { kind: 'none', precision: 'none', gap: null },
    full: null,
    error: false,
  }
  await pace()
  const same = await osmWalk(row.home, row.placePoint, fetchFn)
  if (same.kind === 'error') out.error = true
  else if (same.kind === 'ok') out.same = { meters: same.meters, seconds: same.seconds }

  await pace()
  const geo = await osmGeocode(row, fetchFn)
  if (geo.kind === 'error') out.error = true
  if (geo.kind === 'found') {
    out.house = { kind: 'found', precision: geo.precision, gap: gapMeters(row.home, geo.point), point: geo.point }
    await pace()
    const full = await osmWalk(geo.point, row.placePoint, fetchFn)
    if (full.kind === 'error') out.error = true
    else if (full.kind === 'ok') out.full = { meters: full.meters, seconds: full.seconds }
  }
  return out
}

const needs = (meters, threshold) => (meters === null || meters === undefined ? null : meters > threshold)
const avg = (list) => (list.length ? Math.round(list.reduce((s, v) => s + v, 0) / list.length) : null)

// El resumen de lo comparado hasta ahora
export function summarize(results, threshold) {
  const same = results.filter((r) => r.same && r.row.walkMeters)
  const diffs = same.map((r) => r.same.meters - r.row.walkMeters)
  const pcts = same.map((r) => Math.abs(r.same.meters - r.row.walkMeters) / r.row.walkMeters)
  const biggest = same.reduce((best, r) => {
    const d = Math.abs(r.same.meters - r.row.walkMeters)
    return !best || d > best.diff ? { diff: d, row: r.row } : best
  }, null)
  const houses = { exact: 0, street: 0, barrio: 0, city: 0, none: 0 }
  for (const r of results) houses[r.house.precision ?? 'none']++
  const gaps = results.filter((r) => r.house.kind === 'found' && r.house.gap !== null).map((r) => r.house.gap)
  const full = results.filter((r) => r.full && r.row.walkMeters)
  return {
    compared: results.length,
    errors: results.filter((r) => r.error).length,
    same: {
      count: same.length,
      avgDiff: avg(diffs),
      avgAbs: avg(diffs.map(Math.abs)),
      avgPct: pcts.length ? Math.round((pcts.reduce((s, v) => s + v, 0) / pcts.length) * 100) : null,
      biggest,
      changes: same.filter((r) => needs(r.row.walkMeters, threshold) !== needs(r.same.meters, threshold)).length,
    },
    houses,
    houseGap: avg(gaps),
    full: {
      count: full.length,
      avgAbs: avg(full.map((r) => Math.abs(r.full.meters - r.row.walkMeters))),
      changes: full.filter((r) => needs(r.row.walkMeters, threshold) !== needs(r.full.meters, threshold)).length,
    },
  }
}

const decision = (meters, threshold) => (meters === null || meters === undefined ? '' : meters > threshold ? 'Necesita' : 'No necesita')
const minutes = (seconds) => (seconds === null || seconds === undefined ? '' : Math.max(1, Math.round(seconds / 60)))

// Las filas del Excel
export function excelRows(results, threshold) {
  return results.map(({ row, same, house, full }) => {
    const pct = same && row.walkMeters ? Math.round(((same.meters - row.walkMeters) / row.walkMeters) * 100) : ''
    return {
      Cédula: row.cedula,
      Nombre: row.name,
      Líder: row.leaderName ?? '',
      Dirección: row.address ?? '',
      Barrio: row.neighborhood ?? '',
      Municipio: row.municipality ?? '',
      Puesto: row.place ?? '',
      'Google a pie (m)': row.walkMeters ?? '',
      'Google (min)': minutes(row.walkSeconds),
      'OSM a pie, mismos puntos (m)': same?.meters ?? '',
      'OSM (min)': minutes(same?.seconds),
      'Diferencia (m)': same ? same.meters - row.walkMeters : '',
      'Diferencia (%)': pct,
      'Casa en OSM': OSM_PRECISION_TEXT[house.precision ?? 'none'],
      'Casa: metros entre Google y OSM': house.gap ?? '',
      'Todo OSM a pie (m)': full?.meters ?? '',
      [`Google (límite ${n(threshold)} m)`]: decision(row.walkMeters, threshold),
      'OSM, mismos puntos': decision(same?.meters, threshold),
      'Todo OSM': decision(full?.meters, threshold),
    }
  })
}

// «+120 m (+15 %)» · «−80 m (−9 %)»
export function diffText(osmMeters, googleMeters) {
  if (osmMeters === null || osmMeters === undefined || !googleMeters) return '—'
  const d = osmMeters - googleMeters
  const pct = Math.round((d / googleMeters) * 100)
  const sign = d > 0 ? '+' : d < 0 ? '−' : ''
  return `${sign}${n(Math.abs(d))} m (${sign}${Math.abs(pct)} %)`
}
