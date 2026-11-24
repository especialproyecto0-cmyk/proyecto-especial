import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { get, getOk } from '../lib/api.mjs'
import { CONFIGURED_ROLES } from '../lib/env.mjs'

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

// Punto 68: los listados piden solo lo que van a ver
describe('Informes: solo lo marcado', () => {
  it('[inf-de-quien] la gente de unos coordinadores y solo los no encontrados cuadran con el conteo por líder', async () => {
    const leadersOf = (cedula) => d.leaders.filter((l) => l.coordinatorCedula === cedula).map((l) => l.personCedula)
    const countOf = new Map(d.counts.map((c) => [c.leaderCedula, c]))
    const picked = d.coordinators.slice(0, 2).map((c) => c.personCedula)
    const theirs = new Set(picked.flatMap(leadersOf))
    const scoped = await getOk(`/affiliates/report-data?v=2&coordinators=${picked.join(',')}`, 'admin')
    assert.equal(scoped.rows.length, sum([...theirs].map((l) => countOf.get(l) ?? {}), 'total'), 'los afiliados de esos coordinadores')
    const li = col(scoped, 'leaderCedula')
    assert.ok(
      scoped.rows.every((r) => theirs.has(scoped.dict.leaderCedula[r[li]])),
      'ninguno de otro coordinador',
    )
    assert.deepEqual(scoped.columns, d.report.columns, 'con todas las columnas')
    const notFound = await getOk('/affiliates/report-data?v=2&status=not_found', 'admin')
    assert.equal(notFound.rows.length, sum(d.counts, 'notFound'), 'solo los no encontrados')
    const birthdays = await getOk('/affiliates/report-data?v=2&set=cumpleanos', 'admin')
    assert.equal(birthdays.rows.length, d.summary.structure.affiliates, 'Cumpleaños: todos')
    assert.ok(!birthdays.columns.some((c) => /address|votingPlace|email/.test(c)), 'Cumpleaños, sin direcciones ni puesto')
  })

  it('[inf-de-quien] lo mal pedido se dice claro, y el coordinador no lo puede pedir', async () => {
    for (const [query, message] of [
      ['coordinators=', 'Elige al menos un coordinador.'],
      ['coordinators=12,abc', 'Hay una cédula de coordinador que no es válida.'],
      ['status=found', 'Ese estado del censo no se puede pedir aquí.'],
      // Hallazgo n.º 24: de a 100, como piden las pantallas
      [`coordinators=${Array.from({ length: 101 }, (_, i) => 1000 + i).join(',')}`, 'Son demasiados coordinadores de una vez (máximo 100).'],
    ]) {
      const r = await get(`/affiliates/report-data?v=2&${query}`, { role: 'admin' })
      assert.equal(r.status, 400, query.slice(0, 40))
      assert.equal(r.data?.message, message, query.slice(0, 40))
    }
    if (CONFIGURED_ROLES.includes('coordinator')) {
      const own = d.coordinators[0]?.personCedula ?? '1'
      assert.equal((await get(`/affiliates/report-data?v=2&coordinators=${own}`, { role: 'coordinator' })).status, 403)
    }
  })

  it('[inf-turnos] todos los coordinadores de la campaña: lo mismo que toda la campaña (lo compartido)', async (t) => {
    const all = d.coordinators.map((c) => c.personCedula)
    if (all.length === 0 || all.length > 100) return t.skip('la campaña de prueba tiene más de 100 coordinadores o ninguno')
    const everyone = await getOk(`/affiliates/report-data?v=2&set=conteos&coordinators=${all.join(',')}`, 'admin')
    const campaign = await getOk('/affiliates/report-data?v=2&set=conteos', 'admin')
    assert.equal(everyone.rows.length, campaign.rows.length, 'los mismos afiliados')
    assert.deepEqual(everyone.columns, campaign.columns, 'las mismas columnas')
  })
})
