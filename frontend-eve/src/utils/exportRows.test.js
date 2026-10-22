import { describe, it, expect } from 'vitest'
import { coordinatorRow, leaderRow, affiliateRow, RELATION_COLUMNS } from './exportRows.js'
import { hydrateAffiliates } from './reportData.js'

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

  it('toda la info de su coordinador y su líder, al lado de cada cédula', () => {
    const groups = new Map([['G1', 'Grupo Norte']])
    const coordinator = { groupCode: 'G1', person: { firstName: 'LUISA', lastName: 'MARIN', address: 'CL 1', phone: '300' } }
    const leader = leaderRow({ personCedula: '2', coordinatorCedula: '1', coordinator, person }, groups)
    const keys = Object.keys(leader)
    expect(keys.slice(0, 3)).toEqual(['COORDINA', 'NOMBRE COORDINADOR', 'DIRECCION COORDINADOR'])
    expect(keys.indexOf('NOMBRE GRUPO')).toBe(keys.indexOf('CEDULA') - 1)
    expect([leader['NOMBRE COORDINADOR'], leader['DIRECCION COORDINADOR'], leader['TELCELU COORDINADOR'], leader['NOMBRE GRUPO']]).toEqual([
      'LUISA MARIN',
      'CL 1',
      '300',
      'Grupo Norte',
    ])

    const affiliate = affiliateRow(
      { personCedula: '3', leaderCedula: '2', leader: { coordinatorCedula: '1', coordinator, person: { firstName: 'JORGE', lastName: 'PEREZ', phone: '301' } }, person },
      groups,
    )
    const ak = Object.keys(affiliate)
    expect(ak.indexOf('NOMBRE LIDER')).toBe(ak.indexOf('LIDER') + 1)
    expect(ak.indexOf('NOMBRE COORDINADOR')).toBe(ak.indexOf('COORDINA') + 1)
    expect([affiliate['NOMBRE LIDER'], affiliate['TELCELU LIDER'], affiliate['NOMBRE COORDINADOR']]).toEqual(['JORGE PEREZ', '301', 'LUISA MARIN'])

    const coord = coordinatorRow({ personCedula: '1', groupCode: 'G1', group: { name: 'Grupo Norte' }, person })
    expect(Object.keys(coord).indexOf('NOMBRE GRUPO')).toBe(Object.keys(coord).indexOf('GRUPO') + 1)
  })

  it('por defecto sale el formato para subir: lo de la relación va desmarcado', () => {
    const coordinator = { groupCode: 'G1', person: { firstName: 'LUISA', lastName: 'MARIN' } }
    const row = affiliateRow({ personCedula: '3', leaderCedula: '2', leader: { coordinatorCedula: '1', coordinator, person }, person })
    const shown = Object.keys(row).filter((c) => !RELATION_COLUMNS.includes(c))
    expect(shown).toEqual(['COORDINA', 'LIDER', 'CEDULA', 'NOMBRES', 'APELLIDOS', 'DIRECCION', 'BARRIO', 'CIUDAD', 'TELCELU', 'TELFIJO', 'EMAIL', 'SEXO', 'FECNAC'])
    expect(Object.keys(leaderRow({ personCedula: '2', coordinator, person })).filter((c) => !RELATION_COLUMNS.includes(c)).length).toBe(12)
  })

  it('las columnas de la relación no son columnas que lea ninguna carga (al volver a subir se ignoran)', () => {
    const uploads = new Set([...COORDINATOR_UPLOAD_COLUMNS, ...LEADER_UPLOAD_COLUMNS, ...AFFILIATE_UPLOAD_COLUMNS, 'MUNICIPIO', 'TELEFONO', 'CC LIDER', 'CC AFILIADO'])
    for (const col of RELATION_COLUMNS) expect(uploads.has(col)).toBe(false)
  })

  it('sale igual con los afiliados de la tabla compacta de Informes (de donde los saca Exportar)', () => {
    const leaders = [
      {
        personCedula: '2',
        coordinatorCedula: '1',
        person: { firstName: 'JORGE', lastName: 'PEREZ' },
        coordinator: { personCedula: '1', groupCode: 'G1', person: { firstName: 'LUISA', lastName: 'MARIN', address: 'CL 1' } },
      },
    ]
    const keys = ['firstName', 'lastName', 'phone', 'phone2', 'email', 'address', 'neighborhood', 'municipality', 'sex', 'birthDate']
    const reportData = {
      columns: ['personCedula', 'leaderCedula', ...keys.map((k) => `person.${k}`)],
      rows: [['3', '2', ...keys.map((k) => person[k] ?? null)]],
    }
    const [compact] = hydrateAffiliates(reportData, leaders)
    const full = { personCedula: '3', leaderCedula: '2', leader: leaders[0], person }
    const groups = new Map([['G1', 'Grupo Norte']])
    expect(affiliateRow(compact, groups)).toEqual(affiliateRow(full, groups))
    expect(affiliateRow(compact, groups)['DIRECCION COORDINADOR']).toBe('CL 1')
  })

  it('una persona sin datos opcionales sale con celdas vacías, nunca "undefined"', () => {
    const row = affiliateRow({ personCedula: '3', leaderCedula: '2', person: { firstName: 'X', lastName: 'Y' } })
    for (const value of Object.values(row)) expect(value).not.toBeUndefined()
    expect(row.COORDINA).toBe('')
  })
})
