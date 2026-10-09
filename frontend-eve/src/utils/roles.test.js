import { describe, it, expect } from 'vitest'
import { roleLabel, rolesLabel, isStructureRole, ROLE_LABELS } from './roles.js'

describe('roleLabel', () => {
  it('nombra cada rol del sistema — ninguno de staff cae como "Líder"', () => {
    expect(roleLabel('reviewer')).toBe('Revisor')
    expect(roleLabel('pedagogo')).toBe('Pedagogo de Líderes')
    expect(roleLabel('pedagogo_afiliados')).toBe('Pedagogo de Afiliados')
    expect(roleLabel('supervisor')).toBe('Supervisor')
    expect(roleLabel('viewer')).toBe('Visor')
    expect(roleLabel('llamador')).toBe('Llamador')
    for (const role of Object.keys(ROLE_LABELS).filter((r) => r !== 'leader')) {
      expect(roleLabel(role)).not.toBe('Líder')
    }
  })

  it('un rol desconocido sale con guion, no se inventa uno', () => {
    expect(roleLabel('otro')).toBe('—')
  })

  it('isStructureRole solo es cierto para Coordinador y Líder', () => {
    expect(isStructureRole('coordinator')).toBe(true)
    expect(isStructureRole('leader')).toBe(true)
    expect(isStructureRole('supervisor')).toBe(false)
    expect(isStructureRole('admin')).toBe(false)
  })
})

describe('rolesLabel', () => {
  it('una cuenta con dos roles los nombra a los dos; con uno, igual que roleLabel', () => {
    expect(rolesLabel(['coordinator', 'leader'], 'coordinator')).toBe('Coordinador y Líder')
    expect(rolesLabel(['leader'], 'leader')).toBe('Líder')
    expect(rolesLabel(undefined, 'reviewer')).toBe('Revisor')
  })
})
