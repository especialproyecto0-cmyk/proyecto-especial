// Plazo de acceso de una cuenta (Credenciales › Plazo): hasta esa fecha y hora
// puede entrar; después la app la saca ("Tu plazo de acceso terminó."). Todo
// en hora de Colombia (UTC-5, sin horario de verano), aunque el celular de
// quien lo pone esté en otra zona.

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const BOGOTA_OFFSET = -5 * HOUR

// Mínimo que se puede poner (el servidor también lo exige).
export const MIN_ACCESS_MS = HOUR
// "Vence pronto": menos de esto.
export const SOON_MS = DAY

// Aviso que manda el heartbeat con el plazo de quien está adentro (ver useHeartBeat).
export const ACCESS_UNTIL_EVENT = 'eve:access-until'

// Mientras el coordinador está en Digitar, el plazo de su cuenta va junto con
// el de digitar en una sola línea (ver digitBanner en coordinatorDigit.js): el
// aviso de arriba (AccessDeadlineBanner) se esconde. hideAccessBanner()
// devuelve con qué volver a mostrarlo.
export const ACCESS_BANNER_EVENT = 'eve:access-banner'
let hiders = 0
export const accessBannerHidden = () => hiders > 0
export function hideAccessBanner() {
  hiders++
  window.dispatchEvent(new Event(ACCESS_BANNER_EVENT))
  return () => {
    hiders--
    window.dispatchEvent(new Event(ACCESS_BANNER_EVENT))
  }
}

// Atajos del diálogo de plazo, en orden.
export const PLAZO_OPTIONS = [
  ['8h', '8 horas'],
  ['1d', '1 día'],
  ['1w', '1 semana'],
  ['2w', '2 semanas'],
  ['month', 'Fin de mes'],
  ['custom', 'Fecha y hora…'],
]

// Fecha de Colombia de un instante: { y, m (1-12), d, h, min, weekday (0 = domingo) }
function bogota(date) {
  const t = new Date(new Date(date).getTime() + BOGOTA_OFFSET)
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    h: t.getUTCHours(),
    min: t.getUTCMinutes(),
    weekday: t.getUTCDay(),
  }
}

// El instante de esa fecha y hora de Colombia (Date.UTC acepta días u horas de más).
function fromBogota(y, m, d, h, min) {
  return new Date(Date.UTC(y, m - 1, d, h, min) - BOGOTA_OFFSET)
}

// 11:59 p. m. del día que cae `days` días después de hoy (en Colombia).
function endOfDayAfter(now, days) {
  const { y, m, d } = bogota(now)
  return fromBogota(y, m, d + days, 23, 59)
}

// El instante en que vence cada atajo. custom: { date: 'AAAA-MM-DD', time: 'HH:MM' }
export function deadlineFor(option, now = new Date(), custom = {}) {
  if (option === '8h') return new Date(new Date(now).getTime() + 8 * HOUR)
  if (option === '1d') return endOfDayAfter(now, 1)
  if (option === '1w') return endOfDayAfter(now, 7)
  if (option === '2w') return endOfDayAfter(now, 14)
  if (option === 'month') {
    const { y, m } = bogota(now)
    return fromBogota(y, m + 1, 0, 23, 59) // día 0 del mes siguiente = último de este
  }
  if (option === 'custom') {
    const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(custom.date ?? '')
    const time = /^(\d{2}):(\d{2})$/.exec(custom.time || '23:59')
    if (!date || !time) return null
    return fromBogota(+date[1], +date[2], +date[3], +time[1], +time[2])
  }
  return null
}

