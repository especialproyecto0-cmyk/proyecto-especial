import { describe, it, expect } from 'vitest'
import {
  UPLOAD_COLUMNS,
  DEFAULT_COLUMNS,
  insertColumn,
  ALL_COLUMNS,
  excelRows,
  stateText,
  startColumns,
  sheetFileName,
  combinedFileName,
  dayFileName,
  dayLabel,
  groupByDay,
  pendingTotals,
  integratedText,
} from './digitizerSheets.js'

const row = {
  cedula: '1045778210',
  firstName: 'MARÍA FERNANDA',
  lastName: 'TORRES DÍAZ',
  phone: '3004561234',
  phone2: null,
  email: null,
  address: 'CL 45 #12-30',
  neighborhood: 'EL PRADO',
  municipality: 'BARRANQUILLA',
  birthDate: '1990-05-14',
  sex: 'F',
  leaderCedula: '72100200',
  leaderName: 'PEDRO GÓMEZ',
  leaderPhone: '3001112233',
  coordinatorCedula: '8730400',
  coordinatorName: 'JUAN PÉREZ',
  groupName: 'Grupo Norte',
  enteredByName: 'ANA RUIZ',
  createdAt: '2026-10-19T20:41:00Z',
  state: 'new',
}

describe('el Excel de las planillas', () => {
  it('por defecto, las columnas de la carga masiva en el orden del Excel del admin', () => {
    expect(UPLOAD_COLUMNS.slice(0, 5)).toEqual(['COORDINA', 'LIDER', 'CEDULA', 'NOMBRES', 'APELLIDOS'])
    const [first] = excelRows([row], UPLOAD_COLUMNS)
    expect(Object.keys(first)).toEqual(UPLOAD_COLUMNS)
    expect(first).toMatchObject({
      COORDINA: 8730400,
      LIDER: 72100200,
      CEDULA: 1045778210,
      TELCELU: 3004561234,
      TELFIJO: '',
      FECNAC: '14/05/1990',
    })
  })

  it('las que escoja el admin, en su orden', () => {
    const [first] = excelRows([row], ['CEDULA', 'NOMBRE COORDINADOR', 'Digitado por', 'Estado'])
    expect(first).toEqual({ CEDULA: 1045778210, 'NOMBRE COORDINADOR': 'JUAN PÉREZ', 'Digitado por': 'Ana Ruiz', Estado: 'Nuevo' })
  })

  it('por defecto: cada cédula con su nombre al lado, sin lo que no se digita del afiliado', () => {
    const [first] = excelRows([row], DEFAULT_COLUMNS)
    expect(Object.keys(first)).toEqual([
      'COORDINA',
      'NOMBRE COORDINADOR',
      'LIDER',
      'NOMBRE LIDER',
      'CEDULA',
      'NOMBRES',
      'APELLIDOS',
      'TELCELU',
      'DIRECCION',
      'BARRIO',
      'CIUDAD',
    ])
    expect(first).toMatchObject({ COORDINA: 8730400, 'NOMBRE COORDINADOR': 'JUAN PÉREZ', LIDER: 72100200, 'NOMBRE LIDER': 'PEDRO GÓMEZ' })
  })

  it('una columna que se agrega cae al lado de la que le corresponde', () => {
    expect(insertColumn(['COORDINA', 'LIDER', 'CEDULA'], 'NOMBRE COORDINADOR')).toEqual([
      'COORDINA',
      'NOMBRE COORDINADOR',
      'LIDER',
      'CEDULA',
    ])
    expect(insertColumn(['COORDINA', 'LIDER', 'CEDULA'], 'NOMBRE LIDER')).toEqual(['COORDINA', 'LIDER', 'NOMBRE LIDER', 'CEDULA'])
    expect(insertColumn(DEFAULT_COLUMNS, 'FECNAC').slice(-2)).toEqual(['CIUDAD', 'FECNAC'])
    expect(insertColumn(DEFAULT_COLUMNS, 'TELFIJO').indexOf('TELFIJO')).toBe(DEFAULT_COLUMNS.indexOf('TELCELU') + 1)
    expect(insertColumn(['CEDULA', 'NOMBRES'], 'COORDINA')).toEqual(['COORDINA', 'CEDULA', 'NOMBRES'])
    expect(insertColumn(['CEDULA'], 'CEDULA')).toEqual(['CEDULA'])
  })

  it('una cédula rara no se vuelve número', () => {
    expect(excelRows([{ ...row, cedula: 'PED-123' }], ['CEDULA'])[0].CEDULA).toBe('PED-123')
  })

  it('el estado de cada afiliado', () => {
    expect(stateText({ state: 'existing' })).toBe('Ya estaba con este líder')
    expect(stateText({ state: 'cross', stateDetail: 'CARLOS RUIZ' })).toBe('Cruce: ya es de CARLOS RUIZ')
    expect(stateText({ state: 'not-integrated', stateDetail: 'cruce con CARLOS RUIZ' })).toBe('No entró: cruce con CARLOS RUIZ')
    expect(stateText({ state: 'discarded' })).toBe('Descartado')
    expect(stateText({ state: 'uploaded' })).toBe('Subida por Excel')
  })

  it('la vista previa del admin: salen todas, pero de entrada como las guardó', () => {
    const start = startColumns(['CEDULA', 'NOMBRE COORDINADOR'])
    expect(start.order.slice(0, 2)).toEqual(['CEDULA', 'NOMBRE COORDINADOR'])
    expect(start.order).toHaveLength(ALL_COLUMNS.length)
    expect(start.hidden).toContain('COORDINA')
    expect(start.hidden).not.toContain('CEDULA')
  })
})

