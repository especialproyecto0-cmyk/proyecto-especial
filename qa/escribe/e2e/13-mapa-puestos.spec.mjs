import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request, session } from '../../lib/api.mjs'
import { EDIL_ADMIN } from '../../lib/env.mjs'
import { RUN, closeNotice, enterAs, expectHealthy, getOk, ok, saved, sqlCopy } from '../lib.mjs'

// Mapa de planeación más completo (docs/contexto.md, punto 55): «Cubierto» de a varios con
// confirmación, la nota del puesto (la escriben Admin, supervisor y coordinador; la ven todos los
// que ven el mapa) y que «Cubierto» y la nota sean de cada campaña (antes eran de toda la plataforma).

const at = (key) => `/map/voting-places/${encodeURIComponent(key)}`

async function openList(page) {
  await page.goto('/#/mapa')
  await expect(page.getByText(/^Actualizado (ahora|hace)/)).toBeVisible({ timeout: 20_000 })
  await settle(page, 600)
  const tab = page.getByRole('button', { name: /^Lista · / })
  if (await tab.isVisible()) await tab.click()
  return page.locator('main aside')
}

test('[map-varios] «Seleccionar», escoger dos puestos y «Marcar cubiertos» con confirmación; después, «Quitar cubierto»', async ({
  page,
}) => {
  const { places } = await getOk('/map/voting-places', 'admin')
  test.skip(places.length < 2, 'hacen falta al menos dos puestos con ubicación')
  const [a, b] = places
  await ok('POST', '/map/voting-places/covered', 'admin', { keys: [a.key, b.key], covered: false })
  const w = await enterAs(page, 'admin')
  const side = await openList(page)

  const pick = async () => {
    await side.getByRole('button', { name: 'Seleccionar', exact: true }).click()
    await side
      .getByRole('checkbox', { name: `Escoger ${a.name}`, exact: true })
      .first()
      .check()
    await side
      .getByRole('checkbox', { name: `Escoger ${b.name}`, exact: true })
      .first()
      .check()
  }

  await pick()
  await side.getByRole('button', { name: 'Marcar cubiertos' }).click()
  const ask = page.getByRole('dialog').filter({ hasText: '¿Marcar 2 puestos como cubiertos?' })
  await expect(ask).toContainText(a.name)
  await expect(ask).toContainText('Quedan con tu nombre y la hora.')
  const done = saved(page, /\/map\/voting-places\/covered$/)
  await ask.getByRole('button', { name: 'Marcar cubiertos' }).click()
  expect((await done).status()).toBeLessThan(300)
  expect(await closeNotice(page)).toContain('Quedaron 2 puestos cubiertos')
  let now = (await getOk('/map/voting-places', 'admin')).places
  for (const key of [a.key, b.key]) {
    const p = now.find((x) => x.key === key)
    expect(p.covered, `${p.name} quedó cubierto`).toBe(true)
    expect(p.coveredBy, 'con quién lo marcó').toBeTruthy()
  }

  await pick()
  await side.getByRole('button', { name: 'Quitar cubierto' }).click()
  const undo = page.getByRole('dialog').filter({ hasText: '¿Quitar «Cubierto» a 2 puestos?' })
  const undone = saved(page, /\/map\/voting-places\/covered$/)
  await undo.getByRole('button', { name: 'Quitar cubierto' }).click()
  expect((await undone).status()).toBeLessThan(300)
  expect(await closeNotice(page)).toContain('Se les quitó «Cubierto» a 2 puestos')
  now = (await getOk('/map/voting-places', 'admin')).places
  expect(now.filter((x) => [a.key, b.key].includes(x.key) && x.covered)).toHaveLength(0)
  await expectHealthy(page, w)
})

