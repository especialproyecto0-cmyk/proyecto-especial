import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import { EDIL_ADMIN } from '../../lib/env.mjs'
import { RUN, closeNotice, enterAs, expectHealthy, getOk, ok, saved } from '../lib.mjs'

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
