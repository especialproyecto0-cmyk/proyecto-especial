import { describe, it, expect } from 'vitest'
import { canSwitchRole } from './roleSwitch.js'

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
