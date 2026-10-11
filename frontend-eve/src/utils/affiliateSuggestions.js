// Sugerido por barrio de Pedagogía de Afiliados. leaders viene de
// GET /affiliate-pedagogy/leaders-by-neighborhood?q=&roundId=: cada líder con
// el barrio donde tiene más afiliados de los buscados (neighborhood), cuántos
// (matching) de cuántos (total), y en la ronda elegida quién lo trabaja
// (pedagogo) o la ronda más nueva en la que ya está (closedBy).

// Se le puede asignar pedagogo en esta ronda: nadie lo tiene y no pasó a otra más nueva
export const isFree = (l) => !l.pedagogo && !l.closedBy

// La búsqueda es parcial ("delicias" encuentra "LAS DELICIAS" y "Las Delicias
// 2"): se agrupa por barrio exacto, el que más afiliados reúne primero.
export function groupSuggestions(leaders, { onlyFree = false } = {}) {
  const groups = new Map()
  for (const l of leaders) {
    if (onlyFree && !isFree(l)) continue
    const key = (l.neighborhood ?? '').trim().toUpperCase()
    const group = groups.get(key) ?? { key, name: (l.neighborhood ?? '').trim() || 'Sin barrio', leaders: [], matching: 0 }
    group.leaders.push(l)
    group.matching += l.matching
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => b.matching - a.matching || a.name.localeCompare(b.name, 'es'))
}

// Lo que se ve en la etiqueta de cada líder
export function suggestionStatus(l) {
  if (l.closedBy) return { kind: 'closed', text: `Ya está en ${l.closedBy.roundName}` }
  if (l.pedagogo) return { kind: 'taken', text: `Lo ve ${l.pedagogo.name}` }
  return { kind: 'free', text: 'Sin pedagogo en esta ronda' }
}

// "18 de 50 afiliados viven aquí"
export const shareText = (l) => `${l.matching.toLocaleString('es-CO')} de ${l.total.toLocaleString('es-CO')} afiliados viven aquí`

// Respuesta de POST /affiliate-pedagogy/assignments/bulk
export function bulkAssignedText({ assigned, skipped, closed }) {
  const parts = [`Se ${assigned === 1 ? 'asignó 1 líder' : `asignaron ${assigned} líderes`}.`]
  const taken = skipped - closed
  if (taken > 0) parts.push(`${taken === 1 ? '1 ya tenía' : `${taken} ya tenían`} pedagogo en esta ronda.`)
  if (closed > 0) parts.push(`${closed === 1 ? '1 ya está' : `${closed} ya están`} en una ronda más nueva.`)
  return parts.join(' ')
}
