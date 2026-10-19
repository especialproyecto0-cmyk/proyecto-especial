// Barrios en la pantalla: la misma forma de escribirlos y compararlos que el
// servidor (backend-eve/src/neighborhoods/neighborhood-names.ts) — mayúscula
// y sin tildes; para comparar, además sin signos y con la Ñ como N.

const ACCENTED = 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛ'
const PLAIN = 'AAAAEEEEIIIIOOOOUUUU'
const MAX = 80

// "  el  Hipódromo " → "EL HIPODROMO"; vacío → ''
export function neighborhoodName(text) {
  if (text === null || text === undefined) return ''
  return String(text)
    .toUpperCase()
    .replace(/[ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛ]/g, (c) => PLAIN[ACCENTED.indexOf(c)])
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX)
    .trim()
}

export const neighborhoodKey = (text) =>
  neighborhoodName(text)
    .replace(/Ñ/g, 'N')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()

const byName = (a, b) => a.localeCompare(b, 'es', { numeric: true })

// Lo que se escribió, contra la lista: cada pedazo tiene que ser el comienzo
// de alguna palabra ("20 jul" → 20 DE JULIO, CIUDADELA 20 DE JULIO). Primero
// el que es igual, después los que empiezan así, después los demás.
// aliases: { llave: nombre bueno } — un nombre que se unió a otro.
export function matchNeighborhoods(query, names, aliases = {}, limit = 8) {
  const q = neighborhoodKey(query)
  if (!q) return []
  const tokens = q.split(' ')
  const ranked = []
  for (const name of names) {
    const k = neighborhoodKey(name)
    const words = k.split(' ')
    if (!tokens.every((t) => words.some((w) => w.startsWith(t)))) continue
    const rank = k === q ? 0 : k.startsWith(q) ? 1 : words[0].startsWith(tokens[0]) ? 2 : 3
    ranked.push({ name, rank })
  }
  ranked.sort((a, b) => a.rank - b.rank || byName(a.name, b.name))
  const out = ranked.map((r) => r.name)
  const alias = aliases[q]
  if (alias) return [alias, ...out.filter((n) => n !== alias)].slice(0, limit)
  return out.slice(0, limit)
}

// ¿Lo escrito ya está en la lista (igual o como alias)? → el nombre de la lista
export function listedNeighborhood(text, names, aliases = {}) {
  const k = neighborhoodKey(text)
  if (!k) return null
  return aliases[k] ?? names.find((n) => neighborhoodKey(n) === k) ?? null
}

// Para resaltar: [{ text, hit }] — el comienzo de cada palabra que coincide
export function highlightParts(name, query) {
  const tokens = neighborhoodKey(query).split(' ').filter(Boolean)
  const parts = []
  for (const [i, word] of name.split(' ').entries()) {
    const wk = neighborhoodKey(word)
    const t = tokens.filter((tk) => wk.startsWith(tk)).sort((a, b) => b.length - a.length)[0]
    const sep = i > 0 ? ' ' : ''
    if (t) parts.push({ text: sep, hit: false }, { text: word.slice(0, t.length), hit: true }, { text: word.slice(t.length), hit: false })
    else parts.push({ text: sep + word, hit: false })
  }
  return parts.filter((p) => p.text)
}

// Distancia de edición (cuántas letras cambian), para "¿Es EL HIPODROMO?"
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return row[b.length]
}

// Para el Super Admin: ¿a cuál de la lista se parece un barrio nuevo? Uno
// está dentro del otro con palabras completas (HIPODROMO ↔ EL HIPODROMO), es
// una abreviatura (20 JUL ↔ 20 DE JULIO) o cambian muy pocas letras (LA
// PRADRA ↔ LA PRADERA). El más parecido primero.
export function similarNeighborhood(name, names) {
  const k = neighborhoodKey(name)
  if (k.length < 4) return null
  const tokens = k.split(' ')
  let best = null
  for (const other of names) {
    const ok = neighborhoodKey(other)
    if (!ok || ok === k) continue
    const words = ok.split(' ')
    const contains = ` ${ok} `.includes(` ${k} `) || ` ${k} `.includes(` ${ok} `)
    const abbreviation = tokens.length > 1 && tokens.every((t) => words.some((w) => w.startsWith(t)))
    const d = distance(k, ok)
    const score = contains ? 0 : abbreviation ? 1 : d <= (k.length >= 8 ? 2 : 1) ? d + 1 : null
    if (score !== null && (!best || score < best.score || (score === best.score && byName(other, best.name) < 0)))
      best = { name: other, score }
  }
  return best?.name ?? null
}

// La vista previa del Excel: cuántos traen un barrio de la lista y cuáles no
// están (con cuántas filas cada uno, el más repetido primero)
export function excelNeighborhoods(rows, names, aliases = {}) {
  let listed = 0
  const missing = new Map()
  for (const row of rows) {
    const raw = row.BARRIO
    if (!neighborhoodKey(raw)) continue
    if (listedNeighborhood(raw, names, aliases)) {
      listed++
      continue
    }
    const name = neighborhoodName(raw)
    missing.set(name, (missing.get(name) ?? 0) + 1)
  }
  const unknown = [...missing].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || byName(a.name, b.name))
  return { listed, unknown, unknownRows: unknown.reduce((n, u) => n + u.count, 0) }
}
