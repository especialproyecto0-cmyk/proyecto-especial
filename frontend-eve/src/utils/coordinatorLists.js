// El coordinador al digitar (ver pages/CoordinatorHome.jsx): los filtros de
// sus líderes y de lo que envió a cada uno, y el total de cada líder en la base.

import { titleCaseName } from './homeSummary.js'
import { words } from './words.js'

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// ---- Sus líderes ----

export const LEADER_CHIPS = [
  { id: 'all', label: 'Todos', match: () => true },
  { id: 'toVerify', label: 'Por verificar', match: (l) => l.toVerify > 0 },
  { id: 'returned', label: 'Por corregir', match: (l) => l.returned > 0 },
  { id: 'notIn', label: 'No entraron', match: (l) => l.notIn > 0 },
  { id: 'empty', label: 'Sin digitar', match: (l) => !l.sent },
]

// Los filtros con su cuenta; los que no tienen ninguno no salen (menos «Todos»)
export function leaderChipOptions(leaders, { showNotIn = false } = {}) {
  return LEADER_CHIPS.filter((c) => c.id !== 'notIn' || showNotIn)
    .map((c) => ({ id: c.id, label: c.label, count: leaders.filter(c.match).length }))
    .filter((c) => c.id === 'all' || c.count > 0)
}

export const leaderMatchesChip = (leader, chip) => (LEADER_CHIPS.find((c) => c.id === chip) ?? LEADER_CHIPS[0]).match(leader)

// El total del líder: «30 en la base · 20 los digitaste tú · 10 los agregó el admin». Al
// coordinador con ayudantes, también lo de cada uno («6 María Pérez»): no es del admin.
export function leaderTotals(l) {
  const inBase = l?.inBase ?? 0
  const mine = Math.min(l?.inBaseByMe ?? 0, inBase)
  let left = inBase - mine
  const helpers = []
  for (const h of l?.helpers ?? []) {
    const count = Math.min(h.inBase ?? 0, left)
    if (count <= 0) continue
    helpers.push({ name: h.name, inBase: count })
    left -= count
  }
  return { inBase, mine, byAdmin: left, ...(helpers.length ? { helpers } : {}) }
}

// self: lo ve el líder que digita su propia gente (punto 91): lo demás lo agregaron su coordinador o el admin
export function leaderTotalsText(l, { self = false } = {}) {
  const { inBase, mine, byAdmin, helpers = [] } = leaderTotals(l)
  // Con las palabras neutras, «contactos» y «tu gestor» (punto 94, utils/words.js)
  const w = words()
  if (inBase === 0) return self ? `Todavía no tienes ${w.affiliate.many} en la base` : `Todavía no tiene ${w.affiliate.many} en la base`
  const parts = [`${n(inBase)} ${inBase === 1 ? w.affiliate.one : w.affiliate.many} en la base`]
  if (mine > 0) parts.push(`${n(mine)} los digitaste tú`)
  for (const h of helpers) parts.push(`${n(h.inBase)} ${titleCaseName(h.name)}`)
  if (byAdmin > 0)
    parts.push(self ? `${n(byAdmin)} ${byAdmin === 1 ? 'lo agregaron' : 'los agregaron'} tu ${w.coordinator.one} o el admin` : `${n(byAdmin)} ${byAdmin === 1 ? 'lo agregó' : 'los agregó'} el admin`)
  return parts.join(' · ')
}

// Lo suyo que todavía no está en la base: «3 por verificar · 1 por corregir · 1 no entró»
export function pendingText(l, { showNotIn = false } = {}) {
  const parts = []
  if (l?.toVerify > 0) parts.push(`${n(l.toVerify)} por verificar`)
  if (l?.returned > 0) parts.push(`${n(l.returned)} por corregir`)
  if (showNotIn && l?.notIn > 0) parts.push(`${n(l.notIn)} no ${l.notIn === 1 ? 'entró' : 'entraron'}`)
  return parts.join(' · ')
}

// ---- Lo que envió a un líder ----

export const DRAFT_CHIPS = [
  { id: 'all', label: 'Todos', states: null },
  { id: 'toVerify', label: 'Por verificar', states: ['to-verify'] },
  { id: 'returned', label: 'Por corregir', states: ['returned'] },
  { id: 'done', label: 'Revisados', states: ['in-base', 'verified', 'reviewed'] },
  { id: 'notIn', label: 'No entraron', states: ['not-in'] },
]

export function draftChipOptions(drafts) {
  return DRAFT_CHIPS.map((c) => ({
    id: c.id,
    label: c.label,
    count: c.states ? drafts.filter((d) => c.states.includes(d.state)).length : drafts.length,
  })).filter((c) => c.id === 'all' || c.count > 0)
}

export function draftMatchesChip(draft, chip) {
  const states = DRAFT_CHIPS.find((c) => c.id === chip)?.states
  return !states || states.includes(draft.state)
}
