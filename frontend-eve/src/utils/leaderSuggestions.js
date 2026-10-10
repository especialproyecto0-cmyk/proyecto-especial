// Sugerido por barrio de Pedagogía de Líderes: la búsqueda es parcial
// ("barrio 1" encuentra "BARRIO 1" y "BARRIO 10"), así que la lista se
// agrupa por barrio exacto para que se vea la diferencia y se pueda marcar
// un barrio entero. leaders viene de GET /pedagogy/leaders-by-neighborhood.

export function groupByNeighborhood(leaders, { onlyUnassigned = false } = {}) {
  const groups = new Map()
  for (const l of leaders) {
    if (onlyUnassigned && l.pedagogos.length > 0) continue
    const key = (l.neighborhood ?? '').trim().toUpperCase()
    const group = groups.get(key) ?? { key, name: l.neighborhood.trim(), leaders: [] }
    group.leaders.push(l)
    groups.set(key, group)
  }
  return [...groups.values()]
}

export const unassignedCount = (leaders) => leaders.filter((l) => l.pedagogos.length === 0).length

// "Lo ve PEDRO" / "Lo ven PEDRO y GABY"
export function seenByText(pedagogos) {
  if (pedagogos.length === 0) return 'Sin pedagogo'
  const names = pedagogos.map((p) => p.name)
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
  return `${names.length === 1 ? 'Lo ve' : 'Lo ven'} ${list}`
}

// Respuesta de POST /pedagogy/leader-assignments
export function assignedText({ assigned, skipped, covered }) {
  const parts = [`Se ${assigned === 1 ? 'asignó 1 líder' : `asignaron ${assigned} líderes`}.`]
  const already = skipped - covered
  if (covered > 0) parts.push(`${covered} ya los veía porque tiene a su coordinador.`)
  if (already > 0) parts.push(`${already} ya los tenía.`)
  return parts.join(' ')
}
