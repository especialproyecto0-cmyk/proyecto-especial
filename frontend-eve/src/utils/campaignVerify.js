import { foldText } from './affiliateSearch.js'
import { titleCaseName } from './homeSummary.js'
import { REJECT_OPTIONS } from './coordinatorDigit.js'

// Verificar una campaña entera antes de integrarla (ver pages/CampaignVerify.jsx
// y backend campaign-verify/verify-rules.ts). Lo que falta llega de arriba
// hacia abajo: cada coordinador y sus líderes, y después los afiliados de cada
// líder («grupos»). Lo saltado se marca mientras la pantalla esté abierta.

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// «Devolver para corregir» a la campaña de origen: qué hay que corregir
export const CAMPAIGN_RETURN_OPTIONS = [
  ['cedula', 'La cédula', 'mal escrita, o en el censo sale con otra'],
  ['name', 'El nombre', 'no corresponde a la cédula'],
  ['phone', 'El celular', 'repetido, mal escrito o no es de la persona'],
  ['address', 'La dirección', 'incompleta o mal escrita'],
  ['photo', 'La foto', 'no se ve la cara, borrosa, es de otra persona o falta'],
  ['other', 'Otro dato', 'escribe cuál'],
]

export const CAMPAIGN_RETURN_LABELS = Object.fromEntries(CAMPAIGN_RETURN_OPTIONS.map(([id, label]) => [id, label]))

// «No entra» al verificar otra campaña: los motivos de siempre y, antes de «Otro», el de la foto de
// registro (de una foto, de internet o la misma en varias personas). Ver backend REJECT_REASONS.
// («Ya se había eliminado» es de los afiliados de esta campaña: no va aquí)
export const CAMPAIGN_REJECT_OPTIONS = [
  ...REJECT_OPTIONS.filter(([id]) => id !== 'other' && id !== 'removed_before'),
  ['fake_photo', 'La foto es falsa o repetida'],
  ...REJECT_OPTIONS.filter(([id]) => id === 'other'),
]

// Avisos de cada persona (ver backend alertsFor): cómo se pintan
export const ALERT_TONES = {
  bad: 'bg-red-50 text-red-900 border-red-200',
  warn: 'bg-amber-50 text-amber-900 border-amber-200',
  info: 'bg-field text-ink border-hairline',
}
export const ALERT_SHORT = {
  census: 'No está en el censo',
  cross: 'Ya está en tu campaña',
  inDestination: 'Ya está en tu campaña',
  phone: 'Celular repetido',
  address: 'Dirección repetida',
}

// «El coordinador y sus líderes» o «Líder Carlos Ruiz»
export const groupTitle = (group) => (group?.leaderName ? `Líder ${titleCaseName(group.leaderName)}` : 'El coordinador y sus líderes')

// El siguiente: el primero que no se saltó (null: no queda nada, o solo saltados)
export const nextCedula = (rows, skipped) => rows.find((r) => !skipped.has(r.cedula))?.cedula ?? null

// Los saltados que siguen por verificar
export const keepSkipped = (skipped, rows) => new Set(rows.filter((r) => skipped.has(r.cedula)).map((r) => r.cedula))

// «Vas en 13 de 150 · 2 saltados» del grupo de la persona que se ve
export function groupProgress(groups, rows, row, skipped) {
  if (!row) return null
  const group = groups.find((g) => g.key === row.group)
  if (!group) return null
  const done = Math.max(0, group.total - group.pending)
  const mine = rows.filter((r) => r.group === row.group)
  return {
    title: groupTitle(group),
    coordinatorName: group.coordinatorName,
    position: Math.min(group.total, done + 1),
    total: group.total,
    percent: group.total > 0 ? Math.round((done / group.total) * 100) : 0,
    skipped: mine.filter((r) => skipped.has(r.cedula)).length,
  }
}

export function progressLine(p) {
  if (!p) return ''
  const parts = [`Vas en ${n(p.position)} de ${n(p.total)}`]
  if (p.skipped > 0) parts.push(p.skipped === 1 ? '1 saltado' : `${n(p.skipped)} saltados`)
  return parts.join(' · ')
}

// La tabla: por nombre, cédula o celular (sin importar tildes), por grupo, con aviso o saltados.
// keyOf: la clave de cada fila en «saltados» (la cédula; en lo de los coordinadores, el número de registro)
export function filterCampaignRows(rows, { query = '', group = '', chip = 'all', skipped = new Set(), keyOf = (r) => r.cedula } = {}) {
  const q = foldText(query).trim()
  const digits = q.replace(/[.\s-]/g, '')
  return rows.filter((r) => {
    if (group && r.group !== group) return false
    if (chip === 'alerts' && !(r.alerts?.length > 0)) return false
    if (chip === 'skipped' && !skipped.has(keyOf(r))) return false
    if (!q) return true
    const name = foldText(`${r.firstName ?? ''} ${r.lastName ?? ''}`)
    if (q.split(/\s+/).every((word) => name.includes(word))) return true
    return (
      digits !== '' &&
      (String(r.cedula).includes(digits) ||
        String(r.phone ?? '')
          .replace(/\D/g, '')
          .includes(digits))
    )
  })
}

// ---- En equipo: el paquete, decidir varios, «Ver los N» y atajos ----

// «Líder Carlos Ruiz» o «Ana Gómez y sus líderes» (el paquete que tiene)
export const packetTitle = (packet) =>
  packet?.leaderName ? `Líder ${titleCaseName(packet.leaderName)}` : `${titleCaseName(packet?.coordinatorName ?? '')} y sus líderes`

// Aprobar de a varios: solo los que no tienen avisos (los de aviso se miran uno por uno o con «Ver los N»)
export function splitForApproval(rows, keys, keyOf = (r) => r.cedula) {
  const wanted = new Set(keys)
  const marked = rows.filter((r) => wanted.has(keyOf(r)))
  return { ok: marked.filter((r) => !(r.alerts?.length > 0)), withAlerts: marked.filter((r) => r.alerts?.length > 0) }
}

// Los avisos que se pueden abrir en grupo («Ver los N»): el mismo celular o la misma dirección
export const groupAlerts = (alerts) => (alerts ?? []).filter((a) => (a.kind === 'phone' || a.kind === 'address') && a.count > 1)

// Cómo va una persona del grupo de «Ver los N»
export function groupStatusText(row, rejectLabels = {}, returnLabels = CAMPAIGN_RETURN_LABELS) {
  switch (row.status) {
    case 'ok':
      return '✓ Correcto'
    case 'unlisted':
      return '⚠ Entra, para verificar después'
    case 'rejected':
      return `✗ No entra${row.reason ? `: ${(rejectLabels[row.reason] ?? 'otro motivo').toLowerCase()}` : ''}`
    case 'returned': {
      const fields = (row.returnFields ?? []).map((f) => (returnLabels[f] ?? f).toLowerCase())
      return `↩ Devuelto${fields.length ? `: ${fields.join(', ')}` : ''}`
    }
    default:
      return 'Por verificar'
  }
}

// Atajos de «Uno por uno» (solo cuando no se está escribiendo en un dato)
export const SHORTCUTS = { 1: 'ok', 2: 'unlisted', 3: 'rejected', 4: 'returned', s: 'skip', S: 'skip' }
export function isTyping(target) {
  if (!target || typeof target !== 'object') return false
  const tag = String(target.tagName ?? '').toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true
}
export function shortcutFor(event) {
  if (event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return null
  return SHORTCUTS[event.key] ?? null
}