describe('los nombres de los archivos', () => {
  const sheet = { day: '2026-10-19', seq: 1, coordinatorName: 'JUAN PÉREZ', leaderName: 'PEDRO GÓMEZ', enteredByName: 'ANA RUIZ' }
  it('fecha, coordinador, líder y digitador; la 2.ª del día no pisa a la primera', () => {
    expect(sheetFileName(sheet)).toBe('2026-10-19 - Coord Juan Perez - Lider Pedro Gomez - Ana Ruiz.xlsx')
    expect(sheetFileName({ ...sheet, seq: 2 })).toBe('2026-10-19 - Coord Juan Perez - Lider Pedro Gomez - Ana Ruiz (2).xlsx')
  })
  it('sin tildes ni símbolos (con ellos Chrome lo guarda como "download")', () => {
    expect(sheetFileName({ ...sheet, leaderName: 'PEDRO MUÑOZ', enteredByName: 'ÁNGELA PEÑA' })).toBe(
      '2026-10-19 - Coord Juan Perez - Lider Pedro Munoz - Angela Pena.xlsx',
    )
    expect(sheetFileName({ ...sheet, leaderName: 'PEDRO/MUÑOZ: «HIJO»' })).toMatch(/^[ -~]+$/)
  })
  it('varias en uno, y todo un día', () => {
    expect(combinedFileName([sheet])).toBe('Planillas 2026-10-19 - 1 planilla.xlsx')
    expect(combinedFileName([sheet, { ...sheet, day: '2026-10-17' }])).toBe('Planillas 2026-10-17 al 2026-10-19 - 2 planillas.xlsx')
    expect(dayFileName('2026-10-19', 'ANA RUIZ', 3)).toBe('2026-10-19 - Ana Ruiz - 3 planillas.xlsx')
  })
})

describe('la revisión del admin', () => {
  it('los días', () => {
    expect(dayLabel('2026-10-19', '2026-10-19')).toBe('Hoy, 19 de octubre')
    expect(dayLabel('2026-10-18', '2026-10-19')).toBe('Ayer, 18 de octubre')
    expect(dayLabel('2026-10-01', '2026-10-19')).toBe('1 de octubre')
  })
  it('por día, con cuántos trae cada uno', () => {
    const groups = groupByDay([
      { id: 3, day: '2026-10-19', total: 5 },
      { id: 2, day: '2026-10-19', total: 4 },
      { id: 1, day: '2026-10-18', total: 7 },
    ])
    expect(groups.map((g) => [g.day, g.sheets.length, g.total])).toEqual([
      ['2026-10-19', 2, 9],
      ['2026-10-18', 1, 7],
    ])
  })
  it('cómo entrarían y cómo entraron', () => {
    expect(
      pendingTotals([
        { total: 23, counts: { new: 21, existing: 1, cross: 1 } },
        { total: 20, counts: { new: 20, existing: 0, cross: 0 } },
      ]),
    ).toEqual({ new: 41, existing: 1, cross: 1, total: 43 })
    expect(integratedText([{ new: 21, existing: 1, cross: 1 }, { new: 20 }])).toBe(
      'Listo: entraron 41 nuevos · 1 ya estaba con su líder · 1 cruce (queda en el reporte de Cruces).',
    )
    expect(integratedText([{ new: 1 }])).toBe('Listo: entró 1 nuevo.')
  })
})
