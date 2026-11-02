import { describe, expect, it } from 'vitest'
import { sinceSentence, sinceText } from './sinceText.js'

// Lunes 2 de noviembre de 2026, 10:00 a. m. en Colombia (UTC-5)
const NOW = new Date('2026-11-02T15:00:00Z')
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00-05:00`)
// Las horas van con espacios que no parten la línea ("3:40 p. m.")
const plain = (text) => text.replace(/\u00a0/g, ' ')

describe('Cuándo fue (hora de Colombia)', () => {
  it('menos de una hora: en minutos', () => {
    expect(sinceText(at('2026-11-02', '09:59'), NOW)).toBe('hace 1 minuto')
    expect(sinceText(new Date(NOW.getTime() - 20_000), NOW)).toBe('hace un momento')
    expect(sinceText(at('2026-11-02', '09:48'), NOW)).toBe('hace 12 minutos')
  })

  it('hoy y ayer: con la hora', () => {
    expect(plain(sinceText(at('2026-11-02', '07:20'), NOW))).toBe('hoy a las 7:20 a. m.')
    expect(plain(sinceText(at('2026-11-01', '18:15'), NOW))).toBe('ayer a las 6:15 p. m.')
    // A las 11 p. m. de ayer, aunque en hora universal ya sea hoy
    expect(plain(sinceText(at('2026-11-01', '23:30'), NOW))).toBe('ayer a las 11:30 p. m.')
  })

  it('esta semana: el día', () => {
    expect(plain(sinceText(at('2026-10-27', '09:10'), NOW))).toBe('el martes a las 9:10 a. m.')
    expect(plain(sinceText(at('2026-10-30', '21:05'), NOW))).toBe('el viernes a las 9:05 p. m.')
  })

  it('más atrás: la fecha, con el año si no es este (nada de «hace 43200 minutos»)', () => {
    expect(sinceText(at('2026-10-03', '08:00'), NOW)).toBe('el 3 de octubre')
    expect(sinceText(at('2026-10-26', '08:00'), NOW)).toBe('el 26 de octubre')
    expect(sinceText(at('2025-12-24', '20:00'), NOW)).toBe('el 24 de diciembre de 2025')
  })

  it('la hora no se parte en dos líneas', () => {
    expect(sinceText(at('2026-11-02', '07:20'), NOW)).toMatch(/7:20\u00a0a\.\u00a0m\.$/)
  })

  it('al comienzo de una frase, con mayúscula; sin fecha, nada', () => {
    expect(sinceSentence(at('2026-11-02', '09:48'), NOW)).toBe('Hace 12 minutos')
    expect(sinceSentence(at('2026-10-03', '08:00'), NOW)).toBe('El 3 de octubre')
    expect(sinceText(null, NOW)).toBe('')
    expect(sinceText('no es fecha', NOW)).toBe('')
  })
})
