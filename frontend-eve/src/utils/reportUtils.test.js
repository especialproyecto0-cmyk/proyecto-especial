import { describe, it, expect, afterEach } from 'vitest'
import { exportToExcel, exportToPdf, exportGroupedToExcel } from './reportUtils.js'
import { setPreviewListener } from './exportPreview.js'
import { DEFAULT_OPTIONS } from './exportOptions.js'

// Lo que arman los informes antes de la vista previa: nada se descarga de una
// vez, el archivo respeta las columnas elegidas y un informe vacío lo dice.

let last = null
let stop = null
function listen() {
  last = null
  stop = setPreviewListener((p) => {
    last = p
  })
}
afterEach(() => stop?.())

const rows = [
  { '#': 1, Nombre: 'ANA', Cédula: '1', Teléfono: '300' },
  { '#': 2, Nombre: 'BETO', Cédula: '2', Teléfono: '' },
  { '#': '', Nombre: 'TOTAL: 2', Cédula: '', Teléfono: '' },
]

describe('reportUtils', () => {
  it('Excel: va a la vista previa con sus columnas y respeta las que se ocultan', () => {
    listen()
    exportToExcel(rows, 'Afiliados', 'x.xlsx')
    expect(last).toMatchObject({ kind: 'excel', filename: 'x.xlsx', columns: ['#', 'Nombre', 'Cédula', 'Teléfono'] })
    const built = last.build({ ...DEFAULT_OPTIONS, columns: { hidden: ['Nombre', 'Teléfono'], order: [] } })
    expect(built.sheets[0].name).toBe('Afiliados')
    // El TOTAL no se pierde aunque su columna se oculte
    expect(built.sheets[0].rows.at(-1)).toEqual({ '#': '', Cédula: 'TOTAL: 2' })
    expect(Object.keys(built.sheets[0].rows[0])).toEqual(['#', 'Cédula'])
  })

  it('PDF: arma un archivo de verdad con el papel elegido', async () => {
    listen()
    exportToPdf('Directorio', rows, 'x.pdf', { subtitle: 'Ordenado por: Nombre' })
    expect(last.kind).toBe('pdf')
    const carta = last.build(DEFAULT_OPTIONS)
    const oficio = last.build({ ...DEFAULT_OPTIONS, page: { paper: 'oficio', orientation: 'portrait', size: 'grande' } })
    expect(carta.blob.size).toBeGreaterThan(1000)
    const head = async (blob) => new TextDecoder().decode((await blob.arrayBuffer()).slice(0, 8))
    expect(await head(carta.blob)).toMatch(/^%PDF-/)
    expect(oficio.blob.size).not.toBe(carta.blob.size)
  })

  it('sin filas: la vista previa avisa que no hay datos (no se queda callado)', () => {
    listen()
    exportToExcel([], 'Vacío', 'v.xlsx')
    expect(last).toMatchObject({ kind: 'empty', filename: 'v.xlsx' })
    listen()
    exportToPdf('Vacío', [], 'v.pdf')
    expect(last).toMatchObject({ kind: 'empty' })
  })

  it('Excel por grupos: una hoja por grupo, nombres válidos y sin pisarse', () => {
    listen()
    exportGroupedToExcel(
      [
        { sheetName: 'COORDINADOR: JUAN/PÉREZ [1]', rows: rows.slice(0, 1) },
        { sheetName: 'COORDINADOR: JUAN/PÉREZ [1]', rows: rows.slice(1, 2) },
        { sheetName: 'Vacío', rows: [] },
      ],
      'g.xlsx',
    )
    const built = last.build(DEFAULT_OPTIONS)
    const names = built.sheets.map((s) => s.name)
    expect(new Set(names).size).toBe(3)
    for (const n of names) {
      expect(n.length).toBeLessThanOrEqual(31)
      expect(n).not.toMatch(/[:\\/?*[\]]/)
    }
    expect(built.sheets[2].rows).toEqual([{ ' ': 'Sin datos' }])
  })
})
