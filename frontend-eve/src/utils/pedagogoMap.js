// Mapa de «Dónde están los Pedagogos» (punto 93): las iniciales que van dentro de
// cada bolita, el nombre corto que sale al lado («Ver nombres») y el orden de la
// lista de al lado. Aparte del componente para poder probarlo.
import { titleCaseName } from './homeSummary.js'

export const ONLINE_THRESHOLD_MS = 90_000 // mismo umbral que CredentialsPanel.jsx (latido cada 30 s, con margen)
const SHOW_NAMES_KEY = 'eve.pedagogoMap.showNames'

// Palabras que van pegadas al apellido («de la Hoz») y no cuentan para las iniciales
const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y'])

function words(text) {
  return String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

function isParticle(word) {
  return PARTICLES.has(word.toLocaleLowerCase('es'))
}

// «DE LA HOZ GÓMEZ» → «DE LA HOZ»: el primer apellido con lo que lleva delante
function firstSurname(lastName) {
  const parts = words(lastName)
  const end = parts.findIndex((w) => !isParticle(w))
  return end === -1 ? parts.join(' ') : parts.slice(0, end + 1).join(' ')
}

// Primera letra o número de una palabra (sin signos sueltos)
function firstLetter(word) {
  const m = String(word ?? '').match(/[\p{L}\p{N}]/u)
  return m ? m[0].toLocaleUpperCase('es') : ''
}

// «ANA MARÍA» «GÓMEZ PÉREZ» → «AG»; «LUZ» «DE LA HOZ» → «LH»
export function initialsOf(person) {
  const first = words(person?.firstName).find((w) => !isParticle(w))
  const last = words(person?.lastName).find((w) => !isParticle(w))
  return firstLetter(first) + firstLetter(last) || '?'
}

// Nombre y primer apellido, con mayúscula inicial: «Ana Gómez», «Luz de la Hoz»
export function shortName(person) {
  const first = words(person?.firstName)[0] ?? ''
  return titleCaseName(`${first} ${firstSurname(person?.lastName)}`) || 'Sin nombre'
}

// Nombre completo con mayúscula inicial: «Ana María Gómez Pérez»
export function longName(person) {
  return titleCaseName(`${person?.firstName ?? ''} ${person?.lastName ?? ''}`) || 'Sin nombre'
}

export function isOnline(pedagogo, now = Date.now()) {
  if (!pedagogo?.lastSeenAt) return false
  return now - new Date(pedagogo.lastSeenAt).getTime() < ONLINE_THRESHOLD_MS
}

// El letrero de cada bolita: el nombre corto, y si dos se llaman igual, el
// nombre completo de esos dos (dos «Ana Gómez» en el mapa no dicen nada)
export function mapLabels(locations) {
  const count = new Map()
  for (const p of locations) {
    const key = shortName(p.person).toLocaleLowerCase('es')
    count.set(key, (count.get(key) ?? 0) + 1)
  }
  const labels = new Map()
  for (const p of locations) {
    const short = shortName(p.person)
    labels.set(p.personCedula, count.get(short.toLocaleLowerCase('es')) > 1 ? longName(p.person) : short)
  }
  return labels
}

// La lista de al lado: primero los que están en línea; dentro de cada grupo, por nombre
export function sortForList(items) {
  return [...items].sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1
    return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
  })
}

// «1 pedagogo», «8 pedagogos»
export function pedagogosText(total) {
  return total === 1 ? '1 pedagogo' : `${total} pedagogos`
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

// Tamaño de la bolita en el mapa (la escogida, más grande)
export function pinSize(selected) {
  return selected ? 38 : 30
}

// Lo de adentro de la bolita: las iniciales, el nombre al lado (se ve con «Ver
// nombres», o al pasar el mouse: lo maneja index.css) y, para quien usa lector
// de pantalla, el nombre completo y si está en línea. Leaflet lo pone como HTML:
// todo va escapado.
export function pinHtml({ initials, label, name, online, selected }) {
  const pin = ['eve-pin', online ? 'eve-pin--online' : 'eve-pin--offline', selected ? 'eve-pin--selected' : ''].filter(Boolean).join(' ')
  const tag = selected ? 'eve-pin-name eve-pin-name--selected' : 'eve-pin-name'
  const state = online ? 'en línea' : 'desconectado'
  return (
    `<span class="${pin}" aria-hidden="true">${escapeHtml(initials)}</span>` +
    `<span class="${tag}" aria-hidden="true">${escapeHtml(label)}</span>` +
    `<span class="eve-pin-sr">${escapeHtml(`${name}, ${state}`)}</span>`
  )
}

// «Ver nombres»: prendido de entrada; el equipo recuerda si lo apagaron
export function readShowNames() {
  try {
    return localStorage.getItem(SHOW_NAMES_KEY) !== 'off'
  } catch {
    return true
  }
}

export function saveShowNames(on) {
  try {
    localStorage.setItem(SHOW_NAMES_KEY, on ? 'on' : 'off')
  } catch {
    // sin dónde guardar (modo privado): solo dura mientras la pantalla esté abierta
  }
}
