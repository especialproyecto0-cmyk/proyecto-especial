import { leadersText } from './leaderSelection.js'

// Pedagogía de Líderes › Asignaciones: qué se le manda al servidor al dar
// "Asignar". Los líderes marcados de un Coordinador van sueltos, salvo que
// queden TODOS (contando los que el Pedagogo ya tenía sueltos): entonces se le
// da el Coordinador completo y verá también los líderes que le entren después.
// Lo que el Pedagogo ya ve se ignora.
//   selected: Set de cédulas de líderes · selectedEmpty: Set de coordinadores sin líderes
//   leaderIndex: Map cédula → líder · leadersByCoordinator: Map coordinador → líderes
//   mine: { coordinators: Set, loose: Set } — lo que ya tiene el Pedagogo
export function assignmentPlan({ selected, selectedEmpty, leaderIndex, leadersByCoordinator, mine }) {
  const sees = (l) => mine.coordinators.has(l.coordinatorCedula) || mine.loose.has(l.personCedula)
  const coordinators = [...selectedEmpty].filter((c) => !mine.coordinators.has(c))
  const chosenByCoordinator = new Map()
  for (const cedula of selected) {
    const l = leaderIndex.get(cedula)
    if (!l || sees(l)) continue
    chosenByCoordinator.set(l.coordinatorCedula, [...(chosenByCoordinator.get(l.coordinatorCedula) ?? []), cedula])
  }
  const leaders = []
  for (const [coordinatorCedula, chosen] of chosenByCoordinator) {
    const picked = new Set(chosen)
    const all = leadersByCoordinator.get(coordinatorCedula) ?? []
    const complete = Boolean(coordinatorCedula) && all.every((l) => picked.has(l.personCedula) || mine.loose.has(l.personCedula))
    if (complete) coordinators.push(coordinatorCedula)
    else leaders.push(...chosen)
  }
  return { coordinators, leaders }
}

// "2 coordinadores completos y 70 líderes" — para filas de Asignados
// (kind 'c' = coordinador completo, 'l' = líder suelto).
export function recordsText(records) {
  const complete = records.filter((r) => r.kind === 'c').length
  const loose = records.length - complete
  const parts = []
  if (complete > 0) parts.push(`${complete.toLocaleString('es-CO')} ${complete === 1 ? 'coordinador completo' : 'coordinadores completos'}`)
  if (loose > 0) parts.push(leadersText(loose))
  return parts.join(' y ')
}
