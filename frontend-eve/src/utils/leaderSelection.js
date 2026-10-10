// Marcar líderes en una lista agrupada (por Coordinador, por barrio...):
// group = { leaders: [{ leaderCedula, ... }] }, selected = Set de cédulas.
// La usan Quitar fotos de una ronda y el Sugerido de Pedagogía de Líderes.

export function groupState(group, selected) {
  const marked = group.leaders.filter((l) => selected.has(l.leaderCedula)).length
  if (marked === 0) return 'none'
  return marked === group.leaders.length ? 'all' : 'some'
}

// Marcar el grupo marca a todos sus líderes; si ya estaban todos, los desmarca.
export function toggleGroup(group, selected) {
  const next = new Set(selected)
  const on = groupState(group, selected) !== 'all'
  for (const l of group.leaders) {
    if (on) next.add(l.leaderCedula)
    else next.delete(l.leaderCedula)
  }
  return next
}

export function toggleLeader(leaderCedula, selected) {
  const next = new Set(selected)
  if (next.has(leaderCedula)) next.delete(leaderCedula)
  else next.add(leaderCedula)
  return next
}

const plural = (n, one, many) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`
export const leadersText = (n) => plural(n, 'líder', 'líderes')
export const photosText = (n) => plural(n, 'foto', 'fotos')
