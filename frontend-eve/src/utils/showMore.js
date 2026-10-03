// "Ver más" para listas largas en el celular: en vez de pintar 100 tarjetas
// seguidas (y obligar a bajar 20 pantallas para llegar a lo de abajo), se
// muestran de a pocas. Nada se esconde: el botón dice cuántas faltan.

export const SHOW_MORE_STEP = 20

// { visible, remaining } — los primeros `limit` y cuántos quedan por mostrar.
export function sliceForShowMore(items, limit) {
  const visible = items.length > limit ? items.slice(0, limit) : items
  return { visible, remaining: Math.max(items.length - visible.length, 0) }
}

// Opciones de filtro con su cuenta: [{ id, label, count }]. "Todos" va
// primero; los demás se esconden si no tienen a nadie (menos ruido), salvo el
// que está activo (para que nunca desaparezca el filtro que estás usando).
export function chipOptions(items, defs, active) {
  const counted = defs.map((d) => ({ id: d.id, label: d.label, count: items.filter(d.match).length }))
  return [{ id: 'all', label: 'Todos', count: items.length }, ...counted.filter((o) => o.count > 0 || o.id === active)]
}

export function applyChip(items, defs, active) {
  const def = defs.find((d) => d.id === active)
  return def ? items.filter(def.match) : items
}
