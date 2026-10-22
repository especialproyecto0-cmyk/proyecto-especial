import { describe, it, expect } from 'vitest'
import { attemptsWarning, countdownText, pauseFrom } from './loginPause.js'

describe('límite de intentos al entrar', () => {
  it('avisa solo cuando quedan 2 o 1 intentos', () => {
    expect(attemptsWarning(4)).toBe('')
    expect(attemptsWarning(3)).toBe('')
    expect(attemptsWarning(2)).toBe('Te quedan 2 intentos. Después tendrás que esperar 15 minutos.')
    expect(attemptsWarning(1)).toBe('Te queda 1 intento. Después tendrás que esperar 15 minutos.')
    expect(attemptsWarning(undefined)).toBe('')
    expect(attemptsWarning(2, 1)).toBe('Te quedan 2 intentos. Después tendrás que esperar 1 minuto.')
  })

  it('la pausa dice cuánto esperar y a qué hora (de Colombia) puede entrar', () => {
    const now = Date.parse('2026-10-22T20:30:00Z') // 3:30 p. m. en Colombia
    const pause = pauseFrom(900, now)
    expect(pause.until).toBe(now + 900_000)
    expect(pause.text).toBe('Por seguridad, espera 15 minutos antes de volver a intentar. Podrás entrar a las 3:45\u00a0p.\u00a0m.')
    // Si ya llevaba un rato en pausa, dice lo que falta
    expect(pauseFrom(61, now).text).toContain('espera 2 minutos')
    expect(pauseFrom(60, now).text).toContain('espera 1 minuto antes')
  })

  it('el botón cuenta hacia atrás', () => {
    const now = 1_000_000
    expect(countdownText(now + 872_000, now)).toBe('Espera 14:32')
    expect(countdownText(now + 5_000, now)).toBe('Espera 0:05')
    expect(countdownText(now + 400, now)).toBe('Espera 0:01')
    expect(countdownText(now - 1, now)).toBe('Espera 0:00')
  })
})
