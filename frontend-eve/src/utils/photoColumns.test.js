import { describe, it, expect } from 'vitest'
import { omitColumns, omitColumnsInGroups, PHOTO_COLUMNS } from './photoColumns.js'

describe('quitar columnas de fotos de un informe', () => {
  const rows = [{ Nombre: 'ANA', 'Estado de foto': 'Sin foto', Puesto: 'X' }]
  it('quita solo esas columnas y deja el orden de las demás', () => {
    expect(omitColumns(rows, PHOTO_COLUMNS)).toEqual([{ Nombre: 'ANA', Puesto: 'X' }])
    expect(Object.keys(omitColumns(rows, PHOTO_COLUMNS)[0])).toEqual(['Nombre', 'Puesto'])
  })
  it('sin columnas que quitar, devuelve lo mismo (campaña Concejal)', () => {
    expect(omitColumns(rows, [])).toBe(rows)
  })
  it('en informes por hojas, cada hoja', () => {
    const groups = [{ sheetName: 'A', rows }, { sheetName: 'B', rows }]
    expect(omitColumnsInGroups(groups, PHOTO_COLUMNS).map((g) => g.rows[0])).toEqual([
      { Nombre: 'ANA', Puesto: 'X' },
      { Nombre: 'ANA', Puesto: 'X' },
    ])
  })
})
