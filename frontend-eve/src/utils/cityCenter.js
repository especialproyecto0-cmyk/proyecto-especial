import { municipalityKey, officialMunicipality } from './municipalities.js'

// Dónde arranca un mapa cuando todavía no hay un punto puesto (punto 81, ítem 1):
// en la ciudad, no en Bogotá. Primero, el centro de los puntos que ya están
// ubicados en esa ciudad (lo manda el servidor con la lista: la mediana, para que
// uno mal puesto no lo corra); si no hay, el de esta tabla; y si la ciudad no se
// conoce, Barranquilla, que es donde trabajan las campañas hoy.

export const BARRANQUILLA = [10.9685, -74.7813]

// Solo ciudades con un nombre que no se repite en otro departamento
// (Sabanalarga, por ejemplo, hay tres y no va).
const KNOWN = [
  ['BARRANQUILLA', 10.9685, -74.7813],
  ['SOLEDAD', 10.9184, -74.7646],
  ['MALAMBO', 10.8597, -74.7739],
  ['PUERTO COLOMBIA', 10.9878, -74.9547],
  ['GALAPA', 10.8975, -74.8853],
  ['BOGOTÁ', 4.65, -74.1],
  ['MEDELLÍN', 6.2442, -75.5812],
  ['CALI', 3.4516, -76.532],
  ['CARTAGENA DE INDIAS', 10.391, -75.4794],
  ['SANTA MARTA', 11.2408, -74.199],
  ['VALLEDUPAR', 10.4631, -73.2532],
  ['MONTERÍA', 8.7479, -75.8814],
  ['SINCELEJO', 9.3047, -75.3978],
  ['RIOHACHA', 11.5444, -72.9072],
  ['BUCARAMANGA', 7.1193, -73.1227],
  ['CÚCUTA', 7.8939, -72.5078],
  ['PEREIRA', 4.8133, -75.6961],
  ['IBAGUÉ', 4.4389, -75.2322],
  ['VILLAVICENCIO', 4.142, -73.6266],
]
const BY_KEY = new Map(KNOWN.map(([name, lat, lng]) => [municipalityKey(name), [lat, lng]]))

// La misma ciudad aunque se escriba distinto: «Bogota D.C.», «B/QUILLA», «barranquilla»
export function cityKey(city) {
  const text = String(city ?? '').trim()
  if (!text) return ''
  return municipalityKey(officialMunicipality(text) ?? text)
}

// El centro y qué tan cerca mostrarlo: { center, zoom }. `cities` es la lista que
// manda el servidor ({ city, lat, lng }, lat/lng null si no hay puntos ubicados).
export function cityCenter(city, cities = []) {
  const key = cityKey(city)
  if (key) {
    const placed = cities.find((c) => c.lat !== null && c.lat !== undefined && c.lng !== null && cityKey(c.city) === key)
    if (placed) return { center: [Number(placed.lat), Number(placed.lng)], zoom: 13 }
    const known = BY_KEY.get(key)
    if (known) return { center: known, zoom: 12 }
  }
  return { center: BARRANQUILLA, zoom: 11 }
}

// La ciudad con la que arranca un punto nuevo: la que se está mirando en la
// lista; si no, la que más puntos tiene; si no hay ninguno, Barranquilla.
export function startingCity(filterCity, cities = []) {
  if (filterCity) return filterCity
  const most = [...cities].sort((a, b) => b.count - a.count)[0]
  return most?.city ?? 'BARRANQUILLA'
}
