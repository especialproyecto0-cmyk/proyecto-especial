import { describe, it, expect } from 'vitest'
import { FORMAT_PARAMS, ROSTER_COLUMN_NAMES, SUGGESTED_FORMATS } from './reportFormats.js'
import { ROSTER_CHOOSABLE } from './rosterPdf.js'
import { REPORT_CATALOG } from './reportCatalog.js'
import { parseLevels } from './consolidated.js'

const slugs = REPORT_CATALOG.flatMap((c) => c.reports.map((r) => r.slug))

describe('formatos sugeridos', () => {
  it('las columnas de las Planillas son las mismas del PDF', () => {
    expect(ROSTER_COLUMN_NAMES).toEqual(ROSTER_CHOOSABLE)
  })

  it('cada formato abre un informe que existe, con parámetros que ese informe entiende', () => {
    for (const f of SUGGESTED_FORMATS) {
      expect(slugs).toContain(f.reportSlug)
      for (const key of Object.keys(f.params)) expect(FORMAT_PARAMS).toContain(key)
      if (f.params.agrupar) expect(parseLevels(f.params.agrupar)?.join(',')).toBe(f.params.agrupar)
    }
  })

  it('nombres sin repetir', () => {
    const names = SUGGESTED_FORMATS.map((f) => f.name.toLowerCase())
    expect(new Set(names).size).toBe(names.length)
  })
})
