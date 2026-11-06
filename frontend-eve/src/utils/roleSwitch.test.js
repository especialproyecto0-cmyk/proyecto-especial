import { describe, it, expect } from 'vitest'
import { canSwitchRole, canSwitchToLeader } from './roleSwitch.js'

describe('canSwitchToLeader', () => {
  it('solo cuando el admin le prendió «Mis Líderes»', () => {
    expect(canSwitchToLeader({ digit: 'on', showLeaders: true })).toBe(true)
    expect(canSwitchToLeader({ digit: 'off', showLeaders: true })).toBe(true)
  })
  it('con solo «Digitar», con «Lo que no entró» o sin nada: no', () => {
    expect(canSwitchToLeader({ digit: 'on', showLeaders: false })).toBe(false)
    expect(canSwitchToLeader({ digit: 'on', showRejected: true, showLeaders: false })).toBe(false)
    expect(canSwitchToLeader({ digit: 'off', showLeaders: false })).toBe(false)
    expect(canSwitchToLeader(null)).toBe(false)
  })
  it('el Ayudante nunca', () => {
    expect(canSwitchToLeader({ digit: 'on', showLeaders: true, helperOf: { name: 'ANA' } })).toBe(false)
  })
})

describe('canSwitchRole', () => {
  const go = () => {}
  it('con los dos roles y cómo cambiar: sí', () => {
    expect(canSwitchRole({ role: 'coordinator', otherRole: 'leader' }, go)).toBe(true)
    expect(canSwitchRole({ role: 'leader', otherRole: 'coordinator' }, go)).toBe(true)
  })
  it('con un solo rol, sin cómo cambiar o sin usuario: no', () => {
    expect(canSwitchRole({ role: 'coordinator', otherRole: null }, go)).toBe(false)
    expect(canSwitchRole({ role: 'coordinator', otherRole: 'leader' }, undefined)).toBe(false)
    expect(canSwitchRole(null, go)).toBe(false)
  })
})
