import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { getOk } from '../lib/api.mjs'

// Cuadre de cifras: el mismo dato contado por pantallas distintas da lo mismo.
// Si Inicio dice 40.517 afiliados, Organización, Informes, Censo y el Mapa
// también. Todo con consultas del Admin.

let d = {}

before(async () => {
  const [summary, page, report, counts, cross, map, leaders, coordinators, groups, review] = await Promise.all([
    getOk('/lookup/summary', 'admin'),
    getOk('/affiliates/page?limit=1', 'admin'),
    getOk('/affiliates/report-data', 'admin'),
    getOk('/affiliates/counts-by-leader', 'admin'),
    getOk('/census/cross-stats', 'admin'),
    getOk('/map/voting-places', 'admin'),
    getOk('/leaders', 'admin'),
    getOk('/coordinators', 'admin'),
    getOk('/groups', 'admin'),
    getOk('/affiliates/review-summary', 'admin'),
  ])
  d = { summary, page, report, counts, cross, map, leaders, coordinators, groups, review }
})

const sum = (list, key) => list.reduce((s, x) => s + Number(x[key] ?? 0), 0)
const col = (report, name) => report.columns.indexOf(name)

describe('Cuadre de cifras entre pantallas', () => {
  it('[ini-cifras] total de afiliados: Inicio = Organización = Informes = Censo = Mapa', () => {
    const total = d.summary.structure.affiliates
    assert.equal(d.page.total, total, 'Organización › Afiliados')
    assert.equal(d.report.rows.length, total, 'Informes (report-data)')
    assert.equal(sum(d.counts, 'total'), total, 'conteo por líder')
    assert.equal(d.cross.total, total, 'Censo › cruce')
    assert.equal(d.map.summary.total, total, 'Mapa de planeación')
  })

  it('[ini-cifras] coordinadores, líderes y grupos: Inicio = listas', () => {
    assert.equal(d.summary.structure.coordinators, d.coordinators.length)
    assert.equal(d.summary.structure.leaders, d.leaders.length)
    assert.equal(d.summary.structure.groups, d.groups.length)
  })

  it('[inf-total] en censo: Inicio = Informes = conteo por líder = Mapa', () => {
    const i = col(d.report, 'crossStatus')
    const found = d.report.rows.filter((r) => r[i] === 'found').length
    assert.equal(d.summary.census.found, found, 'Informes')
    assert.equal(sum(d.counts, 'found'), found, 'conteo por líder')
    assert.equal(d.map.summary.located + d.map.summary.noCoordinates, found, 'Mapa (ubicados + sin coordenadas)')
    assert.equal(d.summary.census.notFound + d.summary.census.notCrossed, d.map.summary.noCensus, 'Mapa (sin censo)')
    assert.equal(d.summary.census.notCrossed, d.cross.pending, 'Censo › pendientes por cruzar')
  })

  it('[fot-lista] fotos: Inicio = Revisión de fotos = Informes', () => {
    const photos = d.summary.photos
    assert.equal(
      photos.pending + photos.uploaded + photos.approved + photos.rejected,
      d.summary.structure.affiliates,
      'los estados de foto suman el total',
    )
    assert.equal(sum(d.review, 'approved'), photos.approved, 'aprobadas')
    assert.equal(sum(d.review, 'rejected'), photos.rejected, 'rechazadas')
    assert.equal(sum(d.review, 'uploaded'), photos.uploaded, 'por validar')
    const i = col(d.report, 'photoStatus')
    assert.equal(d.report.rows.filter((r) => r[i] === 'approved').length, photos.approved, 'Informes')
  })

  it('[map-puestos] el mapa reparte a los ubicados entre sus puestos', () => {
    assert.equal(sum(d.map.places, 'count'), d.map.summary.located)
    assert.equal(d.map.places.length, d.map.summary.places)
  })

  it('[inf-grupo] cada líder tiene coordinador y cada coordinador grupo (o se dice cuántos no)', () => {
    const noCoordinator = d.leaders.filter((l) => !l.coordinatorCedula).length
    const noGroup = d.coordinators.filter((c) => !c.groupCode).length
    assert.equal(noCoordinator, 0, `${noCoordinator} líderes sin coordinador`)
    assert.equal(noGroup, 0, `${noGroup} coordinadores sin grupo`)
  })

  it('[rep-noenc] los informes grandes responden en un tiempo razonable', async () => {
    const t = Date.now()
    await getOk('/affiliates/report-data', 'admin')
    const ms = Date.now() - t
    assert.ok(ms < 8000, `report-data tardó ${ms} ms`)
  })
})
