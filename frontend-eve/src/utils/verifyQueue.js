import { ALERT_KIND_LABELS } from './coordinatorAlerts.js'
import { foldText } from './affiliateSearch.js'

// «Verificar» con dos vistas (ver pages/CoordinatorVerify.jsx y VerifyTable.jsx):
// «Uno por uno» y «Tabla». Lo que falta llega de líder en líder (primero el
// líder con lo más viejo); lo decidido sale de la lista. Lo saltado se marca
// en este equipo y vuelve al final («¿Revisar los que saltaste?»).

const SKIPPED_KEY = 'eve:verificar:saltados'

export function readSkipped(storage = globalThis.sessionStorage) {
  try {
    const list = JSON.parse(storage?.getItem(SKIPPED_KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter(Number.isInteger) : [])
  } catch {
    return new Set()
  }
}

export function writeSkipped(skipped, storage = globalThis.sessionStorage) {
  try {
    storage?.setItem(SKIPPED_KEY, JSON.stringify([...skipped]))
  } catch {
    // sin almacenamiento: los saltados duran mientras la pantalla esté abierta
  }
}

// Los saltados que siguen por verificar (los decididos en otro lado salen)
export const keepPending = (skipped, rows) => new Set(rows.filter((r) => skipped.has(r.id)).map((r) => r.id))

// El siguiente: el primero que no se saltó. null: no queda nada, o solo saltados.
export const nextId = (rows, skipped) => rows.find((r) => !skipped.has(r.id))?.id ?? null

// «Vas en 13 de 150 · 2 saltados · 5 con alerta» (del líder del registro que se ve)
export function leaderProgress(leaders, rows, row, skipped) {
  if (!row) return null
  const leader = leaders.find((l) => l.leaderCedula === row.leaderCedula && l.coordinatorCedula === row.coordinatorCedula)
  if (!leader) return null
  const mine = rows.filter((r) => r.leaderCedula === row.leaderCedula && r.coordinatorCedula === row.coordinatorCedula)
  const done = Math.max(0, leader.total - leader.pending)
  return {
    leaderName: leader.leaderName,
    coordinatorName: leader.coordinatorName,
    position: Math.min(leader.total, done + 1),
    total: leader.total,
    percent: leader.total > 0 ? Math.round((done / leader.total) * 100) : 0,
    skipped: mine.filter((r) => skipped.has(r.id)).length,
    withAlerts: mine.filter((r) => r.alerts?.length > 0).length,
  }
}

export function progressText(p) {
  if (!p) return ''
  const parts = [`Vas en ${n(p.position)} de ${n(p.total)}`]
  if (p.skipped > 0) parts.push(p.skipped === 1 ? '1 saltado' : `${n(p.skipped)} saltados`)
  if (p.withAlerts > 0) parts.push(`${n(p.withAlerts)} con alerta`)
  return parts.join(' · ')
}

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// ---- La tabla ----

export const TABLE_CHIPS = [
  { id: 'all', label: 'Por verificar' },
  { id: 'alerts', label: 'Con alerta' },
  { id: 'skipped', label: 'Saltados' },
]

export function chipCounts(rows, skipped) {
  return {
    all: rows.length,
    alerts: rows.filter((r) => r.alerts?.length > 0).length,
    skipped: rows.filter((r) => skipped.has(r.id)).length,
  }
}

// Por nombre, cédula o celular, sin importar tildes ni mayúsculas
function matches(row, query) {
  const q = foldText(query).trim()
  if (!q) return true
  const name = foldText(`${row.firstName ?? ''} ${row.lastName ?? ''}`)
  if (q.split(/\s+/).every((word) => name.includes(word))) return true
  const digits = q.replace(/[.\s-]/g, '')
  return (
    digits !== '' &&
    (String(row.cedula).includes(digits) ||
      String(row.phone ?? '')
        .replace(/\D/g, '')
        .includes(digits))
  )
}

export function filterRows(rows, { chip = 'all', query = '', leader = '', skipped = new Set() } = {}) {
  return rows.filter(
    (r) =>
      (chip !== 'alerts' || r.alerts?.length > 0) &&
      (chip !== 'skipped' || skipped.has(r.id)) &&
      (!leader || `${r.coordinatorCedula}|${r.leaderCedula}` === leader) &&
      matches(r, query),
  )
}

// Qué celda resaltar (lo repetido o raro va en amarillo), según las alertas del registro
export function flaggedCells(row) {
  const kinds = new Set((row.alerts ?? []).map((a) => a.kind))
  return {
    phone: kinds.has('phone_repeated') || kinds.has('phone_own') || kinds.has('phone_fake'),
    address: [...kinds].some((k) => k.startsWith('address_')),
    cedula: kinds.has('cedula_sequence'),
  }
}

// «celular repetido · dirección sin apartamento»
export const alertLabels = (row) => [...new Set((row.alerts ?? []).map((a) => ALERT_KIND_LABELS[a.kind]).filter(Boolean))]

// El admin verifica lo de todos (Cargas › Digitadores › Verificar): primero
// los coordinadores que solo él puede verificar (sin verificador) y después
// los que tienen («puedes ayudar»). El verificador: sus coordinadores, sin títulos.
export function verifyGroups(coordinators, admin) {
  if (!admin) return [['', coordinators]]
  return [
    ['Solo tú · sin verificador', coordinators.filter((c) => !c.verifierName)],
    ['Con verificador · puedes ayudar', coordinators.filter((c) => c.verifierName)],
  ].filter(([, list]) => list.length > 0)
}
