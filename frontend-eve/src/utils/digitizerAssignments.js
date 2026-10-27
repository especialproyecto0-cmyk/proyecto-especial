import { leadersText } from './leaderSelection.js'
import { recordsText } from './leaderAssignments.js'

// Cargas › Digitadores › Asignaciones (ver DigitizerAssignmentsTab y
// backend-eve/src/digitizers): quién tiene a quién, lo que dice la tarjeta de
// cada digitador y los textos de quitar y pasar.
// Un digitador (de GET /digitizers) trae assignments: [{ id, kind:
// 'coordinator' | 'leader', coordinatorCedula, leaderCedula, name, … }].

// A quién se le asignan líderes: al que digita afiliados (coordinadores
// completos o líderes sueltos) o al que solo digita líderes (coordinadores
// completos). El que solo digita coordinadores no necesita asignaciones.
export function assignKind(scope) {
  if (scope?.affiliates) return 'affiliates'
  if (scope?.leaders) return 'leaders'
  return null
}

export const coordinatorsText = (n) => `${n.toLocaleString('es-CO')} ${n === 1 ? 'coordinador completo' : 'coordinadores completos'}`
export const looseText = (n) => `${leadersText(n)} ${n === 1 ? 'suelto' : 'sueltos'}`

// Lo que ya tiene un digitador: { coordinators: Set, loose: Set } (cédulas)
export function holdings(digitizer) {
  const coordinators = new Set()
  const loose = new Set()
  for (const a of digitizer?.assignments ?? []) {
    if (a.kind === 'coordinator') coordinators.add(a.coordinatorCedula)
    else loose.add(a.leaderCedula)
  }
  return { coordinators, loose }
}

// Quién ve a cada líder (por su coordinador completo o suelto): Map cédula del
// líder → nombres. Solo cuentan los de un tipo (kind): los que digitan
// afiliados, o los que digitan líderes.
export function holdersByLeader(digitizers, leaders, kind = 'affiliates') {
  const byCoordinator = new Map()
  for (const l of leaders) {
    const list = byCoordinator.get(l.coordinatorCedula)
    if (list) list.push(l.cedula)
    else byCoordinator.set(l.coordinatorCedula, [l.cedula])
  }
  const map = new Map()
  const add = (leaderCedula, name) => {
    const names = map.get(leaderCedula)
    if (!names) map.set(leaderCedula, [name])
    else if (!names.includes(name)) names.push(name)
  }
  for (const d of digitizers) {
    if (assignKind(d.scope) !== kind) continue
    for (const a of d.assignments) {
      if (a.kind === 'coordinator') for (const cedula of byCoordinator.get(a.coordinatorCedula) ?? []) add(cedula, d.name)
      else add(a.leaderCedula, d.name)
    }
  }
  return map
}

// Quién tiene cada coordinador completo: Map cédula → nombres (de un tipo)
export function completeByCoordinator(digitizers, kind = 'affiliates') {
  const map = new Map()
  for (const d of digitizers) {
    if (assignKind(d.scope) !== kind) continue
    for (const a of d.assignments) {
      if (a.kind === 'coordinator') map.set(a.coordinatorCedula, [...(map.get(a.coordinatorCedula) ?? []), d.name])
    }
  }
  return map
}

// «Le toca» en la tarjeta del digitador. null = no necesita asignaciones.
//   affiliates: { title: '30 líderes', detail: '1 coordinador completo · 10 líderes sueltos', started: 'empezó en 12 de 30', percent: 40 }
//   leaders:    { title: '2 coordinadores completos', detail: 'Juan Pérez y María Gómez · digita sus líderes' }
//   sin nada:   { empty: true }
export function holdingSummary(digitizer) {
  const kind = assignKind(digitizer.scope)
  if (!kind) return null
  const assignments = digitizer.assignments ?? []
  if (assignments.length === 0) return { empty: true }
  const completes = assignments.filter((a) => a.kind === 'coordinator')
  const loose = assignments.length - completes.length
  if (kind === 'leaders') {
    const names = completes.map((a) => a.name).filter(Boolean)
    const list = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`
    return { title: coordinatorsText(completes.length), detail: [list, 'digita sus líderes'].filter(Boolean).join(' · ') }
  }
  const leaders = digitizer.leaders ?? 0
  const started = Math.min(digitizer.started ?? 0, leaders)
  return {
    title: leadersText(leaders),
    detail: [completes.length > 0 && coordinatorsText(completes.length), loose > 0 && looseText(loose)].filter(Boolean).join(' · '),
    started: `empezó en ${started.toLocaleString('es-CO')} de ${leaders.toLocaleString('es-CO')}`,
    percent: leaders ? Math.round((started / leaders) * 100) : 0,
  }
}

// Una fila de «Asignados»: kind 'c' (coordinador completo) o 'l' (líder suelto)
export function assignmentRecords(digitizers) {
  return digitizers.flatMap((d) =>
    (d.assignments ?? []).map((a) => {
      const base = { key: `a${a.id}`, id: a.id, digitizerCedula: d.personCedula, digitizerName: d.name, typed: a.typed ?? 0 }
      return a.kind === 'coordinator'
        ? { ...base, kind: 'c', coordinatorCedula: a.coordinatorCedula, coordinatorName: a.name || '—', leaderCount: a.leaders ?? 0 }
        : { ...base, kind: 'l', leaderCedula: a.leaderCedula, leaderName: a.name || '—', coordinatorCedula: a.coordinatorCedula ?? '', coordinatorName: a.coordinatorName || '—' }
    }),
  )
}

// Después de «Pasar a otro digitador»: qué se pasó, de quién a quién. A quien
// solo digita líderes no le pasan los sueltos (se quedan donde estaban).
export function movedText(records, target, skipped = 0) {
  const moved = assignKind(target.scope) === 'leaders' ? records.filter((r) => r.kind === 'c') : records
  const from = [...new Set(moved.map((r) => r.digitizerName))]
  const parts = []
  if (moved.length) parts.push(`${moved.length === 1 ? 'Se pasó' : 'Se pasaron'} ${recordsText(moved)} de ${from.join(', ')} a ${target.name}.`)
  if (skipped > 0) {
    const stayed = skipped === 1 ? 'se quedó donde estaba' : 'se quedaron donde estaban'
    parts.push(`${looseText(skipped)} ${stayed}: ${target.name} digita líderes y se le dan coordinadores completos.`)
  }
  return parts.join(' ') || 'No había nada que pasar.'
}

// Después de quitar: «Se quitó 1 líder» / «Se quitaron 2 coordinadores completos y 3 líderes»
export function removedText(records) {
  return `${records.length === 1 ? 'Se quitó' : 'Se quitaron'} ${recordsText(records)}. Lo ya digitado no se borra.`
}
