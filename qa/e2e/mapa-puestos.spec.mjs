import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { getOk } from '../lib/api.mjs'
import { enterAs, settle, expectHealthy } from './lib.mjs'

// Mapa de planeación más completo (docs/contexto.md, punto 55): buscar un colegio sin tildes, el
// resumen que filtra, el orden de la lista y, en el celular, «Mapa / Lista». Solo se mira: nada se guarda.

const desktop = (info) => info.project.name === 'computador'
const plain = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

async function openMap(page, { list = false } = {}) {
  await page.goto('/#/mapa')
  await expect(page.getByText(/^Actualizado (ahora|hace)/)).toBeVisible({ timeout: 20_000 })
  await settle(page, 600)
  // En el celular, el panel con el resumen y la lista es la «Lista»
  const tab = page.getByRole('button', { name: /^Lista · / })
  if (list && (await tab.isVisible())) await tab.click()
  return page.locator('main aside')
}

test('[map-buscar] buscar un colegio sin tildes ni mayúsculas lo encuentra y abre su ficha', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const { places } = await getOk('/map/voting-places', 'admin')
  test.skip(!places.length, 'sin puestos con ubicación')
  const target = places[0]
  const w = await enterAs(page, 'admin')
  await openMap(page)
  const box = page.getByRole('combobox', { name: 'Buscar colegio, puesto o dirección' }).filter({ visible: true }).first()
  await box.fill(plain(target.name))
  const found = page.getByRole('listbox', { name: 'Colegios encontrados' })
  await expect(found).toBeVisible()
  await found.getByText(target.name, { exact: true }).first().click()
  const sheet = page.getByRole('region', { name: `Puesto ${target.name}` })
  await expect(sheet.getByRole('heading', { name: target.name })).toBeVisible()
  await expect(sheet.getByRole('link', { name: 'Cómo llegar' })).toBeVisible()
  await expectHealthy(page, w)
})

test('[map-filtros] el resumen filtra la lista («Sin cubrir») y la lista se ordena por nombre', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const { places } = await getOk('/map/voting-places', 'admin')
  test.skip(places.length < 2, 'hacen falta al menos dos puestos con ubicación')
  const w = await enterAs(page, 'admin')
  const side = await openMap(page, { list: true })
  const header = side.getByText(/^\d+ puestos?( cubiertos| sin cubrir)?$/)
  await expect(header).toHaveText(`${places.length} puesto${places.length === 1 ? '' : 's'}`)

  // «Sin cubrir» en el resumen: solo esos; tocarlo otra vez quita el filtro
  const uncovered = places.filter((p) => !p.covered).length
  const card = side.getByRole('button', { name: /Sin cubrir/ }).first()
  await card.click()
  await expect(card).toHaveAttribute('aria-pressed', 'true')
  await expect(header).toHaveText(`${uncovered} puesto${uncovered === 1 ? '' : 's'} sin cubrir`)
  await card.click()
  await expect(header).toHaveText(`${places.length} puesto${places.length === 1 ? '' : 's'}`)

  // Ordenar por nombre
  const filters = side.getByRole('button', { name: /^Filtros/ })
  if (await filters.isVisible()) await filters.click()
  await side.getByLabel('Ordenar').selectOption({ label: 'Nombre' })
  const first = [...places].sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'))[0].name
  const rows = side.getByRole('button', { name: /\d+ afiliados?/ })
  expect((await rows.first().innerText()).split('\n')[0].trim(), 'el primero por nombre').toBe(first)
  await expectHealthy(page, w)
})

test('[map-cel-lista] celular: «Mapa / Lista» y la tarjeta del puesto tocado', async ({ page }) => {
  test.skip(desktop(test.info()), 'solo en el celular')
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const w = await enterAs(page, 'admin')
  await openMap(page)
  const map = page.locator('.leaflet-container')
  await expect(map).toBeVisible()
  await page.getByRole('button', { name: /^Lista · / }).click()
  await expect(page.locator('main aside').getByText('Ubicados', { exact: true })).toBeVisible()
  await expect(map, 'con «Lista» el mapa no se ve').toBeHidden()
  await page.getByRole('button', { name: 'Mapa', exact: true }).click()
  await expect(map).toBeVisible()
  const markers = page.locator('path.leaflet-interactive')
  test.skip((await markers.count()) === 0, 'sin puestos con ubicación')
  await markers.first().click({ force: true })
  await expect(page.getByRole('link', { name: 'Cómo llegar' })).toHaveAttribute('href', /google\.com\/maps\/dir/)
  await page.getByRole('button', { name: 'Ver ficha' }).click()
  const sheet = page.getByRole('region', { name: /^Puesto / })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: /^Volver/ }).click()
  await expect(sheet).toBeHidden()
  await expectHealthy(page, w)
})