test('[map-nota] la nota del puesto: el Admin la escribe en la ficha, el visor la ve y no la puede cambiar', async ({ page }) => {
  const { places } = await getOk('/map/voting-places', 'admin')
  test.skip(!places.length, 'sin puestos con ubicación')
  const target = places[0]
  const text = `Entrar por la puerta de atrás (${RUN})`
  const w = await enterAs(page, 'admin')
  await openList(page)
  const box = page.getByRole('combobox', { name: 'Buscar colegio, puesto o dirección' }).filter({ visible: true }).first()
  await box.fill(target.name)
  await page.getByRole('listbox', { name: 'Colegios encontrados' }).getByText(target.name, { exact: true }).first().click()
  const sheet = page.getByRole('region', { name: `Puesto ${target.name}` })
  await sheet.getByLabel('Nota del puesto').fill(text)
  const done = saved(page, /\/note$/, 'PUT')
  await sheet.getByRole('button', { name: 'Guardar nota' }).click()
  expect((await done).status()).toBeLessThan(300)
  await expect(sheet.getByRole('button', { name: 'Guardar nota' })).toBeDisabled()

  const seen = (await getOk('/map/voting-places', 'viewer')).places.find((p) => p.key === target.key)
  expect(seen.note, 'el visor ve la nota').toBe(text)
  expect(seen.noteBy, 'con quién la escribió').toBeTruthy()
  for (const role of ['viewer', 'leader']) {
    const r = await request('PUT', `${at(target.key)}/note`, { role, body: { note: 'otra' } })
    expect(r.status, `${role} no cambia la nota`).toBe(403)
  }
  await ok('PUT', `${at(target.key)}/note`, 'admin', { note: '' })
  await expectHealthy(page, w)
})

test('[map-aislado] «Cubierto» y la nota son de cada campaña: lo que hace la Edil no toca a la Concejal', async () => {
  test.skip(!EDIL_ADMIN, 'sin el Admin de la campaña Edil')
  const { places } = await getOk('/map/voting-places', 'admin')
  test.skip(!places.length, 'sin puestos con ubicación')
  const key = places[0].key
  await ok('PATCH', `${at(key)}/covered`, 'admin', { covered: true })
  await ok('POST', '/map/voting-places/covered', 'edil_admin', { keys: [key], covered: false })
  await ok('PUT', `${at(key)}/note`, 'edil_admin', { note: `Nota de la Edil (${RUN})` })
  const mine = (await getOk('/map/voting-places', 'admin')).places.find((p) => p.key === key)
  expect(mine.covered, 'en la Concejal sigue cubierto').toBe(true)
  expect(mine.note ?? '', 'la Concejal no ve la nota de la Edil').not.toContain('Nota de la Edil')
  await ok('PUT', `${at(key)}/note`, 'edil_admin', { note: '' })
  await ok('PATCH', `${at(key)}/covered`, 'admin', { covered: false })
})

test('[map-sin] un puesto solo por la calle no se pinta: sale en «Su puesto no está en el mapa»; puesto a mano, vuelve', async ({ page }) => {
  const before = await getOk('/map/voting-places', 'admin')
  test.skip(!before.places.length, 'sin puestos con ubicación')
  const place = before.places[0]
  const sql = (q) => sqlCopy(q)
  const was = sql(`SELECT coalesce(precision, '') FROM public.voting_places WHERE key = '${place.key.replace(/'/g, "''")}'`)
  // La campaña del Admin de prueba (cada base de prueba le pone su nombre)
  const campaign = Number((await session('admin')).user.campaign.id)
  const marks = `campaign_${campaign}.voting_place_marks`
  const hadMark = sql(`SELECT count(*) FROM ${marks} WHERE "placeKey" = '${place.key.replace(/'/g, "''")}'`) !== '0'
  try {
    // Como lo deja la carga inicial cuando OpenStreetMap solo encontró la vía
    sql(`UPDATE public.voting_places SET precision = 'calle' WHERE key = '${place.key.replace(/'/g, "''")}'`)
    const map = await getOk('/map/voting-places', 'admin')
    expect(map.places.some((p) => p.key === place.key), 'el de solo la calle no se pinta').toBe(false)
    expect(map.unlocated.noCoordinates, 'sus afiliados pasan a sin ubicar').toBe(before.unlocated.noCoordinates + place.count)

    const w = await enterAs(page, 'admin')
    const side = await openList(page)
    await side.getByRole('button', { name: /^Sin ubicar \(\d+\)/ }).click()
    await expect(side.getByText(/^Su puesto no está en el mapa/)).toBeVisible()
    await expect(side.getByText(/Se ponen en Transporte › Puestos de votación/)).toBeVisible()
    await expect(side.getByText(/· solo la calle/).first()).toBeVisible()
    await expectHealthy(page, w)

    // Puesto a mano por la campaña: vuelve al mapa
    await ok('PATCH', `/transport/walk/places/${encodeURIComponent(place.key)}`, 'admin', { lat: place.lat, lng: place.lng })
    const after = await getOk('/map/voting-places', 'admin')
    expect(after.places.some((p) => p.key === place.key), 'puesto a mano, se pinta otra vez').toBe(true)
  } finally {
    // Deja la marca de la campaña como estaba: sin punto a mano (cubierto y la nota no se tocan)
    if (hadMark) sql(`UPDATE ${marks} SET lat = NULL, lng = NULL, "placedBy" = NULL, "placedAt" = NULL WHERE "placeKey" = '${place.key.replace(/'/g, "''")}'`)
    else sql(`DELETE FROM ${marks} WHERE "placeKey" = '${place.key.replace(/'/g, "''")}'`)
    sql(`UPDATE public.voting_places SET precision = ${was ? `'${was}'` : 'NULL'} WHERE key = '${place.key.replace(/'/g, "''")}'`)
  }
})

