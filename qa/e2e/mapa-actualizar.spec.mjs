import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { enterAs, settle, expectHealthy } from './lib.mjs'

// Mapa de planeación (docs/contexto.md, puntos 51 y 55): se pone al día solo y con «Actualizar»,
// sin mover el mapa ni cerrar el puesto abierto. Solo se mira: nada se guarda.

test('[map-actualizar] Mapa: «Actualizado hace… · Actualizar» se pone al día sin mover el mapa ni cerrar el puesto', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const w = await enterAs(page, 'admin')
  let asked = 0
  page.on('request', (r) => /\/map\/voting-places(\?|$)/.test(r.url()) && asked++)
  await page.goto('/#/mapa')
  await expect(page.getByText(/^Actualizado (ahora|hace)/)).toBeVisible({ timeout: 20_000 })
  await settle(page, 1200)
  const refresh = async () => {
    const n = asked
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click()
    await expect.poll(() => asked, { message: '«Actualizar» pide el mapa otra vez' }).toBeGreaterThan(n)
    await settle(page, 800)
  }

  // Ponerse al día no vuelve a encuadrar el mapa
  const pane = () => page.locator('.leaflet-map-pane').evaluate((el) => el.style.transform)
  const before = await pane()
  await refresh()
  expect(await pane(), 'el mapa no se movió').toBe(before)

  // Y el puesto abierto sigue abierto: en el computador, su ficha; en el celular, su
  // tarjeta abajo (punto 55: ya no hay globo)
  const markers = page.locator('path.leaflet-interactive')
  test.skip((await markers.count()) === 0, 'sin puestos con ubicación en la campaña')
  await markers.first().click({ force: true })
  const open = page.getByRole('region', { name: /^Puesto / }).or(page.getByRole('button', { name: 'Ver ficha' }))
  await expect(open.first()).toBeVisible()
  await refresh()
  await expect(open.first(), 'el puesto sigue abierto').toBeVisible()
  await expectHealthy(page, w)
})
