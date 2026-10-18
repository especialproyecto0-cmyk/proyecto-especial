import { byName, matches } from './assignmentsList.js'

// Llamadas › Asignaciones (ver CallAssignmentsTab.jsx): qué se puede marcar
// para un llamador y qué se manda al servidor. Un coordinador marcado entero
// (y libre) va COMPLETO —también los líderes que le agreguen después—; si se
// marcan solo algunos de sus líderes, van como líderes sueltos. Cada
// coordinador o líder va con un solo llamador.

const plural = (n, one, many) => `${Number(n ?? 0).toLocaleString('es-CO')} ${n === 1 ? one : many}`
export const affiliatesText = (n) => plural(n, 'afiliado', 'afiliados')
export const leadersCountText = (n) => plural(n, 'líder', 'líderes')

// Un coordinador sin líderes también se puede dar completo: se marca con esta clave
export const coordKey = (cedula) => `c:${cedula}`

// Quién tiene qué hoy
export function ownership(assignments) {
  const coordinator = new Map()
  const leader = new Map()
  for (const a of assignments) {
    if (a.kind === 'coordinator') coordinator.set(a.coordinatorCedula, a.callerCedula)
    else leader.set(a.leaderCedula, a.callerCedula)
  }
  return { coordinator, leader }
}

// Los coordinadores con sus líderes, para marcar.
// coordinators: [{ cedula, name, detail }]; leaders: [{ cedula, name, coordinatorCedula }]
// counts: Map(cédula del líder → afiliados)
export function pickerGroups({ coordinators, leaders, counts, assignments }) {
  const owner = ownership(assignments)
  const byCoordinator = new Map()
  for (const l of leaders) {
    const list = byCoordinator.get(l.coordinatorCedula) ?? []
    list.push(l)
    byCoordinator.set(l.coordinatorCedula, list)
  }
  return coordinators
    .map((c) => {
      const whole = owner.coordinator.get(c.cedula) ?? null
      const allLeaders = (byCoordinator.get(c.cedula) ?? [])
        .map((l) => ({
          key: l.cedula,
          name: l.name,
          affiliates: counts.get(l.cedula) ?? 0,
          takenBy: whole ?? owner.leader.get(l.cedula) ?? null,
        }))
        .sort((a, b) => byName(a.name, b.name))
      const splitWith = whole ? [] : [...new Set(allLeaders.filter((l) => l.takenBy).map((l) => l.takenBy))]
      return {
        key: c.cedula,
        name: c.name,
        detail: c.detail ?? '',
        wholeTakenBy: whole,
        splitWith,
        completable: !whole && splitWith.length === 0,
        allLeaders,
        free: allLeaders.filter((l) => !l.takenBy),
        affiliates: allLeaders.reduce((s, l) => s + l.affiliates, 0),
      }
    })
    .sort((a, b) => byName(a.name, b.name))
}

// Lo que se ve con la búsqueda (por coordinador o por líder)
export function filterGroups(groups, query) {
  const q = query.trim().toLowerCase()
  if (!q) return groups.map((g) => ({ ...g, shown: g.allLeaders }))
  const out = []
  for (const g of groups) {
    if (matches(q, g.name, g.key)) out.push({ ...g, shown: g.allLeaders })
    else {
      const shown = g.allLeaders.filter((l) => matches(q, l.name, l.key))
      if (shown.length) out.push({ ...g, shown })
    }
  }
  return out
}

// Lo que marca la casilla de un coordinador (solo lo libre que se ve)
export function groupKeys(g) {
  if (g.allLeaders.length === 0) return g.completable ? [coordKey(g.key)] : []
  return (g.shown ?? g.allLeaders).filter((l) => !l.takenBy).map((l) => l.key)
}

// Qué se manda: los coordinadores marcados enteros (y libres) van completos; lo demás, líderes sueltos
export function assignmentPlan(groups, selected) {
  const coordinatorCedulas = []
  const leaderCedulas = []
  let affiliates = 0
  for (const g of groups) {
    if (g.allLeaders.length === 0) {
      if (g.completable && selected.has(coordKey(g.key))) coordinatorCedulas.push(g.key)
      continue
    }
    const picked = g.free.filter((l) => selected.has(l.key))
    if (picked.length === 0) continue
    if (g.completable && picked.length === g.allLeaders.length) coordinatorCedulas.push(g.key)
    else leaderCedulas.push(...picked.map((l) => l.key))
    affiliates += picked.reduce((s, l) => s + l.affiliates, 0)
  }
  return { coordinatorCedulas, leaderCedulas, affiliates }
}

// "1 coordinador completo + 2 líderes sueltos (54 afiliados)"
export function planText(plan) {
  const parts = []
  if (plan.coordinatorCedulas.length) parts.push(plural(plan.coordinatorCedulas.length, 'coordinador completo', 'coordinadores completos'))
  if (plan.leaderCedulas.length) parts.push(plural(plan.leaderCedulas.length, 'líder suelto', 'líderes sueltos'))
  if (parts.length === 0) return ''
  return `${parts.join(' + ')} (${affiliatesText(plan.affiliates)})`
}

// Cifras de arriba
export function assignmentStats({ assignments, llamadores, leaders }) {
  const owner = ownership(assignments)
  const callersWith = new Set(assignments.map((a) => a.callerCedula))
  return {
    affiliates: assignments.reduce((s, a) => s + (a.affiliates ?? 0), 0),
    callersWith: llamadores.filter((l) => callersWith.has(l.personCedula)).length,
    callers: llamadores.length,
    leadersWithout: leaders
      ? leaders.filter((l) => !owner.leader.has(l.cedula) && !owner.coordinator.has(l.coordinatorCedula)).length
      : null,
  }
}

