// Selección con casillas de los informes (qué coordinadores/líderes incluir).
// Funciones puras sobre un Set de cédulas: siempre devuelven un Set nuevo.

export function toggleOne(selected, id) {
  const next = new Set(selected)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

// ¿Están marcados TODOS los que se ven ahora (con el buscador/filtro activo)?
export function allVisibleSelected(selected, visibleIds) {
  return visibleIds.length > 0 && visibleIds.every((id) => selected.has(id))
}

// "Seleccionar todos" / "Deseleccionar todos" — solo toca los visibles: lo
// que se marcó antes con otro filtro se queda como estaba.
export function toggleAllVisible(selected, visibleIds) {
  const next = new Set(selected)
  const unselect = allVisibleSelected(selected, visibleIds)
  visibleIds.forEach((id) => (unselect ? next.delete(id) : next.add(id)))
  return next
}
