import { describe, it, expect } from 'vitest'
import { STAFF_ROLES, staffRole } from './staffRoles.js'

describe('STAFF_ROLES', () => {
  it('los 6 roles de staff con el mismo endpoint que tenía cada formulario', () => {
    expect(Object.fromEntries(STAFF_ROLES.map((r) => [r.role, r.endpoint]))).toEqual({
      reviewer: '/users/reviewers',
      pedagogo: '/users/pedagogos',
      pedagogo_afiliados: '/users/pedagogos-afiliados',
      supervisor: '/users/supervisores',
      viewer: '/users/visores',
      llamador: '/users/llamadores',
    })
  })

  it('cada rol explica qué puede hacer', () => {
    for (const r of STAFF_ROLES) expect(r.description.length).toBeGreaterThan(20)
  })

  it('staffRole busca por rol', () => {
    expect(staffRole('viewer').label).toBe('Visor')
    expect(staffRole('admin')).toBeNull()
  })
})