test('[map-municipios] con puestos en varios municipios: el filtro va por municipio («Todo Barranquilla») y al alejar, una burbuja por municipio', async ({
  page,
}) => {
  const { places } = await getOk('/map/voting-places', 'admin')
  test.skip(places.length < 3, 'hacen falta al menos tres puestos con ubicación')
  const [a, b, c] = places
  const esc = (k) => k.replace(/'/g, "''")
  const was = sqlCopy(
    `SELECT string_agg(key || '§' || coalesce(municipality, '') || '§' || coalesce(locality, '') || '§' || lat || '§' || lng, '¶') FROM public.voting_places WHERE key IN ('${esc(a.key)}', '${esc(b.key)}', '${esc(c.key)}')`,
  )
  try {
    // Uno en Soledad y dos localidades en Barranquilla
    sqlCopy(`UPDATE public.voting_places SET municipality = 'SOLEDAD', locality = NULL, lat = 10.918, lng = -74.765 WHERE key = '${esc(a.key)}'`)
    sqlCopy(`UPDATE public.voting_places SET municipality = 'BARRANQUILLA', locality = 'LOCALIDAD RIOMAR' WHERE key = '${esc(b.key)}'`)
    sqlCopy(`UPDATE public.voting_places SET municipality = 'BARRANQUILLA', locality = 'LOCALIDAD SUROCCIDENTE' WHERE key = '${esc(c.key)}'`)
    const w = await enterAs(page, 'admin')
    const side = await openList(page)
    const filter = side.getByLabel('Localidad')
    await expect(filter.locator('optgroup[label="Soledad"] option')).toHaveText(['Todo Soledad'])
    await expect(filter.locator('optgroup[label="Barranquilla"] option')).toContainText(['Todo Barranquilla', 'Riomar', 'Suroccidente'])
    await filter.selectOption({ label: 'Todo Soledad' })
    await expect(side.getByText(new RegExp(a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')).first()).toBeVisible()
    await filter.selectOption({ label: 'Todas' })
    // Al alejar el mapa: primero por localidad y, más lejos, por municipio
    const mapTab = page.getByRole('button', { name: 'Mapa', exact: true })
    if (await mapTab.isVisible()) await mapTab.click()
    const zoomOut = page.getByRole('button', { name: 'Zoom out' })
    const byTown = page.getByText('Vista por municipio.')
    for (let i = 0; i < 6 && !(await byTown.isVisible()); i++) {
      await zoomOut.click()
      await settle(page, 400)
    }
    await expect(byTown).toBeVisible()
    await expect(page.locator('.leaflet-tooltip').filter({ hasText: 'Soledad' })).toBeVisible()
    await expectHealthy(page, w)
  } finally {
    for (const row of was.split('¶')) {
      const [key, municipality, locality, lat, lng] = row.split('§')
      const text = (v) => (v ? `'${v.replace(/'/g, "''")}'` : 'NULL')
      sqlCopy(`UPDATE public.voting_places SET municipality = ${text(municipality)}, locality = ${text(locality)}, lat = ${lat}, lng = ${lng} WHERE key = '${esc(key)}'`)
    }
  }
})
