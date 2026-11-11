import { shortDate } from './notebook.js'
import { titleCaseName } from './homeSummary.js'

// Contactos de «Mi libreta» del Visor y «Del Visor» del Admin (ver backend notebook/contacts.service.ts y ADR 0009).

// Los botones de estado (la llave es la del servidor)
export const CONTACT_STATES = [
  ['all', 'Todos'],
  ['unsent', 'Sin mandar'],
  ['pending', 'Esperando'],
  ['added', 'Ya son afiliados'],
  ['rejected', 'No se agregaron'],
  ['inEve', 'Ya están en la campaña'],
]

export const contactName = (c) => titleCaseName(c.name || `${c.firstName ?? ''} ${c.lastName ?? ''}`) || 'Sin nombre'

export const initials = (c) =>
  contactName(c)
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toLocaleUpperCase('es')

// La etiqueta de cómo va (al lado del nombre)
export function contactBadge(c) {
  if (c.pending) return { text: 'Guardado en este equipo', tone: 'muted' }
  if (c.status === 'pending') return { text: 'Esperando al admin', tone: 'warn' }
  if (c.status === 'added') return { text: 'Ya es afiliado', tone: 'ok' }
  if (c.status === 'rejected') return { text: 'No se agregó', tone: 'bad' }
  if (c.inEve) return { text: 'Ya está en la campaña', tone: 'ok' }
  if (!c.cedula) return { text: 'Sin cédula', tone: 'muted' }
  return { text: 'No está en la campaña', tone: 'accent' }
}

// La línea de abajo: lo que más le sirve al Visor de ese contacto
export function contactLine(c) {
  if (c.pending) return 'Se sube solo cuando vuelva la señal'
  if (c.status === 'pending')
    return [`Lo mandaste ${sentDay(c.sentAt)}`, c.leaderName ? `con el líder ${titleCaseName(c.leaderName)}` : null]
      .filter(Boolean)
      .join(' · ')
  if (c.status === 'added') return c.addedLeaderName ? `Afiliado de ${titleCaseName(c.addedLeaderName)}` : 'Ya entró como afiliado'
  if (c.status === 'rejected')
    return `No se agregó: ${c.rejectText ?? 'sin motivo'}${c.rejectNote && c.rejectReason !== 'cruce' ? ` (${c.rejectNote})` : ''}`
  if (c.inEve) return `Ya está en la campaña: ${inEveLabel(c.inEve)}`
  if (c.sendProblem === 'falta la cédula') return 'Para pasarlo a afiliado falta su cédula'
  if (c.sendProblem === 'faltan los apellidos') return 'Para pasarlo a afiliado faltan sus apellidos'
  return [c.phone, c.place].filter(Boolean).join(' · ') || 'Listo para pasar a afiliado'
}

const sentDay = (at) => {
  const day = shortDate(at)
  return day === 'hoy' || day === 'ayer' ? day : `el ${day}`
}

// «afiliado de MARTA DÍAZ» → «afiliado de Marta Díaz»
export const inEveLabel = (text) => String(text ?? '').replace(/^(afiliado de )(.+)$/, (_, a, b) => `${a}${titleCaseName(b)}`)

// Se puede marcar para mandar (lo demás sale sin casilla)
export const canSend = (c) => !c.pending && !c.sendProblem

const names = (list, max = 3) => {
  const shown = list.slice(0, max).map((s) => `${contactName(s)} (${s.reason})`)
  return list.length > max ? `${shown.join(', ')} y ${list.length - max} más` : shown.join(', ')
}

// «Se mandaron 8 al admin. 2 no: Óscar Pájaro (falta la cédula), …»
export function sendResultText(res) {
  const sent = res?.sent ?? 0
  const skipped = res?.skipped ?? []
  const head =
    sent === 0 ? 'No se mandó ninguno.' : `${sent === 1 ? 'Se mandó 1' : `Se mandaron ${sent.toLocaleString('es-CO')}`} al admin.`
  return skipped.length ? `${head} ${skipped.length === 1 ? '1 no' : `${skipped.length} no`}: ${names(skipped)}.` : head
}

// ---- «Del Visor» (Admin) ----

export const REJECT_OPTIONS = [
  ['no_vota', 'No vota aquí'],
  ['ya_esta', 'Ya está en la campaña'],
  ['datos', 'Datos incompletos o mal escritos'],
  ['otro', 'Otro (escribe el motivo)'],
]

// Lo que el Admin mira antes de agregar
export function reviewChips(r) {
  const chips = []
  if (r.inEve) chips.push({ text: `Ya está en la campaña: ${inEveLabel(r.inEve)}`, tone: 'bad' })
  if (r.removedBefore) chips.push({ text: r.removedBefore, tone: 'bad' })
  if (r.repeated) chips.push({ text: 'La cédula se repite en lo que mandó el Visor', tone: 'warn' })
  if (r.census?.found) chips.push({ text: `Sale en el censo${r.census.mesa ? ` · mesa ${r.census.mesa}` : ''}`, tone: 'ok' })
  else if (r.census && !r.census.found) chips.push({ text: 'No sale en el censo', tone: 'warn' })
  if (chips.length === 0) chips.push({ text: 'Nuevo: no está en la campaña', tone: 'ok' })
  return chips
}

export const canAdd = (r) => !r.inEve

// «Entraron 3. 1 no: Jairo Peña (Cruzado no ingresado…)»
export function addResultText(res) {
  const added = res?.added ?? 0
  const failed = (res?.results ?? []).filter((x) => !x.ok)
  const head =
    added === 0 ? 'No entró ninguno.' : added === 1 ? 'Entró 1 como afiliado.' : `Entraron ${added.toLocaleString('es-CO')} como afiliados.`
  if (!failed.length) return head
  const shown = failed.slice(0, 3).map((f) => `${titleCaseName(f.name)} (${f.message})`)
  return `${head} ${failed.length === 1 ? '1 no' : `${failed.length} no`}: ${shown.join(', ')}${failed.length > 3 ? ` y ${failed.length - 3} más` : ''}.`
}

// ---- Sin señal: los contactos nuevos quedan en el equipo hasta subirse ----

export const contactsKey = (owner) => `eve:libreta:contactosPorSubir:${owner}`

export function readPendingContacts(owner, storage = globalThis.localStorage) {
  if (!owner || !storage) return []
  try {
    const parsed = JSON.parse(storage.getItem(contactsKey(owner)) ?? '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// false: no se pudo guardar en el equipo (sin espacio)
export function writePendingContacts(owner, list, storage = globalThis.localStorage) {
  if (!owner || !storage) return false
  try {
    if (!list.length) storage.removeItem(contactsKey(owner))
    else storage.setItem(contactsKey(owner), JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

export const queueContact = (list, contact) => [...list.filter((c) => c.clientId !== contact.clientId), contact]
export const dropContact = (list, clientId) => list.filter((c) => c.clientId !== clientId)
