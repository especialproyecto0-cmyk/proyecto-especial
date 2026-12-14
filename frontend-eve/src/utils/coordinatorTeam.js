// El coordinador ve y maneja lo de sus ayudantes (docs/contexto.md, punto 39; backend
// coordinator-team.rules.ts): su lista es lo suyo y lo de sus ayudantes, también de los
// que ya no están. Cada registro trae typedBy: null si es suyo, o { username, name, gone, kind }.
// kind 'leader': lo digitó el líder mismo (punto 91, el líder que digita su propia gente).
// El ayudante y el líder siguen viendo solo lo suyo (typedBy siempre null).

import { titleCaseName } from './homeSummary.js'
import { words } from './words.js'

const n = (value) => (value ?? 0).toLocaleString('es-CO')
const DAY_MS = 86_400_000

// La llave de quién lo digitó: 'me' (el coordinador) o el usuario del ayudante
export const whoKey = (typedBy) => typedBy?.username ?? 'me'

// «María Pérez» · «Ayudante 3» · «Pedro Gómez (líder)»
export const typistName = (typedBy) => `${titleCaseName(typedBy?.name ?? '')}${typedBy?.kind === 'leader' ? ` (${words().leader.one})` : ''}`

// «María» · «Ayudante 3»: el primer nombre, para los textos cortos
export function typistFirst(typedBy) {
  const name = titleCaseName(typedBy?.name ?? '')
  return /^Ayudante \d+$/i.test(name) ? name : name.split(' ')[0]
}

// «Lo digitó María Pérez» · «Lo digitó Ayudante 3 (ya no está)» · «Lo digitaste tú»
export function typedByText(typedBy) {
  if (!typedBy) return 'Lo digitaste tú'
  return `Lo digitó ${typistName(typedBy)}${typedBy.gone ? ' (ya no está)' : ''}`
}

// ¿Tiene equipo? (algo de sus líderes lo digitó un ayudante)
export const hasTeam = (leaders) => (leaders ?? []).some((l) => (l.typists ?? []).some((t) => t.username))

// «Quién digitó» en sus líderes: Todos, Tú y cada ayudante con lo que ha enviado. Vacío si
// solo digitó él (no hace falta escoger).
export function teamChips(leaders) {
  const byKey = new Map()
  for (const l of leaders ?? []) {
    for (const t of l.typists ?? []) {
      const key = t.username ?? 'me'
      const chip = byKey.get(key) ?? { id: key, label: t.username ? typistName(t) : 'Tú', count: 0, gone: !!t.gone }
      chip.count += t.sent ?? 0
      byKey.set(key, chip)
    }
  }
  const chips = [...byKey.values()]
  if (!chips.some((c) => c.id !== 'me')) return []
  const order = (c) => (c.id === 'me' ? 0 : c.gone ? 2 : 1)
  chips.sort((a, b) => order(a) - order(b) || a.label.localeCompare(b.label, 'es'))
  return [{ id: 'all', label: 'Todos', count: null }, ...chips.map((c) => ({ ...c, label: c.gone ? `${c.label} · ya no está` : c.label }))]
}

// Un líder visto con lo de uno solo (who: 'me' o el usuario del ayudante); 'all': como viene
export function leaderFor(leader, who) {
  if (!who || who === 'all') return leader
  const t = (leader.typists ?? []).find((x) => (x.username ?? 'me') === who)
  return {
    ...leader,
    sent: t?.sent ?? 0,
    toVerify: t?.toVerify ?? 0,
    returned: t?.returned ?? 0,
    notIn: leader.notIn === null || leader.notIn === undefined ? leader.notIn : (t?.notIn ?? 0),
  }
}

// «Digitaron: tú, María Pérez y Pedro Gómez» · «Digitaste tú» (vacío si nadie le ha digitado)
export function typistsLine(leader) {
  const list = (leader?.typists ?? []).filter((t) => t.sent > 0)
  if (list.length === 0 || !list.some((t) => t.username)) return ''
  const names = list.map((t) => (t.username ? typistName(t) : 'tú'))
  const last = names.pop()
  return `Digitaron: ${names.length ? `${names.join(', ')} y ${last}` : last}`
}

// Lo devuelto por quién: «2 tuyos, 3 de María» · con muchos: «2 tuyos, 9 de tus ayudantes»
export function returnedSplitText(typists) {
  const byKey = new Map()
  for (const t of typists ?? []) {
    if (!t.returned) continue
    const key = t.username ?? 'me'
    const row = byKey.get(key) ?? { mine: !t.username, first: t.username ? typistFirst(t) : '', count: 0 }
    row.count += t.returned
    byKey.set(key, row)
  }
  const rows = [...byKey.values()]
  const mine = rows.find((r) => r.mine)
  const theirs = rows.filter((r) => !r.mine)
  if (theirs.length === 0) return ''
  const own = mine ? [`${n(mine.count)} ${mine.count === 1 ? 'tuyo' : 'tuyos'}`] : []
  if (theirs.length > 3) return [...own, `${n(theirs.reduce((s, r) => s + r.count, 0))} de tus ayudantes`].join(', ')
  return [...own, ...theirs.sort((a, b) => b.count - a.count).map((r) => `${n(r.count)} de ${r.first}`)].join(', ')
}

