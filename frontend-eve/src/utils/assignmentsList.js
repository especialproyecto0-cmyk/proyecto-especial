import { matchesWords } from './search.js'
// Ayudas de las listas de Asignaciones (Pedagogía de Líderes y de Afiliados).

// ¿Algún texto contiene la búsqueda? (q ya viene en minúsculas)
// Lo buscado en alguno de los textos (el nombre de una persona, una cédula…), palabra por palabra
// y sin tildes (utils/search.js)
export const matches = (q, ...texts) => texts.some((t) => matchesWords(q, t))

// Orden por nombre en español, sin importar mayúsculas ni tildes.
export const byName = (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })
