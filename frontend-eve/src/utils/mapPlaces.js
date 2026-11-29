import { cleanLocality } from './mapEncoding.js'
import { sinceText } from './sinceText.js'
import { hasWords, searchMatcher, searchText, searchWords } from './search.js'

// Mapa de planeación (punto 55): buscar un colegio, filtrar y ordenar la lista, el texto
// de «Cubierto» y el Excel de puestos. Todo con los puestos que ya llegaron al mapa: los
// que tienen afiliados y, aparte, los colegios de la ciudad sin afiliados (empty: true).

// «José» = «jose» = «JOSE»: sin tildes, sin mayúsculas, sin espacios de más
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

// La localidad como se lee («LOCALIDAD SUROCCIDENTE» → «Suroccidente»), o el municipio
export const localityOf = (place) => cleanLocality(place.locality) || place.municipality || ''

// Dónde queda: dirección, localidad y municipio, sin repetir («BARRANQUILLA · BARRANQUILLA»)
export function placeWhere(place) {
  const parts = [place.address, cleanLocality(place.locality), place.municipality].filter(Boolean)
  return parts.filter((part, i) => parts.findIndex((p) => normalize(p) === normalize(part)) === i).join(' · ')
}

// Mientras se escribe: primero los nombres que empiezan así, después los que tienen cada
// palabra escrita al comienzo de una de sus palabras («ie jos» → «IE SAN JOSÉ»), después
// los que lo tienen en cualquier parte del nombre y al final los que lo tienen en la
// dirección. Con afiliados antes que sin, y por nombre.
export function searchPlaces(places, term, limit = 8) {
  const q = normalize(term)
  if (!q) return []
  const typed = q.split(' ')
  const asked = searchWords(term)
  const ranked = []
  for (const place of places) {
    const name = normalize(place.name)
    const words = name.split(' ')
    let rank
    if (name.startsWith(q)) rank = 0
    else if (typed.every((t) => words.some((word) => word.startsWith(t)))) rank = 1
    else if (hasWords(asked, searchText(place.name))) rank = 2
    else if (hasWords(asked, searchText(place.name, place.address))) rank = 3
    else continue
    ranked.push({ place, rank })
  }
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(Boolean(a.place.empty)) - Number(Boolean(b.place.empty)) ||
      String(a.place.name).localeCompare(b.place.name, 'es'),
  )
  return ranked.slice(0, limit).map((r) => ({ ...r.place, byAddress: r.rank === 3 }))
}

// Los filtros de la lista y del mapa: cubierto o no, localidad, y lo que se escribió
export function filterPlaces(places, { cover = 'all', locality = '', search = '' } = {}) {
  const match = searchMatcher(search)
  return places.filter((p) => {
    if (cover === 'covered' && !p.covered) return false
    if (cover === 'uncovered' && p.covered) return false
    if (locality && !inLocality(p, locality)) return false
    if (match && !match(p.name, p.address, p.municipality)) return false
    return true
  })
}

export const ORDERS = [
  { value: 'count', label: 'Más afiliados' },
  { value: 'coverage', label: 'Cobertura más baja' },
  { value: 'name', label: 'Nombre' },
]

const byName = (a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'es')

// Más afiliados; cobertura más baja (los que no tienen dato de votantes, al final); nombre
export function sortPlaces(places, order = 'count') {
  const list = [...places]
  if (order === 'name') return list.sort(byName)
  if (order === 'coverage')
    return list.sort((a, b) => {
      const ca = a.registeredVoters ? (a.count ?? 0) / a.registeredVoters : Infinity
      const cb = b.registeredVoters ? (b.count ?? 0) / b.registeredVoters : Infinity
      return ca - cb || byName(a, b)
    })
  return list.sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || byName(a, b))
}

