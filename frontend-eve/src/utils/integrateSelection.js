// Integrar específico (Llevar gente a otra campaña): qué está marcado en el
// árbol del origen y qué se le manda al servidor.
//
// El árbol: grupo › coordinador › líder › afiliado (GET /platform/campaigns/:id/tree;
// los afiliados de un líder llegan al abrirlo). Cada nodo tiene una llave
// 'c:<cédula>', 'l:<cédula>' o 'a:<cédula>'.
//
// Marcar es por herencia: un nodo sin marca propia está como su padre. Así,
// marcar a una coordinadora marca a todos sus líderes (ella incluida si
// también es líder) y a sus afiliados, aunque no se hayan cargado; desmarcar
// a uno de ellos lo deja por fuera. explicit: Map llave -> true/false, solo
// con lo que difiere del padre.
//
// Lo que se manda: las "raíces" (lo marcado cuyo padre no lo está), cada una
// con su lugar en el destino, y los desmarcados debajo de una raíz (exclude).

export const nodeKey = (role, cedula) => `${role === 'coordinator' ? 'c' : role === 'leader' ? 'l' : 'a'}:${cedula}`

const ROLE_OF = { c: 'coordinator', l: 'leader', a: 'affiliate' }

// nodes: Map llave -> { key, role, cedula, name, parent, children, affiliates (líder), group (coordinador) }
export function buildIndex(tree) {
  const nodes = new Map()
  for (const group of tree?.groups ?? []) {
    for (const c of group.coordinators) {
      const ck = nodeKey('coordinator', c.cedula)
      nodes.set(ck, { key: ck, role: 'coordinator', cedula: c.cedula, name: c.name, parent: null, children: [], group: group.code })
      for (const l of c.leaders) {
        const lk = nodeKey('leader', l.cedula)
        nodes.set(lk, {
          key: lk,
          role: 'leader',
          cedula: l.cedula,
          name: l.name,
          parent: ck,
          children: [],
          affiliates: l.affiliates,
          loaded: false,
        })
        nodes.get(ck).children.push(lk)
      }
    }
  }
  return { nodes }
}

// Los afiliados de un líder, al abrirlo (o los que llegan por cédulas pegadas).
export function withAffiliates(index, leaderCedula, list, { complete = true } = {}) {
  const lk = nodeKey('leader', leaderCedula)
  const leader = index.nodes.get(lk)
  if (!leader) return index
  const nodes = new Map(index.nodes)
  const children = new Set(leader.children)
  for (const a of list) {
    const ak = nodeKey('affiliate', a.cedula)
    if (!nodes.has(ak)) nodes.set(ak, { key: ak, role: 'affiliate', cedula: a.cedula, name: a.name, parent: lk, children: [] })
    children.add(ak)
  }
  nodes.set(lk, { ...leader, children: [...children], loaded: leader.loaded || complete })
  return { nodes }
}

export function isSelected(index, explicit, key) {
  for (let k = key; k; k = index.nodes.get(k)?.parent ?? null) {
    if (explicit.has(k)) return explicit.get(k)
  }
  return false
}

function isUnder(index, key, ancestor) {
  for (let k = index.nodes.get(key)?.parent ?? null; k; k = index.nodes.get(k)?.parent ?? null) {
    if (k === ancestor) return true
  }
  return false
}

// Poner un nodo en marcado/desmarcado: lo de abajo vuelve a heredar de él.
export function setSelected(index, explicit, key, value) {
  const next = new Map(explicit)
  for (const k of explicit.keys()) if (isUnder(index, k, key)) next.delete(k)
  const parent = index.nodes.get(key)?.parent
  const inherited = parent ? isSelected(index, next, parent) : false
  if (value === inherited) next.delete(key)
  else next.set(key, value)
  return next
}

export const toggle = (index, explicit, key) => setSelected(index, explicit, key, !isSelected(index, explicit, key))

