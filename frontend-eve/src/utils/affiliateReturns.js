import { shortDate } from './personPhotos.js'
import { titleCaseName } from './homeSummary.js'

// «Volvieron a entrar» (Validación del Admin): los afiliados que se habían eliminado
// y otro volvió a meter sin pasar por verificación. Ver backend affiliate-removals.

export const RETURNS_PAGE = 30

// El nombre de la persona (como estaba al eliminarla) o su cédula
export const returnName = (r) => titleCaseName(r.name) || `CC ${r.personCedula}`

// «Volvió a entrar el 10 nov 2026 · lo digitó Pedro Gómez»
export function returnedText(r) {
  const who = r.returnedByName ? `lo digitó ${titleCaseName(r.returnedByName)}` : null
  return [`Volvió a entrar el ${shortDate(r.returnedAt)}`, who].filter(Boolean).join(' · ')
}

// Dónde está ahora: con qué líder (o que ya no está como afiliado)
export function nowText(r) {
  if (!r.nowLeaderCedula) return 'Ya no está como afiliado'
  return `Ahora es afiliado de ${titleCaseName(r.nowLeaderName) || `CC ${r.nowLeaderCedula}`}`
}

// «12 por revisar» / «1 por revisar»
export const pendingText = (total) => `${(total ?? 0).toLocaleString('es-CO')} por revisar`

// La ficha: lo que pasó con esa cédula (lo más nuevo primero). Debajo de «Se eliminó antes como
// afiliado», sin repetirlo: «El 3 nov 2026 · Pedagogía de Afiliados (Ronda 1): …»
export function historyLine(h) {
  const text = String(h.text ?? '').replace(/^Ya se eliminó como afiliado el /, 'El ')
  if (!h.returnedAt) return text
  const how = h.returnedVia === 'admin' ? 'la volvió a subir' : 'la volvió a digitar'
  const who = h.returnedByName ? ` (${how} ${titleCaseName(h.returnedByName)})` : ''
  return `${text} · volvió a entrar el ${shortDate(h.returnedAt)}${who}`
}
