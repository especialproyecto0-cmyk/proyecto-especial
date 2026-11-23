// Los listados, primero el coordinador (punto 68): cuántos afiliados trae lo marcado y cuándo preguntar
// antes de traer mucho. Los totales salen de /affiliates/counts-by-leader (liviano) y la lista de líderes.

// Desde aquí se pregunta antes de traer (decidido por el usuario, punto 68)
export const BIG_SELECTION = 50_000

// Peso aproximado de cada afiliado con todas sus columnas, comprimido (6,1 MB con 266.500)
const BYTES_PER_AFFILIATE = 23

// coordinador → cuántos afiliados tiene (la suma de sus líderes)
export function countsByCoordinator(leaders, leaderCounts) {
  const byLeader = new Map((leaderCounts ?? []).map((c) => [c.leaderCedula, c.total ?? 0]))
  const out = new Map()
  for (const l of leaders ?? []) out.set(l.coordinatorCedula, (out.get(l.coordinatorCedula) ?? 0) + (byLeader.get(l.personCedula) ?? 0))
  return out
}

export function selectionTotal(selected, countByCoordinator) {
  let total = 0
  for (const cedula of selected) total += countByCoordinator.get(cedula) ?? 0
  return total
}

const fmt = (n) => n.toLocaleString('es-CO')

// La pregunta de la ventana (useConfirm) al pasar de BIG_SELECTION afiliados, o null si no hace falta preguntar.
// Pregunta una vez al cruzar la raya: si lo marcado ya era mucho (ya dijo que sí), no vuelve a preguntar.
export function bigSelectionQuestion(next, current, { coordinators, countByCoordinator }) {
  const total = selectionTotal(next, countByCoordinator)
  if (total <= BIG_SELECTION || selectionTotal(current, countByCoordinator) > BIG_SELECTION) return null
  const whole = coordinators.length > 0 && coordinators.every((c) => next.has(c.personCedula))
  const mb = Math.max(1, Math.round((total * BYTES_PER_AFFILIATE) / 1e6))
  return {
    title: whole ? '¿Traer toda la campaña?' : `¿Traer ${fmt(total)} afiliados?`,
    message:
      `Son ${fmt(total)} afiliados. Para armar este listado hay que bajarlos todos (unos ${mb} MB), y en un celular ` +
      'puede demorarse en abrir y en armar el Excel o el PDF.\n\nSi no los necesitas todos juntos, es más liviano por coordinador o por grupo.',
    confirmLabel: whole ? 'Sí, traer toda la campaña' : 'Sí, traerlos',
  }
}

// Los coordinadores de unos líderes (Por líder: trae a los coordinadores de los líderes marcados)
export function coordinatorsOfLeaders(leaderCedulas, leaders) {
  const wanted = new Set(leaderCedulas)
  const out = new Set()
  for (const l of leaders ?? []) if (wanted.has(l.personCedula) && l.coordinatorCedula) out.add(l.coordinatorCedula)
  return out
}