// «Asignados», por llamador (también los que no tienen nada) o por coordinador
export function assignedGroups({ assignments, llamadores, groupBy, query = '' }) {
  const q = query.trim().toLowerCase()
  const callerName = new Map(llamadores.map((l) => [l.personCedula, l.name]))
  const map = new Map()
  if (groupBy === 'caller' && !q) for (const l of llamadores) map.set(l.personCedula, { key: l.personCedula, label: l.name, items: [] })
  for (const a of assignments) {
    const caller = callerName.get(a.callerCedula) ?? a.callerName
    if (q && !matches(q, a.coordinatorName, a.leaderName, caller, a.coordinatorCedula, a.leaderCedula)) continue
    const key = groupBy === 'caller' ? a.callerCedula : a.coordinatorCedula
    const label = groupBy === 'caller' ? caller : a.coordinatorName
    const group = map.get(key) ?? { key, label, items: [] }
    group.items.push(a)
    map.set(key, group)
  }
  const groups = [...map.values()].sort((x, y) => byName(x.label, y.label))
  for (const g of groups) {
    g.items.sort(
      (x, y) =>
        (x.kind === y.kind ? 0 : x.kind === 'coordinator' ? -1 : 1) ||
        byName(x.leaderName ?? x.coordinatorName, y.leaderName ?? y.coordinatorName),
    )
    const complete = g.items.filter((a) => a.kind === 'coordinator').length
    const loose = g.items.length - complete
    const total = g.items.reduce((s, a) => s + (a.affiliates ?? 0), 0)
    const parts = []
    // Por coordinador, el grupo ya es el coordinador: "Completo", no "1 coordinador completo"
    if (complete) parts.push(groupBy === 'coordinator' ? 'Completo' : plural(complete, 'coordinador completo', 'coordinadores completos'))
    if (loose) parts.push(plural(loose, 'líder suelto', 'líderes sueltos'))
    g.empty = g.items.length === 0
    g.countText = g.empty ? 'Sin asignaciones: no ve a ningún afiliado' : `${parts.join(' · ')} · ${affiliatesText(total)}`
  }
  return groups
}

// Para «Deshacer» después de quitar: lo mismo, otra vez, por llamador
export function undoPlan(removed) {
  const byCaller = new Map()
  for (const a of removed) {
    const p = byCaller.get(a.callerCedula) ?? { callerCedula: a.callerCedula, coordinatorCedulas: [], leaderCedulas: [] }
    if (a.kind === 'coordinator') p.coordinatorCedulas.push(a.coordinatorCedula)
    else p.leaderCedulas.push(a.leaderCedula)
    byCaller.set(a.callerCedula, p)
  }
  return [...byCaller.values()]
}

const joinNames = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`)

// Aviso de arriba: los llamadores que no tienen nada no ven a nadie
export function idleCallersText(names) {
  if (names.length === 0) return ''
  if (names.length === 1) return `${names[0]} no tiene nada asignado: no ve a ningún afiliado.`
  if (names.length <= 3) return `${joinNames(names)} no tienen nada asignado: no ven a ningún afiliado.`
  return `${names.length} llamadores no tienen nada asignado (${names.slice(0, 3).join(', ')}…): no ven a ningún afiliado.`
}

// Lo que responde el servidor al asignar: { assigned, skipped: [{ name, reason }] }
export function assignResultNotice(data, text, callerName) {
  const skipped = data.skipped ?? []
  if (skipped.length === 0) return { text: `Listo: ${text} para ${callerName}.` }
  const shown = skipped.slice(0, 3).map((s) => `${s.name} (${s.reason})`)
  const more = skipped.length > 3 ? ` y ${skipped.length - 3} más` : ''
  const why = `No se pudo con ${shown.join(', ')}${more}.`
  if (!data.assigned) return { text: why, error: true }
  return { text: `Se ${data.assigned === 1 ? 'asignó' : 'asignaron'} ${data.assigned} a ${callerName}. ${why}` }
}

const what = (a) => (a.kind === 'coordinator' ? `el coordinador ${a.coordinatorName} completo` : `el líder ${a.leaderName}`)
const sumAffiliates = (rows) => rows.reduce((s, a) => s + (a.affiliates ?? 0), 0)

// Pregunta antes de quitar (una fila o varias marcadas)
export function removeQuestion(rows, nameOf) {
  if (rows.length === 1)
    return `¿Quitarle a ${nameOf(rows[0].callerCedula)} ${what(rows[0])}? Dejará de ver esos ${affiliatesText(rows[0].affiliates)}.`
  const callers = [...new Set(rows.map((a) => a.callerCedula))]
  const from = callers.length === 1 ? nameOf(callers[0]) : `${callers.length} llamadores`
  return `¿Quitar ${rows.length} asignaciones de ${from} (${affiliatesText(sumAffiliates(rows))})? Dejarán de ver esos afiliados.`
}

// Aviso después de quitar (con "Deshacer")
export function removedText(rows, nameOf) {
  if (rows.length === 1) return `Se le quitó a ${nameOf(rows[0].callerCedula)} ${what(rows[0])}.`
  const callers = [...new Set(rows.map((a) => a.callerCedula))]
  const from = callers.length === 1 ? ` a ${nameOf(callers[0])}` : ''
  return `Se quitaron ${rows.length} asignaciones${from} (${affiliatesText(sumAffiliates(rows))}).`
}
