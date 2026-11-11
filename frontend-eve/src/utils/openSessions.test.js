import { describe, expect, it } from 'vitest'
import {
  closeOthersQuestion,
  countLabel,
  deviceShort,
  deviceTitle,
  enteredText,
  othersLabel,
  showsSessions,
  subtitleText,
  thisDevice,
  unknownDeviceTip,
  usedText,
} from './openSessions.js'

// 2 nov 2026, 10:00 a. m. en Colombia (UTC-5)
const NOW = new Date('2026-11-02T15:00:00Z')
const at = (hhmm, day = '2026-11-02') => new Date(`${day}T${hhmm}:00-05:00`).toISOString()

// Las horas van con espacios que no parten la línea ("5:13 a. m.")
const plain = (text) => text.replace(/\u00a0/g, ' ')

const pc = { device: 'computer', os: 'Windows', browser: 'Chrome', app: false }
const edge = { device: 'computer', os: 'Windows', browser: 'Edge', app: false }
const android = { device: 'phone', os: 'Android', browser: 'Chrome', app: true }
const iphone = { device: 'phone', os: 'iPhone', browser: 'Safari', app: false }

describe('Dónde tienes tu sesión abierta: quién la ve', () => {
  it('admin, supervisor y visor; no los de campo ni el Super Admin dando soporte', () => {
    expect(['admin', 'supervisor', 'viewer'].every((role) => showsSessions({ role }))).toBe(true)
    expect(['coordinator', 'leader', 'digitador', 'llamador', 'superadmin'].some((role) => showsSessions({ role }))).toBe(false)
    expect(showsSessions({ role: 'admin', impersonatedBy: 'jorge.super' })).toBe(false)
  })
})

describe('Dónde tienes tu sesión abierta: cada equipo', () => {
  it('el nombre del equipo', () => {
    expect(deviceTitle(pc)).toBe('Computador con Windows')
    expect(deviceTitle(android)).toBe('Celular Android · la app instalada')
    expect(deviceTitle(iphone)).toBe('iPhone')
    expect(deviceTitle({ device: 'tablet', os: 'iPad' })).toBe('iPad')
    expect(deviceTitle({ device: 'computer', os: null })).toBe('Computador')
  })

  it('en las frases', () => {
    expect(deviceShort(edge)).toBe('el computador con Edge')
    expect(deviceShort(android)).toBe('el celular Android')
    expect(deviceShort(iphone)).toBe('el iPhone')
    expect(thisDevice(pc)).toBe('este computador')
    expect(thisDevice(android)).toBe('este celular')
  })

  it('la hora no se parte en dos líneas', () => {
    expect(usedText({ ...pc, current: true, expiresAt: at('15:42') }, NOW)).toMatch(/3:42\u00a0p\.\u00a0m\.$/)
  })

  it('cuándo entró: con el navegador, o sin él en la app', () => {
    expect(plain(enteredText({ ...pc, createdAt: at('07:42') }, NOW))).toBe('Chrome · entraste hoy a las 7:42 a. m.')
    expect(plain(enteredText({ ...android, createdAt: at('09:15') }, NOW))).toBe('Entraste hoy a las 9:15 a. m.')
    expect(plain(enteredText({ ...pc, createdAt: at('23:40', '2026-11-01') }, NOW))).toBe('Chrome · entraste ayer a las 11:40 p. m.')
  })

  it('la de este equipo: hasta cuándo dura', () => {
    expect(plain(usedText({ ...pc, current: true, expiresAt: at('15:42') }, NOW))).toBe('Abierta ahora · se cierra sola a las 3:42 p. m.')
  })

  it('las otras: cuándo se usaron', () => {
    expect(plain(usedText({ ...android, lastSeenAt: at('09:59') }, NOW))).toBe('La usaste hace un momento')
    expect(plain(usedText({ ...android, lastSeenAt: at('09:48') }, NOW))).toBe('La usaste hace 12 minutos')
    expect(plain(usedText({ ...edge, lastSeenAt: at('07:20') }, NOW))).toBe('La usaste por última vez a las 7:20 a. m.')
    expect(plain(usedText({ ...edge, lastSeenAt: at('23:05', '2026-11-01') }, NOW))).toBe('La usaste por última vez ayer a las 11:05 p. m.')
  })
})

describe('Dónde tienes tu sesión abierta: textos', () => {
  it('el botón del menú', () => {
    expect(countLabel(3)).toBe('Abierta en 3 equipos')
    expect(countLabel(1)).toBe('Abierta solo en este equipo')
    expect(countLabel(null)).toBe('Dónde está abierta tu sesión')
    expect(subtitleText(3)).toBe('En 3 equipos. Cada uno se cierra solo 8 horas después de entrar.')
    expect(subtitleText(1)).toBe('Solo en este equipo. Cada uno se cierra solo 8 horas después de entrar.')
    // Entró antes de que la app anotara los equipos: este no está en la lista
    expect(subtitleText(0, false)).toBe('Ninguno en la lista. Cada uno se cierra solo 8 horas después de entrar.')
    expect(subtitleText(1, false)).toBe('1 equipo en la lista. Cada uno se cierra solo 8 horas después de entrar.')
  })

  it('cerrar las otras: dice cuáles', () => {
    expect(othersLabel(1)).toBe('Cerrar la otra')
    expect(othersLabel(2)).toBe('Cerrar las otras 2')
    expect(closeOthersQuestion([android, edge])).toEqual({
      title: '¿Cerrar tu sesión en los otros 2 equipos?',
      message:
        'En el celular Android y en el computador con Edge, la app te va a pedir tu usuario y contraseña otra vez. Este equipo sigue abierto.',
      confirmLabel: 'Cerrar las 2',
    })
    expect(closeOthersQuestion([iphone]).title).toBe('¿Cerrar tu sesión en el otro equipo?')
    expect(closeOthersQuestion([pc, edge, android, iphone]).message).toMatch(/^En esos equipos, la app/)
    // Más de las que se ven en la lista
    expect(closeOthersQuestion([pc, edge], 7).title).toBe('¿Cerrar tu sesión en los otros 7 equipos?')
  })

  it('si no reconoce un equipo: qué hacer según quién es', () => {
    expect(unknownDeviceTip('admin')).toMatch(/cambia tu contraseña en Credenciales/)
    expect(unknownDeviceTip('supervisor')).toMatch(/pídele al admin una contraseña nueva/)
    expect(unknownDeviceTip('superadmin')).toMatch(/Railway/)
  })
})
