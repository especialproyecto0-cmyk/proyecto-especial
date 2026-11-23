// Orden de los informes: la misma regla en pantalla, en el PDF y en el Excel.
//
// Un orden se escribe como texto corto, igual que en la URL:
//   'apellido'    → por apellido, de la A a la Z
//   'total-desc'  → por total, de mayor a menor
// Cada informe define sus campos (fields):
//   { id, label, type: 'text' | 'number', get(row) → valor o [valores], dir?, dirLabels? }
//   type 'text'  → alfabético en español: Á = A, la Ñ después de la N, sin
//                  importar mayúsculas, y "MESA 2" antes de "MESA 10".
//   type 'number'→ cifras, cédulas y fechas: 9.876.543 va antes de 1.098.765.432
//                  (como texto quedaría al revés).
//   dir          → sentido al elegir el campo ('desc' para cantidades: los que más tienen primero).
//   dirLabels    → { asc, desc } cuando "A → Z" no dice nada (ej. Estado en censo).
// Lo vacío va siempre al final, ordenes como ordenes. Y al final de todo se
// desempata por cédula: el mismo informe sale siempre en el mismo orden, y dos
// impresiones de días distintos se pueden comparar fila por fila.

export const NONE = 'ninguno'

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true })

export function parseSpec(spec) {
  if (!spec || spec === NONE) return null
  const desc = spec.endsWith('-desc')
  return { id: desc ? spec.slice(0, -5) : spec, dir: desc ? 'desc' : 'asc' }
}

export function formatSpec(id, dir) {
  return dir === 'desc' ? `${id}-desc` : id
}

export function fieldOf(spec, fields) {
  const parsed = parseSpec(spec)
  return parsed ? fields.find((f) => f.id === parsed.id) : undefined
}

// El sentido con el que arranca un campo recién elegido.
export function initialSpec(field) {
  return formatSpec(field.id, field.dir ?? 'asc')
}

// words: en palabras, para el PDF — su letra no trae la flecha "→".
export function dirLabel(field, dir, { words = false } = {}) {
  if (field.dirLabels) return field.dirLabels[dir]
  if (field.type === 'number') {
    if (words) return dir === 'desc' ? 'mayor a menor' : 'menor a mayor'
    return dir === 'desc' ? '9 → 1' : '1 → 9' // corto, para que quepa en el celular
  }
  if (words) return dir === 'desc' ? 'de la Z a la A' : 'de la A a la Z'
  return dir === 'desc' ? 'Z → A' : 'A → Z'
}

const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

function compareOne(a, b, type, dir) {
  if (a === b) return 0 // lo mismo (ej. el mismo líder): no hace falta compararlo como texto
  const blankA = isBlank(a)
  const blankB = isBlank(b)
  if (blankA || blankB) return blankA === blankB ? 0 : blankA ? 1 : -1 // lo vacío al final, siempre
  const numbers = type === 'number' && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b))
  const c = numbers ? Number(a) - Number(b) : collator.compare(String(a), String(b))
  return dir === 'desc' ? -c : c
}

function compareKeys(a, b, type, dir) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const c = compareOne(a[i], b[i], type, dir)
    if (c !== 0) return c
  }
  return 0
}

// rows ordenadas por specs (['total-desc', 'nombre'], los vacíos o desconocidos
// se ignoran) y al final por tiebreak(row) — la cédula. No cambia el arreglo original.
// Lo que se compara de cada fila (su nombre, su total…) se calcula UNA vez por fila y no en cada
// comparación (punto 68): con 266 mil afiliados eran millones de veces armar el mismo nombre, y la
// pantalla se quedaba pegada 8 s en el computador y 47 s en el celular. El orden es el mismo.
export function sortRows(rows, specs, fields, tiebreak) {
  const levels = specs
    .map(parseSpec)
    .filter(Boolean)
    .map((s) => ({ field: fields.find((f) => f.id === s.id), dir: s.dir }))
    .filter((l) => l.field)
  if (tiebreak) levels.push({ field: { type: 'number', get: tiebreak }, dir: 'asc' })
  return rows
    .map((row, index) => ({ row, index, keys: levels.map(({ field }) => [field.get(row)].flat()) }))
    .sort((x, y) => {
      for (let i = 0; i < levels.length; i++) {
        const c = compareKeys(x.keys[i], y.keys[i], levels[i].field.type, levels[i].dir)
        if (c !== 0) return c
      }
      return x.index - y.index
    })
    .map((x) => x.row)
}

// "Total (mayor a menor), luego Nombre (de la A a la Z)" — para el encabezado del PDF.
export function describeSort(specs, fields) {
  return specs
    .map((spec) => {
      const field = fieldOf(spec, fields)
      return field ? `${field.label} (${dirLabel(field, parseSpec(spec).dir, { words: true })})` : null
    })
    .filter(Boolean)
    .join(', luego ')
}

// ---- Nombres ----

// ¿Se ordenó por apellido? (el primero entre apellido y nombre que aparezca)
// Entonces el nombre se muestra "PÉREZ GÓMEZ, ANA MARÍA", como en las listas de
// la Registraduría, para que el ojo lo encuentre donde lo busca.
export function lastNameFirst(specs) {
  const first = specs.map(parseSpec).find((s) => s && (s.id === 'apellido' || s.id === 'nombre'))
  return first?.id === 'apellido'
}

export function personName(person, byLastName = false) {
  if (!person) return ''
  const first = (person.firstName ?? '').trim()
  const last = (person.lastName ?? '').trim()
  if (byLastName && last) return first ? `${last}, ${first}` : last
  return `${first} ${last}`.trim()
}

// Apellido, Nombre y Cédula de una persona — los campos que tiene casi todo informe.
export function personFields(getPerson, getCedula) {
  return [
    { id: 'apellido', label: 'Apellido', type: 'text', get: (r) => [getPerson(r)?.lastName, getPerson(r)?.firstName] },
    { id: 'nombre', label: 'Nombre', type: 'text', get: (r) => [getPerson(r)?.firstName, getPerson(r)?.lastName] },
    { id: 'cedula', label: 'Cédula', type: 'number', get: getCedula },
  ]
}
