// Super Admin › Respaldos: cómo se muestra la lista (por día, en hora de
// Colombia), qué es cada uno, cuándo vence, y el estado de arriba.

const BOGOTA_MS = 5 * 3600 * 1000 // Colombia no cambia de hora: siempre UTC-5
const DAY_MS = 24 * 3600 * 1000
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// Una fecha con los campos UTC en hora de Colombia
const local = (iso) => new Date(new Date(iso).getTime() - BOGOTA_MS)
// El número del día en Colombia (para contar días de calendario)
const dayNumber = (iso) => Math.floor((new Date(iso).getTime() - BOGOTA_MS) / DAY_MS)

export const number = (n) => Number(n ?? 0).toLocaleString('es-CO')

export function size(bytes) {
  if (bytes >= 1e6) return `${(bytes / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB`
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`
}

// "3:02 a. m." (con espacios que no parten la línea: no queda "a." arriba y "m." abajo)
export function timeText(iso) {
  const d = local(iso)
  const h = d.getUTCHours()
  return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}\u00a0${h < 12 ? 'a.\u00a0m.' : 'p.\u00a0m.'}`
}

// "21 de octubre" (con el año si no es el de hoy)
function longDate(iso, now) {
  const d = local(iso)
  const year = d.getUTCFullYear() !== local(now).getUTCFullYear() ? ` de ${d.getUTCFullYear()}` : ''
  return `${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}${year}`
}

// "12 oct" (con el año si no es el de hoy)
export function shortDate(iso, now) {
  const d = local(iso)
  const year = d.getUTCFullYear() !== local(now).getUTCFullYear() ? ` ${d.getUTCFullYear()}` : ''
  return `${d.getUTCDate()} ${SHORT[d.getUTCMonth()]}${year}`
}

// Encabezado de cada día: "Hoy, 21 de octubre", "Ayer, 20 de octubre", "12 de octubre"
export function dayTitle(iso, now) {
  const diff = dayNumber(now) - dayNumber(iso)
  if (diff === 0) return `Hoy, ${longDate(iso, now)}`
  if (diff === 1) return `Ayer, ${longDate(iso, now)}`
  return longDate(iso, now)
}

// "hoy, 10:41 a. m." / "ayer, 3:01 a. m." / "12 oct, 9:20 a. m."
export function whenText(iso, now) {
  const diff = dayNumber(now) - dayNumber(iso)
  const day = diff === 0 ? 'hoy' : diff === 1 ? 'ayer' : shortDate(iso, now)
  return `${day}, ${timeText(iso)}`
}

// Para "el respaldo de…": "de hoy, 10:41 a. m." / "de ayer, 3:01 a. m." / "del 12 oct, 9:20 a. m."
export function ofText(iso, now) {
  const text = whenText(iso, now)
  return /^\d/.test(text) ? `del ${text}` : `de ${text}`
}

// "21 oct 2026, 3:02 a. m." (siempre con el año: para los detalles)
export function fullText(iso) {
  const d = local(iso)
  return `${d.getUTCDate()} ${SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${timeText(iso)}`
}

// "hace menos de una hora", "hace 5 h", "ayer", "hace 23 días"
export function agoText(iso, now) {
  const hours = Math.floor((new Date(now).getTime() - new Date(iso).getTime()) / 3600_000)
  if (hours < 1) return 'hace menos de una hora'
  if (hours < 24) return `hace ${hours} h`
  const days = dayNumber(now) - dayNumber(iso)
  return days <= 1 ? 'ayer' : `hace ${days} días`
}

// ---- Qué es cada uno ----

export const KINDS = [
  { id: 'all', label: 'Todos' },
  { id: 'auto', label: 'De cada noche' },
  { id: 'before', label: 'Antes de un cambio' },
  { id: 'manual', label: 'Manuales' },
  { id: 'uploaded', label: 'Subidos' },
]

export const kindOf = (b) => (b.uploaded ? 'uploaded' : b.kind)

