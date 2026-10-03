import { describe, it, expect } from 'vitest'
import { ENTITY_EDIT, initialValues, parentProps, editableRolesOf } from './entityEdit.js'

describe('ENTITY_EDIT', () => {
  it('mismos campos que tenían las tablas de Organización (Afiliado sin sexo ni nacimiento)', () => {
    const keys = (kind) => ENTITY_EDIT[kind].fields.map((f) => f.key)
    const basic = ['firstName', 'lastName', 'phone', 'phone2', 'email', 'address', 'neighborhood', 'municipality']
    expect(keys('affiliate')).toEqual(basic)
    expect(keys('coordinator')).toEqual([...basic, 'sex', 'birthDate'])
    expect(keys('leader')).toEqual([...basic, 'sex', 'birthDate'])
  })

  it('los endpoints son los mismos de siempre', () => {
    expect(ENTITY_EDIT.coordinator.endpoint).toBe('/coordinators')
    expect(ENTITY_EDIT.leader.endpoint).toBe('/leaders')
    expect(ENTITY_EDIT.affiliate.endpoint).toBe('/affiliates')
  })
})

describe('initialValues', () => {
  it('toma solo los campos editables de ese rol, con null en lo que falta', () => {
    const person = { cedula: '1', firstName: 'ANA', lastName: 'RUIZ', phone: '300', sex: 'F', birthDate: '1990-01-01' }
    const values = initialValues('affiliate', person)
    expect(values.firstName).toBe('ANA')
    expect(values.email).toBeNull()
    expect('sex' in values).toBe(false)
    expect('cedula' in values).toBe(false)
    expect(initialValues('leader', person).birthDate).toBe('1990-01-01')
  })
})

describe('parentProps', () => {
  it('arma las opciones de "transferir a" según el rol', () => {
    const props = parentProps('leader', 'C1', [{ personCedula: 'C1', person: { firstName: 'ANA', lastName: 'RUIZ' } }])
    expect(props).toMatchObject({ label: 'Coordinador', field: 'coordinatorCedula', value: 'C1', moveHint: '— con todos sus afiliados' })
    expect(props.options).toEqual([{ value: 'C1', label: 'ANA RUIZ' }])
    expect(parentProps('coordinator', 'G1', [{ code: 'G1', name: 'Norte' }]).options).toEqual([{ value: 'G1', label: 'Norte' }])
  })
})

describe('editableRolesOf', () => {
  it('cada rol que tenga la persona, con a quién pertenece hoy', () => {
    const detail = {
      coordinator: null,
      leader: { coordinator: { cedula: 'C1', name: 'X' } },
      affiliate: { leader: { cedula: 'L1', name: 'Y' } },
    }
    expect(editableRolesOf(detail)).toEqual([
      { kind: 'leader', parentValue: 'C1' },
      { kind: 'affiliate', parentValue: 'L1' },
    ])
  })

  it('sin roles (o sin ficha cargada) no hay nada que editar', () => {
    expect(editableRolesOf({ coordinator: null, leader: null, affiliate: null })).toEqual([])
    expect(editableRolesOf(null)).toEqual([])
  })

  it('un coordinador sin grupo o un líder sin coordinador se pueden editar igual', () => {
    expect(editableRolesOf({ coordinator: { group: null } })).toEqual([{ kind: 'coordinator', parentValue: null }])
  })
})
