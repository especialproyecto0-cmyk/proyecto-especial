// Marcar líderes en una lista agrupada (por Coordinador, por barrio...):
// group = { leaders: [{ leaderCedula, ... }] }, selected = Set de cédulas.
// La usan Quitar fotos de una ronda y el Sugerido de Pedagogía de Líderes.

export function groupState(group, selected) {
  return keysState(group.leaders.map((l) => l.leaderCedula), selected)
}

// Marcar el grupo marca a todos sus líderes; si ya estaban todos, los desmarca.
export function toggleGroup(group, selected) {
  return toggleKeys(group.leaders.map((l) => l.leaderCedula), selected)
}

// Lo mismo con claves sueltas (ej. ids de asignaciones en "Asignados").
export function keysState(keys, selected) {
  const marked = keys.filter((k) => selected.has(k)).length
  if (marked === 0) return 'none'
  return marked === keys.length ? 'all' : 'some'
}

export function toggleKeys(keys, selected) {
  const next = new Set(selected)
  const on = keysState(keys, selected) !== 'all'
  for (const k of keys) {
    if (on) next.add(k)
    else next.delete(k)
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
