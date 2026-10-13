import { describe, it, expect } from 'vitest'
import { isSuspended, matchesAccountStatus, accountStatusCounts, suspendedSince } from './accountStatus.js'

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
    expect(accountStatusCounts(users)).toEqual({ todos: 3, activos: 2, suspendidos: 1 })
  })

  it('dice desde cuándo', () => {
    expect(suspendedSince(users[1])).toBe('desde el 13/10/2026')
    expect(suspendedSince(users[0])).toBe('')
  })
})