// Las localidades de los puestos, para el filtro
export function localitiesOf(places) {
  return [...new Set(places.map(localityOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
}

// El filtro de localidad (punto 83, n.º 6): «municipio:BARRANQUILLA» es todo el municipio; si no, una localidad
export const MUNICIPALITY_PREFIX = 'municipio:'
export function inLocality(place, value) {
  if (value.startsWith(MUNICIPALITY_PREFIX)) return normalize(place.municipality) === normalize(value.slice(MUNICIPALITY_PREFIX.length))
  return localityOf(place) === value
}

// Las localidades agrupadas por municipio, para el filtro: [{ municipality, label, localities }]. Las de un
// municipio sin localidades (o que se llaman como él) no se repiten: basta «Todo Soledad».
export function localityGroups(places) {
  const groups = new Map()
  for (const place of places) {
    if (!place.municipality) continue
    const key = normalize(place.municipality)
    let group = groups.get(key)
    if (!group) {
      group = { municipality: place.municipality, label: cleanLocality(place.municipality), localities: new Set() }
      groups.set(key, group)
    }
    const locality = localityOf(place)
    if (locality && normalize(locality) !== key) group.localities.add(locality)
  }
  return [...groups.values()]
    .map((g) => ({ ...g, localities: [...g.localities].sort((a, b) => a.localeCompare(b, 'es')) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'))
}

// «Lo marcó Ana Pérez · ayer a las 4:10 p. m.» — quién cambió «Cubierto» por última vez.
// Los que venían de antes (cuando era de toda la plataforma) no tienen nombre: nada.
export function coveredText(place, now = new Date()) {
  if (!place.coveredBy) return ''
  const when = place.coveredAt ? ` · ${sinceText(place.coveredAt, now)}` : ''
  return `${place.covered ? 'Lo marcó' : 'Lo quitó'} ${place.coveredBy}${when}`
}

// Cómo llegar al puesto (Google Maps, en la app del celular si la tiene)
export function directionsUrl(place) {
  return `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`
}

// El Excel de puestos: una fila por puesto, los que se ven con los filtros de ahora
export const PLACE_EXCEL_COLUMNS = [
  'Puesto',
  'Dirección',
  'Localidad',
  'Municipio',
  'Afiliados',
  'Votantes',
  'Cobertura %',
  'Fotos subidas',
  'Fotos aprobadas',
  'Cubierto',
  'Marcado por',
  'Fecha',
  'Nota',
]

const dateText = (iso) => (iso ? new Date(iso).toLocaleDateString('es-CO', { timeZone: 'America/Bogota' }) : '')

export function placeExcelRows(places, { photos = true } = {}) {
  return places.map((p) => {
    const row = {
      Puesto: p.name ?? '',
      Dirección: p.address ?? '',
      Localidad: localityOf(p),
      Municipio: p.municipality ?? '',
      Afiliados: p.count ?? 0,
      Votantes: p.registeredVoters ?? '',
      'Cobertura %': p.registeredVoters ? (p.coveragePercent ?? 0) : '',
      'Fotos subidas': p.uploaded ?? 0,
      'Fotos aprobadas': p.approved ?? 0,
      Cubierto: p.covered ? 'Sí' : 'No',
      'Marcado por': p.coveredBy ?? '',
      Fecha: dateText(p.coveredAt),
      Nota: p.note ?? '',
    }
    if (!photos) {
      delete row['Fotos subidas']
      delete row['Fotos aprobadas']
    }
    return row
  })
}

export async function downloadPlacesExcel(places, { photos = true } = {}) {
  const XLSX = await import('xlsx')
  const header = PLACE_EXCEL_COLUMNS.filter((c) => photos || !c.startsWith('Fotos'))
  const sheet = XLSX.utils.json_to_sheet(placeExcelRows(places, { photos }), { header })
  sheet['!cols'] = header.map((c) => ({ wch: c === 'Puesto' || c === 'Nota' ? 36 : c === 'Dirección' ? 28 : 14 }))
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'Puestos')
  XLSX.writeFile(workbook, 'puestos.xlsx')
}

// Los afiliados de un puesto, por coordinador y por líder (la ficha del puesto). Los que
// no tienen coordinador van juntos al final. Con lo que se escribe en el buscador de la
// ficha: nombre del afiliado o del líder, o la mesa.
export function groupAffiliates(affiliates, term = '') {
  const q = normalize(term)
  const match = searchMatcher(term)
  const shown = match
    ? affiliates.filter((a) => match(a.firstName, a.lastName, a.leader?.name) || String(a.mesa ?? '') === q.replace(/^mesa /, ''))
    : affiliates
  const coordinators = new Map()
  for (const a of shown) {
    const cKey = a.coordinator?.cedula ?? ''
    let c = coordinators.get(cKey)
    if (!c) {
      c = { key: cKey, name: a.coordinator?.name ?? '', count: 0, leaders: new Map() }
      coordinators.set(cKey, c)
    }
    c.count += 1
    const lKey = a.leader?.cedula ?? ''
    let l = c.leaders.get(lKey)
    if (!l) {
      l = { key: lKey, name: a.leader?.name ?? '', affiliates: [] }
      c.leaders.set(lKey, l)
    }
    l.affiliates.push(a)
  }
  const byCount = (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es')
  return [...coordinators.values()]
    .map((c) => ({
      ...c,
      leaders: [...c.leaders.values()]
        .map((l) => ({ ...l, count: l.affiliates.length }))
        .sort((a, b) => (a.key === '') - (b.key === '') || byCount(a, b)),
    }))
    .sort((a, b) => (a.key === '') - (b.key === '') || byCount(a, b))
}
