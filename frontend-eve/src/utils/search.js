// Buscar como busca la gente (docs/contexto.md, punto 75). Lo usan todos los buscadores de la app:
// - palabra por palabra y en cualquier orden: «ana robles», «robles ana» y «patri rob» encuentran a
//   «Ana Patricia Robles»;
// - sin tildes ni mayúsculas, en los dos sentidos: «gomez» encuentra «Gómez» y «pena», «Peña»;
// - la cédula o el celular con o sin puntos, guiones o espacios («1.045.685» = «1045685»), o un pedazo
//   (con letras al lado, solo los puntos: «ana 1.045»; «calle 72-15» o «punto 49-1» se buscan con su guion);
// - «de», «la», «del», «los»… no cuentan si hay otras palabras: «maria de la cruz» encuentra a
//   «María de la Cruz» y a «María Cruz».
// Cada palabra puede estar en cualquiera de los datos que se le pasan (nombre, cédula, usuario, barrio…).
// El servidor busca igual (backend-eve/src/people/person-search.ts, searchWords).

export function foldText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

const CONNECTORS = new Set(['de', 'del', 'la', 'las', 'los', 'y'])
// Nadie busca con más; un texto pegado de cientos de palabras no se vuelve cientos de comparaciones
export const MAX_WORDS = 8

// Un número escrito con puntos («1.045.685»), junto. Los guiones no: en una dirección o un nombre son parte
// de lo escrito («72-15», «49-1»)
const joinDigits = (text) => text.replace(/(\d)\.(?=\d)/g, '$1')

// Las palabras que se buscan, ya sin tildes ni mayúsculas
export function searchWords(query) {
  const q = foldText(query).trim()
  if (!q) return []
  // Solo números (con puntos, guiones o espacios): una cédula o un celular, todo junto
  if (/\d/.test(q) && /^[\d\s.-]+$/.test(q)) return [q.replace(/[\s.-]/g, '')]
  const words = joinDigits(q).split(/\s+/).filter(Boolean)
  const meaningful = words.filter((w) => !CONNECTORS.has(w))
  return (meaningful.length > 0 ? meaningful : words).slice(0, MAX_WORDS)
}

// El texto donde se busca: los datos juntos, sin tildes ni mayúsculas y los números con puntos, juntos
export function searchText(...texts) {
  return joinDigits(foldText(texts.filter((t) => t != null && t !== '').join(' ')))
}

// ¿Están todas las palabras en el texto (ya armado con searchText)?
export const hasWords = (words, text) => words.every((w) => text.includes(w))

// Para filtrar muchas filas con la misma búsqueda: arma las palabras una vez.
// Devuelve null si no hay nada que buscar (se muestran todas).
export function searchMatcher(query) {
  const words = searchWords(query)
  if (words.length === 0) return null
  return (...texts) => hasWords(words, searchText(...texts))
}

// Una sola fila: ¿coincide con lo buscado? (sin nada buscado, sí)
export function matchesWords(query, ...texts) {
  const match = searchMatcher(query)
  return !match || match(...texts)
}

// Filtra una lista; textsOf(item) da los datos de cada fila donde se busca (un texto o varios)
export function filterBySearch(items, query, textsOf) {
  const match = searchMatcher(query)
  if (!match) return items
  return items.filter((item) => {
    const texts = textsOf(item)
    return Array.isArray(texts) ? match(...texts) : match(texts)
  })
}
