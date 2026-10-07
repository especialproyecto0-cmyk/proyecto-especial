import { describe, it, expect } from 'vitest'
import { GUIDE_SCOPES, GUIDE_NEEDS, guideResults, allGuideReportIds } from './reportGuide.js'
import { REPORT_CATALOG } from './reportCatalog.js'

const catalogIds = REPORT_CATALOG.flatMap((c) => c.reports.map((r) => r.id))

describe('reportCatalog', () => {
  it('17 informes, cada uno con id y palabra de URL únicos', () => {
    expect(catalogIds).toHaveLength(17)
    expect(new Set(catalogIds).size).toBe(17)
    const slugs = REPORT_CATALOG.flatMap((c) => c.reports.map((r) => r.slug))
    expect(new Set(slugs).size).toBe(17)
    slugs.forEach((slug) => expect(slug).toMatch(/^[a-z-]+$/))
  })
})

describe('guideResults', () => {
  it('toda sugerencia apunta a un informe que existe', () => {
    for (const id of allGuideReportIds()) expect(catalogIds).toContain(id)
  })

  it('toda combinación de preguntas sugiere al menos un informe', () => {
    for (const s of GUIDE_SCOPES) for (const n of GUIDE_NEEDS) expect(guideResults(s.id, n.id, catalogIds).length).toBeGreaterThan(0)
  })

  it('el asistente cubre los informes de trabajo (todos menos el catálogo de Credenciales)', () => {
    expect(catalogIds.filter((id) => !allGuideReportIds().includes(id))).toEqual(['credentials'])
  })

  it('sin las dos respuestas no sugiere nada; respeta lo que el rol puede ver', () => {
    expect(guideResults('coordinator', null, catalogIds)).toEqual([])
    expect(guideResults('coordinator', 'where', catalogIds)).toEqual(['byCoordinatorVoting', 'locality', 'consolidated'])
    expect(guideResults('coordinator', 'where', ['locality'])).toEqual(['locality'])
  })
})
