import { allColombianCities, colombiaDepartments } from './colombiaCities.js'

// La ciudad de una persona: siempre una de la lista de municipios
// (colombiaCities.js), sin importar tildes, mayúsculas ni variantes comunes
// ("Bogota D.C.", "B/QUILLA", "Cartagena", "Soledad, Atlántico"). Es la misma
// lógica del servidor (backend-eve/src/shared/municipalities.ts), que además
// guarda para revisar lo que no reconoce (Super Admin › Barrios y ciudades).
// Solo el Super Admin agrega ciudades a la lista (las «agregadas», ver
// setAddedMunicipalities). El campo Ciudad (pages/CityField.jsx) no deja
// guardar una que no esté, y en los Excel se decide antes de subir.

// Sin tildes, en mayúsculas, solo letras y números separados por un espacio
export function municipalityKey(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}

const BY_KEY = new Map(allColombianCities.map((name) => [municipalityKey(name), name]))
const OFFICIAL = new Set(allColombianCities)
const DEPARTMENT_KEYS = colombiaDepartments.map((d) => municipalityKey(d.name))
const KEYED = allColombianCities.map((name) => ({ name, key: municipalityKey(name) }))

// Las que agregó el Super Admin: cuentan igual que las de la lista. Llegan con
// GET /system/cities (ver hooks/useCityOptions.js) y quedan en el equipo.
let added = { names: new Set(), byKey: new Map(), keyed: [] }

export function setAddedMunicipalities(names = []) {
  const list = [...new Set((Array.isArray(names) ? names : []).filter((n) => typeof n === 'string' && n.trim()))]
  added = {
    names: new Set(list),
    byKey: new Map(list.map((name) => [municipalityKey(name), name])),
    keyed: list.map((name) => ({ name, key: municipalityKey(name) })),
  }
}

export const addedMunicipalities = () => [...added.names]

const isListed = (name) => OFFICIAL.has(name) || added.names.has(name)
const allKeyed = () => (added.keyed.length ? [...KEYED, ...added.keyed] : KEYED)

// Nombres de uso común que no son el de la lista
const ALIASES = new Map(
  [
    ['BOGOTA D C', 'BOGOTÁ'],
    ['SANTAFE DE BOGOTA', 'BOGOTÁ'],
    ['SANTA FE DE BOGOTA', 'BOGOTÁ'],
    ['B QUILLA', 'BARRANQUILLA'],
    ['BQUILLA', 'BARRANQUILLA'],
    ['BARRANQ', 'BARRANQUILLA'],
    ['CARTAGENA', 'CARTAGENA DE INDIAS'],
    ['C GENA', 'CARTAGENA DE INDIAS'],
    ['CTGENA', 'CARTAGENA DE INDIAS'],
    ['SANTIAGO DE CALI', 'CALI'],
    ['SAN JOSE DE CUCUTA', 'CÚCUTA'],
    ['MOMPOX', 'MOMPÓS'],
    ['SANTA CRUZ DE MOMPOX', 'MOMPÓS'],
    ['SANTIAGO DE TOLU', 'TOLÚ'],
    ['SAN ANDRES ISLA', 'SAN ANDRÉS'],
    ['SAN ANDRES ISLAS', 'SAN ANDRÉS'],
    ['SAN ANDRES DE TUMACO', 'TUMACO'],
  ].map(([alias, name]) => [municipalityKey(alias), name]),
)

// Formas de leer lo escrito, de la más literal a la más libre
function readings(text) {
  const key = municipalityKey(text)
  // Lo de antes de una coma, un guion o un paréntesis ("SOLEDAD, ATLÁNTICO")
  const head = municipalityKey(text.split(/[,(–-]/)[0])
  const out = [key, head]
  for (const k of [key, head]) {
    // Abreviaturas al comienzo
    out.push(k.replace(/^PTO /, 'PUERTO ').replace(/^STA /, 'SANTA ').replace(/^STO /, 'SANTO ').replace(/^SN /, 'SAN '))
    // Sin «D.C.», «D.E.», «D.T. y C.», «Distrito Capital»… al final
    out.push(k.replace(/ (D( [A-Z])+|DC|DE|DT|DISTRITO( [A-Z]+)*)$/, ''))
    // Sin el departamento al final ("SOLEDAD ATLANTICO")
    for (const d of DEPARTMENT_KEYS) if (k.endsWith(` ${d}`)) out.push(k.slice(0, -d.length - 1))
  }
  return out
}

// El nombre oficial, o null si no se reconoce (o está vacío)
export function officialMunicipality(text) {
  if (text === null || text === undefined) return null
  // Tal cual primero: CHIMA (Santander) y CHIMÁ (Córdoba) solo se distinguen por la tilde
  const exact = String(text).trim().toUpperCase().replace(/\s+/g, ' ')
  if (isListed(exact)) return exact
  for (const k of readings(String(text))) {
    if (!k) continue
    const hit = BY_KEY.get(k) ?? ALIASES.get(k) ?? added.byKey.get(k)
    if (hit) return hit
  }
  return null
}

// Lo que impide guardar: una ciudad escrita que no es de la lista (vacía sí se puede)
export function municipalityProblem(text) {
  if (!String(text ?? '').trim()) return null
  return officialMunicipality(text) ? null : 'Escoge la ciudad de la lista'
}

// Cuántas letras cambian de una a otra (se rinde pasado `max`)
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, row[j])
    }
    if (best > max) return max + 1
    prev = row
  }
  return prev[b.length]
}

