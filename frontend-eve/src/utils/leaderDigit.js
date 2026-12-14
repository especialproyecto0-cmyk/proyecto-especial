import { words } from './words.js'
// El líder que digita su propia gente (punto 91 de docs/contexto.md). El Admin se lo prende en
// Digitadores › Líderes que digitan; el servidor dice en cada líder leaderDigit: { state, until,
// source } (state: 'off', 'open' o 'closed'; source: 'own', 'trusted' o 'manualOff').

const TZ = 'America/Bogota'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// «30 nov» (el día de Colombia)
export function shortDay(value) {
  if (!value) return ''
  const parts = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'numeric', timeZone: TZ }).formatToParts(new Date(value))
  const day = parts.find((p) => p.type === 'day')?.value ?? ''
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? 0)
  return `${day} ${MONTHS[month - 1] ?? ''}`.trim()
}

// «30 nov, 6:00 p. m.»
export function dayAndTime(value) {
  if (!value) return ''
  const d = new Date(value)
  const time = d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: TZ })
  return `${shortDay(d)}, ${time}`
}

// La etiqueta en las listas del coordinador: «Puede digitar · hasta el 30 nov» (null si no puede)
export function leaderDigitTag(leaderDigit) {
  if (!leaderDigit || leaderDigit.state === 'off') return null
  if (leaderDigit.state === 'closed') return { tone: 'gray', text: 'Se le cerró el plazo para digitar' }
  return { tone: 'green', text: leaderDigit.until ? `Puede digitar · hasta el ${shortDay(leaderDigit.until)}` : 'Puede digitar' }
}

// Cuántos de sus líderes pueden digitar hoy
export const leadersWhoDigit = (leaders) => (leaders ?? []).filter((l) => l?.leaderDigit?.state === 'open').length

// El aviso arriba de «Mis líderes»: «3 de tus líderes pueden digitar su propia gente…»
export function leadersDigitNotice(leaders) {
  const count = leadersWhoDigit(leaders)
  if (count === 0) return ''
  const many = words().leader.many
  const who = count === 1 ? `1 de tus ${many} puede` : `${count.toLocaleString('es-CO')} de tus ${many} pueden`
  return `${who} digitar su propia gente. Tú también puedes seguir digitando para ${count === 1 ? 'él' : 'ellos'}.`
}

// El aviso del líder en «Mis afiliados»: «Ya puedes digitar tu gente, hasta el 30 nov.»
export function leaderInviteText(me) {
  if (!me || me.digit !== 'open') return ''
  return me.digitUntil ? `Ya puedes digitar tu gente, hasta el ${shortDay(me.digitUntil)}.` : 'Ya puedes digitar tu gente.'
}

// ¿El líder entra al panel con pestañas (Mis afiliados · Digitar · No entró)? Solo si puede digitar,
// si ya digitó antes (para ver lo que no entró) o si le quedó algo guardado sin señal.
export function leaderUsesDigit(me, { queued = 0 } = {}) {
  if (!me?.leaderSelf) return false
  return me.digit !== 'off' || queued > 0 || Boolean(me.leaderSelf.typedBefore && me.showRejected)
}

// ---- Admin: Digitadores › Líderes que digitan ----

// Lo que dice la columna «Digitar» de cada líder
export function leaderDigitCell(row) {
  if (row.state === 'open') {
    const until = row.until ? `hasta el ${dayAndTime(row.until)}` : 'sin fecha límite'
    return { tone: 'ok', title: 'Puede', sub: row.source === 'trusted' ? `por su coordinador de confianza · ${until}` : until }
  }
  if (row.state === 'closed') return { tone: 'warn', title: 'Se cerró el plazo', sub: row.until ? `el ${dayAndTime(row.until)}` : '' }
  return { tone: 'muted', title: 'No puede', sub: row.source === 'manualOff' ? 'Apagado a mano (su coordinador es de confianza)' : '' }
}

// «12 en la base · 5 por revisar · 1 no entró» (lo que digitó él mismo)
export function typedText(typed) {
  const n = (v) => (v ?? 0).toLocaleString('es-CO')
  const parts = []
  if (typed?.inBase > 0) parts.push(`${n(typed.inBase)} en la base`)
  if (typed?.toVerify > 0) parts.push(`${n(typed.toVerify)} por revisar`)
  if (typed?.notIn > 0) parts.push(`${n(typed.notIn)} no ${typed.notIn === 1 ? 'entró' : 'entraron'}`)
  return parts.length ? parts.join(' · ') : 'Nada todavía'
}

// Las cédulas que pega el Admin (o de una columna de Excel): solo números, sin repetir
export function cedulasFromText(text) {
  const seen = new Set()
  for (const piece of String(text ?? '').split(/[\s,;]+/)) {
    const digits = piece.replace(/[.\-']/g, '')
    if (/^\d{5,15}$/.test(digits)) seen.add(digits)
  }
  return [...seen]
}

// El mensaje de WhatsApp para el líder (discreet: la campaña no dice «EVE»)
export function leaderMessage({ name, username, password = null, until, link, discreet = false }) {
  const first =
    String(name ?? '')
      .trim()
      .split(/\s+/)[0] ?? ''
  const hello = first ? `Hola ${first.charAt(0).toUpperCase()}${first.slice(1).toLowerCase()},` : 'Hola,'
  const when = until ? `, hasta el ${dayAndTime(until)}` : ''
  const app = discreet ? 'la app' : 'EVE'
  const lines = [`${hello} ya puedes agregar a tu gente desde tu celular en ${app}${when}.`, `Entra a: ${link}`, `Usuario: ${username}`]
  lines.push(password ? `Contraseña: ${password}` : 'Entra con tu contraseña de siempre.')
  lines.push('Toca «Digitar» y agrega a cada persona con su cédula.')
  return lines.join('\n')
}

// El enlace de WhatsApp con el mensaje ya escrito: al celular del líder si es un celular
// colombiano (como en Cumpleaños); si no, WhatsApp pide escoger a quién mandarlo
export function whatsappLink(phone, text) {
  const digits = String(phone ?? '').replace(/\D/g, '')
  const local = digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits
  const to = /^3\d{9}$/.test(local) ? `57${local}` : ''
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`
}