// Cuántos afiliados lleva cada líder y cuántos líderes y afiliados cada
// coordinador; las raíces y los desmarcados.
export function selectionSummary(index, explicit) {
  const sel = (k) => isSelected(index, explicit, k)
  // Afiliados con marca propia, por líder: los que se quitan (false) o se agregan (true)
  const marked = new Map()
  for (const [k, value] of explicit) {
    const node = index.nodes.get(k)
    if (node?.role !== 'affiliate') continue
    const m = marked.get(node.parent) ?? { on: 0, off: 0 }
    if (value) m.on++
    else m.off++
    marked.set(node.parent, m)
  }

  const perLeader = new Map()
  const perCoordinator = new Map()
  const roots = { coordinators: [], leaders: [], affiliates: [] }
  const exclude = []
  let leaders = 0
  let affiliates = 0
  for (const node of index.nodes.values()) {
    if (node.role === 'coordinator') {
      if (sel(node.key)) roots.coordinators.push(node)
      continue
    }
    if (node.role === 'leader') {
      const on = sel(node.key)
      const m = marked.get(node.key) ?? { on: 0, off: 0 }
      const count = on ? node.affiliates - m.off : m.on
      perLeader.set(node.key, { selected: on, affiliates: count, total: node.affiliates })
      affiliates += count
      if (on) leaders++
      const parentOn = sel(node.parent)
      if (on && !parentOn) roots.leaders.push(node)
      if (!on && parentOn) exclude.push(node.cedula)
      const pc = perCoordinator.get(node.parent) ?? { leaders: 0, totalLeaders: 0, affiliates: 0, totalAffiliates: 0 }
      pc.totalLeaders++
      pc.totalAffiliates += node.affiliates
      if (on) pc.leaders++
      pc.affiliates += count
      perCoordinator.set(node.parent, pc)
      continue
    }
    // afiliado (cargado)
    if (!explicit.has(node.key)) continue
    const parentOn = sel(node.parent)
    if (explicit.get(node.key) && !parentOn) roots.affiliates.push(node)
    if (!explicit.get(node.key) && parentOn) exclude.push(node.cedula)
  }
  return {
    coordinators: roots.coordinators.length,
    leaders,
    affiliates,
    perLeader,
    perCoordinator,
    roots,
    exclude,
    empty: roots.coordinators.length + roots.leaders.length + roots.affiliates.length === 0,
  }
}

// "Llevas 1 coordinadora · 4 líderes · 143 afiliados"
export function selectionCountText(s) {
  const part = (n, one, many) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`
  return [
    s.coordinators && part(s.coordinators, 'coordinador', 'coordinadores'),
    s.leaders && part(s.leaders, 'líder', 'líderes'),
    s.affiliates && part(s.affiliates, 'afiliado', 'afiliados'),
  ]
    .filter(Boolean)
    .join(' · ')
}

// "ADRIANA RAMOS con su gente, LUIS MORA con sus afiliados y 2 afiliados sueltos"
export function selectionDetailText(s) {
  const names = (list, tail) => {
    if (list.length === 0) return null
    const shown = list.slice(0, 2).map((n) => n.name)
    const rest = list.length - shown.length
    return `${shown.join(', ')}${rest > 0 ? ` y ${rest} más` : ''} ${tail}`
  }
  const parts = [
    names(s.roots.coordinators, 'con su gente'),
    names(s.roots.leaders, 'con sus afiliados'),
    s.roots.affiliates.length > 0 &&
      `${s.roots.affiliates.length} ${s.roots.affiliates.length === 1 ? 'afiliado suelto' : 'afiliados sueltos'}`,
  ].filter(Boolean)
  if (parts.length <= 1) return parts[0] ?? ''
  return `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`
}

// Lo que va al servidor (POST /platform/integrate/selected[/preview]).
// targets: Map llave de la raíz -> grupo / coordinador / líder del destino.
export function integrateBody({ sourceId, destinationId, summary, targets, bring }) {
  const target = (node) => targets.get(node.key) ?? ''
  return {
    sourceId,
    destinationId,
    coordinators: summary.roots.coordinators.map((n) => ({ cedula: n.cedula, group: target(n) })),
    leaders: summary.roots.leaders.map((n) => ({ cedula: n.cedula, coordinator: target(n) })),
    affiliates: summary.roots.affiliates.map((n) => ({ cedula: n.cedula, leader: target(n) })),
    exclude: summary.exclude,
    bring: [...bring],
  }
}

// Qué falta en el paso 2 (null = ya todos tienen dónde entrar).
export function placementBlocker(summary, targets) {
  const missing = { coordinators: 0, leaders: 0, affiliates: 0 }
  for (const kind of Object.keys(missing)) for (const n of summary.roots[kind]) if (!targets.get(n.key)) missing[kind]++
  const parts = [
    missing.coordinators && `el grupo de ${missing.coordinators} ${missing.coordinators === 1 ? 'coordinador' : 'coordinadores'}`,
    missing.leaders && `el coordinador de ${missing.leaders} ${missing.leaders === 1 ? 'líder' : 'líderes'}`,
    missing.affiliates && `el líder de ${missing.affiliates} ${missing.affiliates === 1 ? 'afiliado' : 'afiliados'}`,
  ].filter(Boolean)
  return parts.length ? `Falta elegir ${parts.join(', ')}.` : null
}

export const roleFromKey = (key) => ROLE_OF[key[0]]
