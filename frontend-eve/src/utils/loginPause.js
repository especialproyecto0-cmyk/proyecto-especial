import { timeText } from './accessDeadline.js'

// Límite de intentos al entrar (ver backend auth/login-attempts.service.ts):
// al 5.º intento fallido seguido, ese usuario queda en pausa 15 minutos. El
// servidor manda cuántos intentos quedan (401) o cuántos segundos faltan de
// pausa (429); aquí se arman los textos de la pantalla de entrada.

const DEFAULT_PAUSE_MINUTES = 15

// "3:45 p. m." sin partirse en dos renglones
export const unbrokenTime = (date) => timeText(date).replace(/ /g, '\u00a0')

// Debajo de «Usuario o contraseña incorrectos», cuando quedan 2 o 1
export function attemptsWarning(attemptsLeft, pauseMinutes = DEFAULT_PAUSE_MINUTES) {
  if (!Number.isInteger(attemptsLeft) || attemptsLeft < 1 || attemptsLeft > 2) return ''
  const left = attemptsLeft === 1 ? 'Te queda 1 intento' : `Te quedan ${attemptsLeft} intentos`
  return `${left}. Después tendrás que esperar ${minutesText(pauseMinutes)}.`
}

// La pausa que respondió el servidor: hasta cuándo (hora de este equipo,
// para contar hacia atrás) y el texto del recuadro.
export function pauseFrom(retryAfterSeconds, now = Date.now()) {
  const seconds = Math.max(1, Math.round(Number(retryAfterSeconds) || DEFAULT_PAUSE_MINUTES * 60))
  const until = now + seconds * 1000
  return {
    until,
    text: `Por seguridad, espera ${minutesText(Math.ceil(seconds / 60))} antes de volver a intentar. Podrás entrar a las ${unbrokenTime(until)}`,
  }
}

// Lo que dice el botón mientras espera: «Espera 14:32»
export function countdownText(until, now = Date.now()) {
  const left = Math.max(0, Math.ceil((until - now) / 1000))
  return `Espera ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
}

function minutesText(minutes) {
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`
}
