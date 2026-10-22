import { describe, it, expect } from 'vitest'
import { coordinatorRow, leaderRow, affiliateRow } from './exportRows.js'

// Columnas que lee cada carga masiva del backend (coordinators/leaders/
// affiliates.controller.ts) — el Excel exportado se tiene que poder volver a
// subir tal cual sin perder ningún dato.
const COORDINATOR_UPLOAD_COLUMNS = ['CEDULA', 'NOMBRES', 'APELLIDOS', 'TELCELU', 'TELFIJO', 'EMAIL', 'DIRECCION', 'BARRIO', 'CIUDAD', 'SEXO', 'FECNAC', 'GRUPO']
const LEADER_UPLOAD_COLUMNS = ['CEDULA', 'NOMBRES', 'APELLIDOS', 'TELCELU', 'TELFIJO', 'EMAIL', 'DIRECCION', 'BARRIO', 'CIUDAD', 'SEXO', 'FECNAC', 'COORDINA']
const AFFILIATE_UPLOAD_COLUMNS = ['CEDULA', 'NOMBRES', 'APELLIDOS', 'TELCELU', 'TELFIJO', 'EMAIL', 'DIRECCION', 'BARRIO', 'CIUDAD', 'SEXO', 'FECNAC', 'LIDER']

const person = {
  firstName: 'ANA',
  lastName: 'PEREZ',
  address: 'CALLE 1 #2-3',
  neighborhood: 'CENTRO',
  municipality: 'BARRANQUILLA',
  phone: '3001112233',
  phone2: '3334455',
  email: 'ana@example.com',
  sex: 'F',
  birthDate: '1985-03-15',
}

describe('exportRows', () => {
  it('el Excel de Coordinadores trae todas las columnas que su carga masiva sabe leer', () => {
    const row = coordinatorRow({ personCedula: '1', groupCode: 'G1', person })
    for (const col of COORDINATOR_UPLOAD_COLUMNS) expect(row).toHaveProperty(col)
    expect(row.GRUPO).toBe('G1')
    expect(row.FECNAC).toBe('1985-03-15')
  })

  it('el Excel de Líderes trae todas las columnas que su carga masiva sabe leer', () => {
    const row = leaderRow({ personCedula: '2', coordinatorCedula: '1', person })
    for (const col of LEADER_UPLOAD_COLUMNS) expect(row).toHaveProperty(col)
    expect(row.COORDINA).toBe('1')
  })

  it('el Excel de Afiliados trae SEXO y FECNAC (antes se perdían al re-subirlo)', () => {
    const row = affiliateRow({ personCedula: '3', leaderCedula: '2', leader: { coordinatorCedula: '1' }, person })
    for (const col of AFFILIATE_UPLOAD_COLUMNS) expect(row).toHaveProperty(col)
    expect(row.SEXO).toBe('F')
    expect(row.FECNAC).toBe('1985-03-15')
    expect(row.LIDER).toBe('2')
    expect(row.COORDINA).toBe('1')
  })

  it('el nombre de su coordinador, líder y grupo, al lado de cada cédula', () => {
    const groups = new Map([['G1', 'Grupo Norte']])
    const coordinator = { groupCode: 'G1', person: { firstName: 'LUISA', lastName: 'MARIN' } }
    const leader = leaderRow({ personCedula: '2', coordinatorCedula: '1', coordinator, person }, groups)
    expect(Object.keys(leader).slice(0, 4)).toEqual(['COORDINA', 'NOMBRE COORDINADOR', 'NOMBRE GRUPO', 'CEDULA'])
    expect([leader['NOMBRE COORDINADOR'], leader['NOMBRE GRUPO']]).toEqual(['LUISA MARIN', 'Grupo Norte'])

    const affiliate = affiliateRow(
      { personCedula: '3', leaderCedula: '2', leader: { coordinatorCedula: '1', coordinator, person: { firstName: 'JORGE', lastName: 'PEREZ' } }, person },
      groups,
    )
    expect(Object.keys(affiliate).slice(0, 6)).toEqual(['COORDINA', 'NOMBRE COORDINADOR', 'NOMBRE GRUPO', 'LIDER', 'NOMBRE LIDER', 'CEDULA'])
    expect([affiliate['NOMBRE COORDINADOR'], affiliate['NOMBRE LIDER'], affiliate['NOMBRE GRUPO']]).toEqual(['LUISA MARIN', 'JORGE PEREZ', 'Grupo Norte'])

    const coord = coordinatorRow({ personCedula: '1', groupCode: 'G1', group: { name: 'Grupo Norte' }, person })
    expect(Object.keys(coord).indexOf('NOMBRE GRUPO')).toBe(Object.keys(coord).indexOf('GRUPO') + 1)
    expect(coord['NOMBRE GRUPO']).toBe('Grupo Norte')
  })

  it('los nombres de relación no son columnas que lea ninguna carga (al volver a subir se ignoran)', () => {
    const uploads = new Set([...COORDINATOR_UPLOAD_COLUMNS, ...LEADER_UPLOAD_COLUMNS, ...AFFILIATE_UPLOAD_COLUMNS, 'MUNICIPIO', 'TELEFONO', 'CC LIDER', 'CC AFILIADO'])
    for (const col of ['NOMBRE COORDINADOR', 'NOMBRE LIDER', 'NOMBRE GRUPO']) expect(uploads.has(col)).toBe(false)
  })

  it('una persona sin datos opcionales sale con celdas vacías, nunca "undefined"', () => {
    const row = affiliateRow({ personCedula: '3', leaderCedula: '2', person: { firstName: 'X', lastName: 'Y' } })
    for (const value of Object.values(row)) expect(value).not.toBeUndefined()
    expect(row.COORDINA).toBe('')
  })
})
