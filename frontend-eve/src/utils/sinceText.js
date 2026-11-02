import { bogotaDateInput, timeText } from './accessDeadline.js'

// «Cuándo fue», en hora de Colombia, sin cifras enormes: antes el mapa de los
// pedagogos decía «hace 43200 minutos» y Credenciales «Hace 240 d».
//   hace un momento · hace 12 minutos · hoy a las 3:40 p. m. · ayer a las 6:15 p. m.
//   el martes a las 9:10 a. m. (esta semana) · el 12 de octubre (con el año si no es este)
// Lo usan el mapa de los pedagogos, Credenciales («Última conexión») y el Mapa
// de planeación (cuándo se subió una foto).

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const DAY = 86_400_000

// El día de Colombia como fecha a medianoche UTC (para contar días de calendario)
const dayOf = (date) => new Date(`${bogotaDateInput(date)}T00:00:00Z`)

// "3:40 p. m." sin partirse en dos líneas
const clock = (date) => timeText(date).replace(/ /g, '\u00a0')

export function sinceText(date, now = new Date()) {
  const when = new Date(date ?? NaN)
  if (Number.isNaN(when.getTime())) return ''
  const minutes = Math.floor((new Date(now) - when) / 60_000)
  if (minutes < 1) return 'hace un momento'
  if (minutes < 60) return minutes === 1 ? 'hace 1 minuto' : `hace ${minutes} minutos`
  const day = dayOf(when)
  const days = Math.round((dayOf(now) - day) / DAY)
  if (days <= 0) return `hoy a las ${clock(when)}`
  if (days === 1) return `ayer a las ${clock(when)}`
  if (days < 7) return `el ${WEEKDAYS[day.getUTCDay()]} a las ${clock(when)}`
  const year = day.getUTCFullYear() !== dayOf(now).getUTCFullYear() ? ` de ${day.getUTCFullYear()}` : ''
  return `el ${day.getUTCDate()} de ${MONTHS[day.getUTCMonth()]}${year}`
}

// Al comienzo de una frase: "Hace 12 minutos", "Ayer a las…", "El 12 de octubre"
export function sinceSentence(date, now = new Date()) {
  const text = sinceText(date, now)
  return text.charAt(0).toUpperCase() + text.slice(1)
}