export function backupTitle(b) {
  if (b.uploaded) return 'Subido desde el computador'
  if (b.kind === 'auto') return 'De cada noche'
  if (b.kind === 'manual') return 'Hecho a mano'
  return b.reason ? `Antes de: ${b.reason}` : 'Antes de un cambio'
}

export function backupIcon(b) {
  if (b.uploaded) return '⬆'
  if (b.kind === 'auto') return '🌙'
  if (b.kind === 'manual') return '💾'
  return b.deletedCampaignId ? '🗑' : '⚠'
}

// "Las 3 campañas" / "Campaña Concejo" / "Concejo, Edil Norte" / "Cámara repre (eliminada)"
// liveIds: las campañas de hoy (las que no están, se marcan como eliminadas)
export function scopeText(b, liveIds = null) {
  const names = b.campaigns.map((c) => (liveIds && !liveIds.has(c.id) ? `${c.name} (eliminada)` : c.name))
  if (b.scope === 'all') return names.length === 1 ? names[0] : `Las ${names.length} campañas`
  return names.join(', ')
}

// "vence en 13 días" / "vence mañana" / "se quita en 5 h" (los subidos) / null (no se borra solo)
export function expiryText(b, now) {
  if (!b.expiresAt) return null
  if (b.uploaded) {
    const hours = Math.max(1, Math.ceil((new Date(b.expiresAt).getTime() - new Date(now).getTime()) / 3600_000))
    return `se quita en ${hours} h`
  }
  const days = dayNumber(b.expiresAt) - dayNumber(now)
  if (days <= 0) return 'vence hoy'
  if (days === 1) return 'vence mañana'
  return `vence en ${days} días`
}

// ---- La lista ----

export function kindCounts(backups) {
  const counts = { all: backups.length }
  for (const b of backups) counts[kindOf(b)] = (counts[kindOf(b)] ?? 0) + 1
  return counts
}