// Todos los typists de sus líderes juntos (para el aviso de arriba)
export function allTypists(leaders) {
  return (leaders ?? []).flatMap((l) => l.typists ?? [])
}

// «Quién» en una lista de registros (lo de un líder, lo devuelto, lo que no entró): Todos,
// Tú y cada ayudante, con cuántos. Vacío si todo es suyo.
export function whoChips(rows, { mine = 'Tú' } = {}) {
  const byKey = new Map()
  for (const r of rows ?? []) {
    const key = whoKey(r.typedBy)
    const chip = byKey.get(key) ?? {
      id: key,
      label: r.typedBy ? `${typistName(r.typedBy)}${r.typedBy.gone ? ' · ya no está' : ''}` : mine,
      count: 0,
      gone: !!r.typedBy?.gone,
    }
    chip.count += 1
    byKey.set(key, chip)
  }
  const chips = [...byKey.values()]
  if (!chips.some((c) => c.id !== 'me')) return []
  const order = (c) => (c.id === 'me' ? 0 : c.gone ? 2 : 1)
  chips.sort((a, b) => order(a) - order(b) || a.label.localeCompare(b.label, 'es'))
  return [{ id: 'all', label: 'Todos', count: (rows ?? []).length }, ...chips]
}

export const matchesWho = (row, who) => !who || who === 'all' || whoKey(row.typedBy) === who

// Quién corrigió lo devuelto, según quién mira (helper: el que mira es el ayudante):
// «Lo corrigió Carlos Ruiz, tu coordinador» · «Lo corregiste tú» · «Lo corrigió María Pérez»
export function correctedText(correctedBy, { helper = false } = {}) {
  if (!correctedBy) return ''
  const name = titleCaseName(correctedBy.name ?? '')
  const w = words()
  if (helper) return correctedBy.role === 'coordinator' ? `Lo corrigió ${name}, tu ${w.coordinator.one}` : 'Lo corregiste tú'
  if (correctedBy.role === 'leader') return `Lo corrigió ${name} (${w.leader.one})`
  return correctedBy.role === 'coordinator' ? 'Lo corregiste tú' : `Lo corrigió ${name}`
}

// Para el verificador: «Lo corrigió Carlos Ruiz (coordinador)» · «… (ayudante)» · lo de antes: «Corregido»
export function correctedByVerifierText(correctedBy) {
  if (!correctedBy) return 'Corregido'
  const w = words()
  const role = correctedBy.role === 'helper' ? 'ayudante' : correctedBy.role === 'leader' ? w.leader.one : w.coordinator.one
  return `Lo corrigió ${titleCaseName(correctedBy.name ?? '')} (${role})`
}

// Devueltos sin corregir hace más de un día: «3 devueltos hace 2 días» (vacío si no)
export function staleReturnedText(helper, now = new Date()) {
  if (!helper?.returned || !helper.oldestReturnedAt) return ''
  const days = Math.floor((new Date(now).getTime() - new Date(helper.oldestReturnedAt).getTime()) / DAY_MS)
  if (days < 1) return ''
  const count = helper.returned === 1 ? '1 devuelto' : `${n(helper.returned)} devueltos`
  return `${count} hace ${days === 1 ? '1 día' : `${n(days)} días`}`
}

// Las cifras de un ayudante en «Tus ayudantes» (lo que no entró, solo si el admin se lo deja ver)
export function helperTiles(helper) {
  const tiles = helper.gone
    ? [
        { key: 'total', value: helper.total, label: 'En total' },
        { key: 'inBase', value: helper.inBase, label: 'Entraron' },
        { key: 'toVerify', value: helper.toVerify, label: 'Por verificar' },
        { key: 'returned', value: helper.returned, label: 'Por corregir' },
      ]
    : [
        { key: 'today', value: helper.today, label: 'Hoy' },
        { key: 'total', value: helper.total, label: 'En total' },
        { key: 'toVerify', value: helper.toVerify, label: 'Por verificar' },
        { key: 'returned', value: helper.returned, label: 'Por corregir' },
      ]
  if (helper.notIn !== null && helper.notIn !== undefined)
    tiles.push({ key: 'notIn', value: helper.notIn, label: helper.notIn === 1 ? 'No entró' : 'No entraron' })
  return tiles.map((t) => ({ ...t, value: n(t.value) }))
}
