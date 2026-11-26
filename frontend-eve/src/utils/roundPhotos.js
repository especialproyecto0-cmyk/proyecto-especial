import { searchMatcher } from './search.js'
// Quitar fotos de una ronda de Pedagogía de Afiliados (Admin): qué está
// marcado y cuántas fotos se quitarían.
//
// groups viene de GET /affiliate-pedagogy/rounds/:id/photos — por
// Coordinador, con sus líderes, cuántas fotos tiene cada uno en la ronda y
// quién las subió. Los afiliados de un líder (con su foto y quién la subió)
// llegan al desplegarlo: GET /affiliate-pedagogy/rounds/:id/photos/:leader.
//
// selected: Map cédula del líder -> 'all' (todas sus fotos) o un Set con las
// cédulas de los afiliados marcados. Marcar el líder entero no necesita
// tener cargados sus afiliados.

export function leaderState(leader, selected) {
  const v = selected.get(leader.leaderCedula)
  if (!v) return 'none'
  return v === 'all' ? 'all' : 'some'
}

export function groupState(group, selected) {
  const states = group.leaders.map((l) => leaderState(l, selected))
  if (states.every((s) => s === 'all')) return 'all'
  return states.every((s) => s === 'none') ? 'none' : 'some'
}

// Marcar un líder entero; si ya estaba entero, desmarcarlo.
export function toggleLeader(leader, selected) {
  const next = new Map(selected)
  if (leaderState(leader, selected) === 'all') next.delete(leader.leaderCedula)
  else next.set(leader.leaderCedula, 'all')
  return next
}

// Marcar un Coordinador marca a todos sus líderes enteros; si ya estaban, los desmarca.
export function toggleGroup(group, selected) {
  const next = new Map(selected)
  const on = groupState(group, selected) !== 'all'
  for (const l of group.leaders) {
    if (on) next.set(l.leaderCedula, 'all')
    else next.delete(l.leaderCedula)
  }
  return next
}

export function isAffiliateSelected(leaderCedula, affiliateCedula, selected) {
  const v = selected.get(leaderCedula)
  return v === 'all' || (v instanceof Set && v.has(affiliateCedula))
}

// Con los afiliados del líder ya cargados: marcados todos → el líder entero;
// ninguno → sin marcar.
function setAffiliates(leader, affiliates, chosen, selected) {
  const next = new Map(selected)
  if (chosen.size === 0) next.delete(leader.leaderCedula)
  else if (affiliates.length > 0 && affiliates.every((a) => chosen.has(a.affiliateCedula))) next.set(leader.leaderCedula, 'all')
  else next.set(leader.leaderCedula, chosen)
  return next
}

function chosenOf(leader, affiliates, selected) {
  const v = selected.get(leader.leaderCedula)
  if (v === 'all') return new Set(affiliates.map((a) => a.affiliateCedula))
  return new Set(v ?? [])
}

export function toggleAffiliate(leader, affiliates, affiliateCedula, selected) {
  const chosen = chosenOf(leader, affiliates, selected)
  if (chosen.has(affiliateCedula)) chosen.delete(affiliateCedula)
  else chosen.add(affiliateCedula)
  return setAffiliates(leader, affiliates, chosen, selected)
}

// "Marcar las de PEDRO": las fotos que subió ese Pedagogo en este líder (y
// las desmarca si ya estaban todas marcadas).
export function togglePedagogo(leader, affiliates, pedagogoCedula, selected) {
  const chosen = chosenOf(leader, affiliates, selected)
  const his = affiliates.filter((a) => a.pedagogoCedula === pedagogoCedula).map((a) => a.affiliateCedula)
  const allOn = his.every((c) => chosen.has(c))
  for (const c of his) {
    if (allOn) chosen.delete(c)
    else chosen.add(c)
  }
  return setAffiliates(leader, affiliates, chosen, selected)
}

export function pedagogoAllSelected(leader, affiliates, pedagogoCedula, selected) {
  const his = affiliates.filter((a) => a.pedagogoCedula === pedagogoCedula)
  return his.length > 0 && his.every((a) => isAffiliateSelected(leader.leaderCedula, a.affiliateCedula, selected))
}

export function selectionTotals(groups, selected) {
  let photos = 0
  let leaders = 0
  for (const g of groups)
    for (const l of g.leaders) {
      const v = selected.get(l.leaderCedula)
      if (!v) continue
      leaders++
      photos += v === 'all' ? l.photos : v.size
    }
  return { photos, leaders }
}

// Lo que va al servidor (DELETE /affiliate-pedagogy/rounds/:id/photos)
export function removeBody(selected) {
  const leaderCedulas = []
  const affiliateCedulas = []
  for (const [leader, v] of selected) {
    if (v === 'all') leaderCedulas.push(leader)
    else affiliateCedulas.push(...v)
  }
  return { leaderCedulas, affiliateCedulas }
}

export const roundPhotoTotal = (groups) => groups.reduce((sum, g) => sum + g.photos, 0)

// "PEDRO PÉREZ 5 · GABY GÓMEZ 2"
export const pedagogosText = (pedagogos) => pedagogos.map((p) => `${p.name} ${p.photos}`).join(' · ')

// Buscar por coordinador, líder o pedagogo: un coordinador que coincide trae
// a todos sus líderes; si no, solo los líderes que coinciden (por su nombre
// o por quién les subió fotos).
export function filterGroups(groups, query) {
  const match = searchMatcher(query)
  if (!match) return groups
  const hit = (name, cedula) => match(name, cedula)
  return groups
    .map((g) =>
      hit(g.coordinatorName, g.coordinatorCedula)
        ? g
        : {
            ...g,
            leaders: g.leaders.filter((l) => hit(l.leaderName, l.leaderCedula) || (l.pedagogos ?? []).some((p) => hit(p.name, p.cedula))),
          },
    )
    .filter((g) => g.leaders.length > 0)
}