// La ciudad de la lista más parecida (para «¿Quisiste decir…?»): hasta 2
// letras de diferencia (1 en nombres de 5 letras o menos)
export function suggestMunicipality(text) {
  const official = officialMunicipality(text)
  if (official) return official
  const key = municipalityKey(text)
  if (key.length < 3) return null
  const max = key.length <= 5 ? 1 : 2
  let best = null
  let bestDistance = max + 1
  for (const { name, key: k } of allKeyed()) {
    const d = distance(k, key, max)
    if (d < bestDistance) {
      best = name
      bestDistance = d
    }
  }
  return best
}

const byName = (a, b) => a.localeCompare(b, 'es')

// Las ciudades para mostrar mientras se escribe: las que tienen palabras que
// empiezan como lo escrito, primero las de `first` (la de la campaña, las
// recientes). Sin escribir nada, solo las de `first`.
export function matchMunicipalities(query, first = [], limit = 6) {
  const preferred = [...new Set(first.map(officialMunicipality).filter(Boolean))]
  const q = municipalityKey(query)
  if (!q) return preferred.slice(0, limit)
  const tokens = q.split(' ')
  const ranked = []
  for (const { name, key } of allKeyed()) {
    const words = key.split(' ')
    if (!tokens.every((t) => words.some((w) => w.startsWith(t)))) continue
    const rank = key === q ? 0 : key.startsWith(q) ? 1 : words[0].startsWith(tokens[0]) ? 2 : 3
    ranked.push({ name, rank: rank * 2 + (preferred.includes(name) ? 0 : 1) })
  }
  ranked.sort((a, b) => a.rank - b.rank || byName(a.name, b.name))
  const out = ranked.map((r) => r.name)
  // Una variante conocida («Cartagena», «B/QUILLA») trae la suya de primera
  const known = officialMunicipality(query)
  if (known) return [known, ...out.filter((n) => n !== known)].slice(0, limit)
  return out.slice(0, limit)
}

// Las últimas ciudades escogidas en este equipo (para ponerlas de primero)
const RECENT_KEY = 'eve:ciudadesRecientes'
const RECENT_MAX = 5

export function recentMunicipalities(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter(isListed) : []
  } catch {
    return []
  }
}

export function rememberMunicipality(name, storage = globalThis.localStorage) {
  if (!isListed(name)) return
  try {
    const list = [name, ...recentMunicipalities(storage).filter((n) => n !== name)].slice(0, RECENT_MAX)
    storage?.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {
    // sin almacenamiento: no se recuerdan
  }
}

// Las ciudades de un Excel antes de subirlo (Cargas del Admin y el Excel del
// digitador): cuántas filas traen una de la lista (o una variante que se
// reconoce) y cuáles no, agrupadas (una decisión por ciudad aunque sean mil
// filas), con la más parecida para dejarla escogida. pick: de dónde sale la
// ciudad de cada fila.
export function excelMunicipalities(rows, pick = (row) => row.CIUDAD ?? row.MUNICIPIO) {
  let listed = 0
  const missing = new Map()
  for (const row of rows) {
    const raw = pick(row)
    const key = municipalityKey(raw)
    if (!key) continue
    if (officialMunicipality(raw)) {
      listed++
      continue
    }
    const seen = missing.get(key)
    if (seen) seen.count++
    else missing.set(key, { key, name: String(raw).trim().toUpperCase().replace(/\s+/g, ' '), count: 1, suggestion: suggestMunicipality(raw) })
  }
  const unknown = [...missing.values()].sort((a, b) => b.count - a.count || byName(a.name, b.name))
  return { listed, unknown, unknownRows: unknown.reduce((n, u) => n + u.count, 0) }
}

// Lo decidido para cada una que no es de la lista. choices guarda lo que
// cambió quien sube: { llave: lo escrito en el campo | null (sin ciudad) }; si
// no tocó una, vale la más parecida. Devuelve la ciudad de la lista, null (sin
// ciudad) o undefined (falta decidir).
export function cityDecision(item, choices) {
  const value = item.key in choices ? choices[item.key] : (item.suggestion ?? '')
  if (value === null) return null
  return officialMunicipality(value) ?? undefined
}

// Cuántas faltan por decidir
export const undecidedCities = (unknown, choices) => unknown.filter((u) => cityDecision(u, choices) === undefined).length

// Lo que se manda al subir: { llave: ciudad | null }, solo las decididas
export function cityChoicesFor(unknown, choices) {
  const out = {}
  for (const u of unknown) {
    const decision = cityDecision(u, choices)
    if (decision !== undefined) out[u.key] = decision
  }
  return out
}

// La ciudad de una fila con lo decidido (igual que chosenMunicipality del servidor):
// sin ciudad → undefined; lo de la lista o lo no decidido, igual
export function chosenMunicipality(text, choices) {
  if (!text || officialMunicipality(text)) return text
  const key = municipalityKey(text)
  return key in choices ? (choices[key] ?? undefined) : text
}
