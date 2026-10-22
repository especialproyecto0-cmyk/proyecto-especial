import { describe, it, expect } from 'vitest'
import { applyColumns, loadOptions, orderedColumns, optionsKey, saveOptions, visibleColumns } from './exportOptions.js'

const rows = [
  { '#': 1, Cédula: '1', 'Nombre Afiliado': 'ANA', Teléfono: '300', Líder: 'LUIS' },
  { '#': 2, Cédula: '2', 'Nombre Afiliado': 'BETO', Teléfono: '301', Líder: 'LUIS' },
  { '#': '', Cédula: '', 'Nombre Afiliado': 'TOTAL: 2 afiliados', Teléfono: '', Líder: '1 líder' },
]

describe('columnas elegidas en la vista previa', () => {
  it('sin elegir nada, sale igual', () => {
    expect(applyColumns(rows)).toBe(rows)
  })

  it('ocultar columnas; el # siempre va', () => {
    const out = applyColumns(rows, { hidden: ['Teléfono', '#'], order: [] })
    expect(Object.keys(out[0])).toEqual(['#', 'Cédula', 'Nombre Afiliado', 'Líder'])
  })

  it('cambiar el orden; las que no se movieron quedan en su lugar', () => {
    const cols = ['#', 'Cédula', 'Nombre Afiliado', 'Teléfono', 'Líder']
    expect(orderedColumns(cols, { hidden: [], order: ['Líder', 'Cédula'] })).toEqual([
      '#',
      'Líder',
      'Nombre Afiliado',
      'Teléfono',
      'Cédula',
    ])
  })

  it('si se oculta la columna con la etiqueta del TOTAL, la etiqueta pasa a la primera visible', () => {
    const out = applyColumns(rows, { hidden: ['Nombre Afiliado'], order: [] })
    expect(out[2]).toEqual({ '#': '', Cédula: 'TOTAL: 2 afiliados', Teléfono: '', Líder: '1 líder' })
  })

  it('el nombre por apellido cuenta como la misma columna', () => {
    const byLast = [{ '#': 1, 'Afiliado (apellidos, nombres)': 'ROJAS, ANA', Teléfono: '300' }]
    expect(visibleColumns(Object.keys(byLast[0]), { hidden: ['Nombre Afiliado'], order: [] })).toEqual(['#', 'Teléfono'])
    expect(optionsKey(['#', 'Nombre Afiliado', 'Teléfono'])).toBe(optionsKey(['Teléfono', 'Afiliado (apellidos, nombres)', '#']))
  })
})

describe('columnas con que sale la primera vez', () => {
  it('sin nada guardado: las de por defecto; lo que se cambie se recuerda', () => {
    const store = new Map()
    globalThis.localStorage ??= { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
    const columns = ['CEDULA', 'NOMBRES', 'NOMBRE LIDER (prueba)']
    expect(loadOptions(columns, undefined, { hidden: ['NOMBRE LIDER (prueba)'] }).columns.hidden).toEqual(['NOMBRE LIDER (prueba)'])
    expect(loadOptions(columns).columns.hidden).toEqual([])
    saveOptions(columns, { page: loadOptions(columns).page, columns: { hidden: [], order: [] } })
    expect(loadOptions(columns, undefined, { hidden: ['NOMBRE LIDER (prueba)'] }).columns.hidden).toEqual([])
  })
})
