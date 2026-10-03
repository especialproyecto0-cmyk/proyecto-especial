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

  it('una persona sin datos opcionales sale con celdas vacías, nunca "undefined"', () => {
    const row = affiliateRow({ personCedula: '3', leaderCedula: '2', person: { firstName: 'X', lastName: 'Y' } })
    for (const value of Object.values(row)) expect(value).not.toBeUndefined()
    expect(row.COORDINA).toBe('')
  })
})