// Las campañas que aparecen en los respaldos, en dos grupos:
// - current: las de hoy, con el nombre que tienen hoy, de la A a la Z;
// - gone: las que ya no existen (solo quedan en respaldos), de la más reciente
//   a la más vieja, con la fecha en que se eliminaron (deletedAt) o la de su
//   último respaldo (lastAt): es lo que distingue dos con el mismo nombre.
// Cada una con cuántos respaldos tiene. live: las campañas de hoy ({ id, name });
// sin el dato, todas cuentan como de hoy. Los respaldos llegan del más nuevo al más viejo.
export function campaignOptions(backups, live = null) {
  const seen = new Map()
  for (const b of backups) {
    for (const c of b.campaigns) {
      const o = seen.get(c.id) ?? { id: c.id, name: c.name, count: 0, lastAt: b.createdAt, deletedAt: null }
      o.count += 1
      seen.set(c.id, o)
    }
    const deleted = seen.get(b.deletedCampaignId)
    if (deleted && !deleted.deletedAt) deleted.deletedAt = b.createdAt
  }
  const liveNames = live ? new Map(live.map((c) => [c.id, c.name])) : null
  const all = [...seen.values()]
  const current = all
    .filter((o) => !liveNames || liveNames.has(o.id))
    .map((o) => ({ ...o, name: liveNames?.get(o.id) ?? o.name, gone: false }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const gone = all
    .filter((o) => liveNames && !liveNames.has(o.id))
    .map((o) => ({ ...o, gone: true }))
    .sort((a, b) => (b.deletedAt ?? b.lastAt).localeCompare(a.deletedAt ?? a.lastAt))
  // Mismo nombre y mismo día: también la hora; y si hasta el minuto coincide, su número
  const repeats = (key) => {
    const count = new Map()
    for (const o of gone) count.set(key(o), (count.get(key(o)) ?? 0) + 1)
    return (o) => count.get(key(o)) > 1
  }
  const at = (o) => o.deletedAt ?? o.lastAt
  const sameDay = repeats((o) => `${o.name}|${Boolean(o.deletedAt)}|${dayNumber(at(o))}`)
  const sameMinute = repeats((o) => `${o.name}|${Boolean(o.deletedAt)}|${Math.floor(new Date(at(o)).getTime() / 60_000)}`)
  for (const o of gone) {
    o.withTime = sameDay(o)
    o.withNumber = sameMinute(o)
  }
  return { current, gone }
}

const backupsText = (n) => (n === 1 ? '1 respaldo' : `${number(n)} respaldos`)

// «RC · 12 respaldos» / «Rachid · eliminada el 27 oct · 3 respaldos»
export function campaignOptionLabel(o, now) {
  if (!o.gone) return `${o.name} · ${backupsText(o.count)}`
  const at = o.deletedAt ?? o.lastAt
  const day = `${shortDate(at, now)}${o.withTime ? `, ${timeText(at)}` : ''}`
  const when = o.deletedAt ? `eliminada el ${day}` : `último respaldo del ${day}`
  return `${o.name}${o.withNumber ? ` (n.º ${o.id})` : ''} · ${when} · ${backupsText(o.count)}`
}

export function filterBackups(backups, kind, campaignId) {
  return backups.filter(
    (b) => (kind === 'all' || kindOf(b) === kind) && (campaignId == null || b.campaigns.some((c) => c.id === campaignId)),
  )
}

// [{ key, title, items }] — llegan del más nuevo al más viejo y así quedan
export function groupByDay(backups, now) {
  const groups = []
  for (const b of backups) {
    const key = dayNumber(b.createdAt)
    if (groups.at(-1)?.key !== key) groups.push({ key, title: dayTitle(b.createdAt, now), items: [] })
    groups.at(-1).items.push(b)
  }
  return groups
}

// ---- Arriba: ¿estás protegido? ----

export const COPY_STALE_DAYS = 15

// 'error' (el último intento falló), 'none' (no hay ninguno de cada noche),
// 'stale' (el de anoche no se hizo), 'local' (modo de prueba) u 'ok'
export function protection(data) {
  if (data.nightly?.lastError) return 'error'
  if (!data.lastAuto) return 'none'
  if (new Date(data.now).getTime() - new Date(data.lastAuto.createdAt).getTime() > DAY_MS + 2 * 3600 * 1000) return 'stale'
  if (data.store !== 's3') return 'local'
  return 'ok'
}

// La copia más nueva que se bajó al computador: de hace cuántos días son sus datos
export function copyAge(lastCopy, now) {
  if (!lastCopy) return { days: null, stale: true }
  const days = Math.max(0, dayNumber(now) - dayNumber(lastCopy.backupCreatedAt))
  return { days, stale: days > COPY_STALE_DAYS }
}

// El más nuevo de todas las campañas (para "Descargar el más reciente")
export const newestFull = (backups) => backups.find((b) => b.scope === 'all' && !b.uploaded) ?? null

// ---- Restaurar: qué vuelve y qué se pierde ----

const COUNTS = [
  ['affiliates', 'Afiliados'],
  ['leaders', 'Líderes'],
  ['coordinators', 'Coordinadores'],
  ['users', 'Usuarios'],
]

// Para cada cosa: cuántos hay en el respaldo, cuántos hoy (null si la campaña
// ya no existe) y qué pasa al restaurar
export function restoreRows(campaign) {
  const today = campaign.current ? (campaign.current.counts ?? null) : null
  return COUNTS.map(([key, label]) => {
    const backup = campaign.counts?.[key] ?? 0
    const now = campaign.current ? (today?.[key] ?? 0) : null
    const diff = backup - (now ?? 0)
    let change
    if (diff > 0) change = { tone: 'gain', text: `vuelven ${number(diff)}` }
    else if (diff < 0) change = { tone: 'lose', text: `hoy hay ${number(-diff)} más: se pierde${-diff === 1 ? '' : 'n'}` }
    else change = { tone: 'same', text: now === null ? '—' : 'igual' }
    return { key, label, backup, now, change }
  })
}
