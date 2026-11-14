import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, RUN, enterAs, expectHealthy, ok, saved } from '../lib.mjs'
import { makePoint } from '../transporte.mjs'

// Super Admin (docs/contexto.md, puntos 44 y 46): «Probar Google» en Google Maps y «Ver en el mapa» en
// Puntos de transporte. La copia corre sin clave de Google: «Probar Google» lo dice y no consulta ni gasta
// nada. Pasa por pantallas del Super Admin: sin capturas (PRIVATE).
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 57

async function openTab(page, name) {
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('tab', { name }).or(page.getByRole('button', { name })).first().click()
}

test('[tra-probar] Super Admin › Google Maps › «Probar Google»: dice qué funciona y qué hacer; sin clave no gasta', async ({ page }) => {
  const before = await ok('GET', '/platform/google', 'superadmin')
  const w = await enterAs(page, 'superadmin')
  await openTab(page, 'Google Maps')
  const card = page.getByRole('region', { name: 'Probar Google' })
  await expect(card.getByText('Usa 2 de las gratis del mes')).toBeVisible()
  await Promise.all([saved(page, /\/platform\/google\/test$/, 'POST'), card.getByRole('button', { name: 'Probar Google' }).click()])
  const result = card.getByRole('list', { name: 'Resultado de la prueba' }).getByRole('listitem')
  await expect(result).toHaveCount(2)
  await expect(result.nth(0)).toContainText('Ubicar las casas y los puestos («Geocoding API»): no funciona')
  await expect(result.nth(1)).toContainText('Medir el camino a pie («Routes API»): no funciona')
  for (const i of [0, 1]) await expect(result.nth(i)).toContainText('No hay clave de Google Maps en Railway')
  const after = await ok('GET', '/platform/google', 'superadmin')
  expect(after.used, 'sin clave no gasta nada').toEqual(before.used)
  await expectHealthy(page, w)
})

test('[trp-super-mapa] Super Admin › Puntos de transporte › «Ver en el mapa»: los de la búsqueda, con tarjeta y los sin ubicar aparte', async ({
  page,
}) => {
  const placed = await makePoint(F, 1, { name: `Mapa QA ${RUN} uno`, lat: 4.6097, lng: -74.0817 })
  const loose = await makePoint(F, 2, { name: `Mapa QA ${RUN} dos` })
  const w = await enterAs(page, 'superadmin')
  await openTab(page, 'Puntos de transporte')
  await expect(page.getByText('A donde llegan los carros el día de elecciones')).toBeVisible()
  await page.getByLabel('Buscar punto').fill(`Mapa QA ${RUN}`)
  await expect(page.getByRole('row', { name: new RegExp(placed.name) })).toBeVisible()

  await page.getByRole('button', { name: 'Ver en el mapa' }).click()
  const sheet = page.getByRole('dialog').filter({ hasText: 'Puntos en el mapa' })
  await expect(sheet.getByText('2 puntos · todas las ciudades')).toBeVisible()
  await expect(sheet.locator('.leaflet-container')).toBeVisible()
  // Uno ubicado en el mapa; el otro aparte, con «Ubicar»
  const markers = sheet.locator('path.leaflet-interactive')
  await expect(markers).toHaveCount(1)
  const missing = sheet.getByRole('region', { name: 'Sin ubicación' })
  await expect(missing.getByText(loose.name)).toBeVisible()

  // Tocar el punto: su tarjeta con la dirección, «Editar» y «Cómo llegar»
  await markers.first().click({ force: true })
  const spot = sheet.getByRole('region', { name: 'Punto escogido' })
  await expect(spot.getByText(placed.name)).toBeVisible()
  await expect(spot.getByText(placed.address, { exact: false })).toBeVisible()
  await expect(spot.getByRole('link', { name: 'Cómo llegar ↗' })).toHaveAttribute('href', /destination=4\.6097,-74\.0817/)

  // «Ubicar» el que no tiene ubicación abre su formulario
  await missing.getByRole('listitem').filter({ hasText: loose.name }).getByRole('button', { name: 'Ubicar' }).click()
  await expect(page.getByRole('dialog').filter({ hasText: `Editar ${loose.name}` })).toBeVisible()
  await expectHealthy(page, w)
})
