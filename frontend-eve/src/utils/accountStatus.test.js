import { describe, it, expect } from 'vitest'
import {
  isSuspended,
  isBlocked,
  isOnline,
  matchesAccountStatus,
  accountStatusCounts,
  suspendedSince,
  isLoginPaused,
  loginPausedText,
  isMe,
} from './accountStatus.js'

const users = [
  { username: 'ana', suspendedAt: null },
  { username: 'bladimir', suspendedAt: new Date(2026, 9, 13, 9, 0).toISOString() },
  { username: 'luis' },
]

describe('cuentas suspendidas', () => {
  it('sabe quién está suspendido', () => {
    expect(users.map(isSuspended)).toEqual([false, true, false])
  })

  it('filtra Todos / Activos / Suspendidos', () => {
    expect(users.filter((u) => matchesAccountStatus(u, 'todos')).length).toBe(3)
    expect(users.filter((u) => matchesAccountStatus(u, 'activos')).map((u) => u.username)).toEqual(['ana', 'luis'])
    expect(users.filter((u) => matchesAccountStatus(u, 'suspendidos')).map((u) => u.username)).toEqual(['bladimir'])
  })

  it('cuenta cada grupo', () => {
    expect(accountStatusCounts(users)).toEqual({ todos: 3, online: 0, activos: 2, vence: 0, suspendidos: 1 })
  })

  it('el plazo vencido cuenta como suspendido; menos de 24 h es "vence pronto"', () => {
    const now = new Date('2026-10-13T15:15:00Z')
    const plazo = [
      { username: 'vencido', accessUntil: '2026-10-13T04:59:00Z' },
      { username: 'pronto', accessUntil: '2026-10-13T23:15:00Z' },
      { username: 'semana', accessUntil: '2026-10-21T04:59:00Z' },
      { username: 'sin', accessUntil: null },
    ]
    expect(plazo.map((u) => isBlocked(u, now))).toEqual([true, false, false, false])
    expect(plazo.filter((u) => matchesAccountStatus(u, 'vence', now)).map((u) => u.username)).toEqual(['pronto'])
    expect(plazo.filter((u) => matchesAccountStatus(u, 'suspendidos', now)).map((u) => u.username)).toEqual(['vencido'])
    expect(accountStatusCounts(plazo, now)).toEqual({ todos: 4, online: 0, activos: 3, vence: 1, suspendidos: 1 })
  })

  it('en línea: mandó señal en el último minuto y medio', () => {
    const now = new Date('2026-10-13T15:15:00Z')
    const people = [
      { username: 'ahora', lastSeenAt: '2026-10-13T15:14:30Z' },
      { username: 'hace2min', lastSeenAt: '2026-10-13T15:13:00Z' },
      { username: 'nunca', lastSeenAt: null },
    ]
    expect(people.map((u) => isOnline(u, now))).toEqual([true, false, false])
    expect(people.filter((u) => matchesAccountStatus(u, 'online', now)).map((u) => u.username)).toEqual(['ahora'])
    expect(accountStatusCounts(people, now).online).toBe(1)
  })

  it('dice desde cuándo', () => {
    expect(suspendedSince(users[1])).toBe('desde el 13/10/2026')
    expect(suspendedSince(users[0])).toBe('')
  })
})

describe('en pausa por intentos fallidos al entrar', () => {
  const now = Date.parse('2026-10-22T20:35:00Z') // 3:35 p. m. en Colombia
  it('está en pausa hasta la hora que dice el servidor', () => {
    const ana = { loginPausedUntil: '2026-10-22T20:45:00Z' }
    expect(isLoginPaused(ana, now)).toBe(true)
    expect(loginPausedText(ana, now)).toBe('hasta las 3:45\u00a0p.\u00a0m.')
    expect(isLoginPaused(ana, Date.parse('2026-10-22T20:45:00Z'))).toBe(false)
    expect(isLoginPaused({ loginPausedUntil: null }, now)).toBe(false)
    expect(loginPausedText({}, now)).toBe('')
  })
})

// Punto 50: «8 en línea ahora» contaba a todos los que alguna vez entraron
describe('en línea', () => {
  const now = new Date(2026, 10, 18, 10, 0).getTime()
  const people = [
    { username: 'ahora', lastSeenAt: new Date(now - 20_000).toISOString() },
    { username: 'ayer', lastSeenAt: new Date(now - 86_400_000).toISOString() },
    { username: 'nunca', lastSeenAt: null },
  ]

  it('solo cuenta a quien mandó señal hace menos de 90 segundos', () => {
    expect(accountStatusCounts(people, now).online).toBe(1)
    expect(people.filter((u) => isOnline(u, now)).map((u) => u.username)).toEqual(['ahora'])
  })

  it('«Tú» es quien mira la lista, nunca el Super Admin dando soporte', () => {
    expect(isMe({ username: 'admin1' }, { username: 'admin1' })).toBe(true)
    expect(isMe({ username: 'otro' }, { username: 'admin1' })).toBe(false)
    expect(isMe({ username: 'admin1' }, { username: 'admin1', impersonatedBy: 'super' })).toBe(false)
    expect(isMe({ username: 'admin1' }, null)).toBe(false)
  })
})
