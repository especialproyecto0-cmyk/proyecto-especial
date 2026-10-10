// Quitar fotos de una ronda de Pedagogía de Afiliados (Admin): cuántas fotos
// se quitarían. groups viene de GET /affiliate-pedagogy/rounds/:id/photos —
// por Coordinador, con sus líderes y cuántas fotos tiene cada uno en la
// ronda. selected: Set de cédulas de líderes (ver leaderSelection.js).

export function selectionTotals(groups, selected) {
  let photos = 0
  let leaders = 0
  for (const g of groups)
    for (const l of g.leaders)
      if (selected.has(l.leaderCedula)) {
        photos += l.photos
        leaders++
      }
  return { photos, leaders }
}

export const roundPhotoTotal = (groups) => groups.reduce((sum, g) => sum + g.photos, 0)

// Buscar por coordinador o líder: un coordinador que coincide trae a todos
// sus líderes; si no, solo los líderes que coinciden.
export function filterGroups(groups, query) {
  const q = query.trim().toLowerCase()
  if (!q) return groups
  const hit = (name, cedula) => name.toLowerCase().includes(q) || (cedula ?? '').includes(q)
  return groups
    .map((g) =>
      hit(g.coordinatorName, g.coordinatorCedula) ? g : { ...g, leaders: g.leaders.filter((l) => hit(l.leaderName, l.leaderCedula)) },
    )
    .filter((g) => g.leaders.length > 0)
}