// Hoy en Colombia, para el valor inicial de "Fecha y hora…" ('AAAA-MM-DD').
export function bogotaDateInput(date = new Date()) {
  const { y, m, d } = bogota(date)
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

// Por qué no sirve ese plazo, o '' si sirve.
export function deadlineProblem(until, now = new Date()) {
  if (!until || Number.isNaN(until.getTime())) return 'Elige la fecha y la hora.'
  if (until.getTime() - new Date(now).getTime() < MIN_ACCESS_MS) return 'El plazo mínimo es 1 hora desde ahora.'
  return ''
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const two = (n) => String(n).padStart(2, '0')

// "6:15 p. m."
export function timeText(date) {
  const { h, min } = bogota(date)
  return `${h % 12 === 0 ? 12 : h % 12}:${two(min)} ${h < 12 ? 'a. m.' : 'p. m.'}`
}

// "20/10"
const dayMonth = (date) => {
  const { d, m } = bogota(date)
  return `${two(d)}/${two(m)}`
}

// Cuántos días de calendario (en Colombia) hay de now a date.
function calendarDays(now, date) {
  const a = bogota(now)
  const b = bogota(date)
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY)
}

// "hoy a las 6:15 p. m." · "mañana a las 11:59 p. m." · "martes 20/10 a las 11:59 p. m."
export function deadlineSentence(until, now = new Date()) {
  const days = calendarDays(now, until)
  const when = days === 0 ? 'hoy' : days === 1 ? 'mañana' : `${WEEKDAYS[bogota(until).weekday]} ${dayMonth(until)}`
  return `${when} a las ${timeText(until)}`
}

// "hasta hoy a las 6:15 p. m." · "hasta el martes 20/10 a las 11:59 p. m."
export function untilPhrase(until, now = new Date()) {
  const sentence = deadlineSentence(until, now)
  return calendarDays(now, until) >= 2 ? `hasta el ${sentence}` : `hasta ${sentence}`
}

export const accessExpired = (user, now = Date.now()) =>
  Boolean(user?.accessUntil) && new Date(user.accessUntil).getTime() <= new Date(now).getTime()

// Le queda menos de 24 horas (y todavía no vence).
export function accessExpiresSoon(user, now = Date.now()) {
  if (!user?.accessUntil || accessExpired(user, now)) return false
  return new Date(user.accessUntil).getTime() - new Date(now).getTime() < SOON_MS
}

// "3 h 20 min" · "25 min"
export function remainingText(ms) {
  const totalMin = Math.max(1, Math.ceil(ms / 60000))
  const h = Math.floor(totalMin / 60)
  const min = totalMin % 60
  if (h === 0) return `${min} min`
  return min === 0 ? `${h} h` : `${h} h ${min} min`
}

// Lo que dice la lista de Credenciales del plazo de cada cuenta.
// tone: 'none' (sin plazo) · 'normal' · 'soon' (menos de 24 h) · 'expired'
export function accessLabel(user, now = Date.now()) {
  if (!user?.accessUntil) return { text: 'Sin plazo', tone: 'none' }
  const until = new Date(user.accessUntil)
  if (accessExpired(user, now)) return { text: `Venció el ${dayMonth(until)}, ${timeText(until)}`, tone: 'expired' }
  const left = until.getTime() - new Date(now).getTime()
  if (left < SOON_MS) return { text: `Vence en ${remainingText(left)}`, tone: 'soon' }
  if (calendarDays(now, until) === 1) return { text: `Vence mañana a las ${timeText(until)}`, tone: 'normal' }
  const { h, min } = bogota(until)
  const endOfDay = h === 23 && min === 59
  return { text: `Vence el ${dayMonth(until)}${endOfDay ? '' : `, ${timeText(until)}`}`, tone: 'normal' }
}

// Aviso arriba para quien está adentro y tiene plazo:
// - con menos de 24 horas, naranja y sin cerrar: "Tu acceso vence hoy a las 6:15 p. m."
// - antes, azul y se puede cerrar: "Tu acceso es hasta el martes 20/10 a las 11:59 p. m."
// null si no tiene plazo (o ya venció: ahí la app ya lo sacó).
// La hora ya termina en punto ("p. m."): no se le agrega otro.
export function accessBanner(accessUntil, now = Date.now()) {
  if (!accessUntil || accessExpired({ accessUntil }, now)) return null
  const until = new Date(accessUntil)
  if (accessExpiresSoon({ accessUntil }, now)) return { tone: 'soon', text: `Tu acceso vence ${deadlineSentence(until, now)}` }
  return { tone: 'info', text: `Tu acceso es ${untilPhrase(until, now)}` }
}
