import { describe, it, expect } from 'vitest'
import { countRows, firstRows, renderJob } from './pdfTables.js'
import { DEFAULT_OPTIONS } from './exportOptions.js'

// La vista previa de un informe grande usa las primeras filas; el archivo
// completo, todas — con el mismo código.

const rows = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ '#': from + i + 1, Nombre: `P${from + i}` }))

describe('pdfTables', () => {
  it('firstRows recorta una tabla a las primeras filas', () => {
    const job = { title: 'T', rows: rows(10) }
    expect(firstRows(job, 4).rows.map((r) => r['#'])).toEqual([1, 2, 3, 4])
    expect(countRows(job)).toBe(10)
  })

  it('firstRows en grupos: los que caben completos y el siguiente recortado', () => {
    const job = {
      title: 'T',
      groups: [
        { sectionTitle: 'A', rows: rows(3) },
        { sectionTitle: 'Vacío', rows: [] },
        { sectionTitle: 'B', rows: rows(5, 3) },
        { sectionTitle: 'C', rows: rows(5, 8) },
      ],
    }
    expect(countRows(job)).toBe(13)
    const cut = firstRows(job, 6)
    expect(cut.groups.map((g) => [g.sectionTitle, g.rows.length])).toEqual([
      ['A', 3],
      ['Vacío', 0],
      ['B', 2],
    ])
  })

  it('va avisando el avance hasta la última fila', () => {
    const seen = []
    renderJob('table', { title: 'T', rows: rows(25) }, DEFAULT_OPTIONS, (done, total) => seen.push([done, total]))
    expect(seen).toHaveLength(25)
    expect(seen.at(-1)).toEqual([25, 25])
  })
})
