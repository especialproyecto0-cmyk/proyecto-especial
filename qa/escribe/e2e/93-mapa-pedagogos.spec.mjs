import { expect, test } from '@playwright/test'
import { session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { enterAs, expectHealthy, getOk, ok } from '../lib.mjs'
import { initialsOf, longName, shortName } from '../../../frontend-eve/src/utils/pedagogoMap.js'

// Punto 93: en el mapa de «Dónde están los Pedagogos» cada bolita lleva las iniciales y, con «Ver
// nombres» (prendido de entrada y recordado en el equipo), el nombre al lado; apagado, sale al pasar
// el mouse. La lista de al lado trae a todos, primero los que están en línea, y al tocar uno el mapa va
// hasta él. Los pedagogos de la QA comparten su ubicación con el latido, como lo hace la app (en la copia).
test.describe.configure({ mode: 'serial' })

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const located = {} // rol → su fila del mapa

// El pedagogo manda su ubicación con el latido de la app y queda en la lista del mapa del Admin
async function shareLocation(role, endpoint, lat, lng) {
  const s = await session(role)
  test.skip(!s, `sin cuenta de ${role} en la QA`)
  await ok('PATCH', '/users/heartbeat', role, { lat, lng })
  const row = (await getOk(endpoint, 'admin')).find((p) => p.personCedula === s.user.personCedula)
  expect(row, `${role} aparece en el mapa`).toBeTruthy()
  located[role] = row
}

async function openMap(page, path) {
  const w = await enterAs(page, 'admin')
  await page.goto(path)
  await settle(page, 1000)
  await page.getByRole('tab', { name: /^Mapa/ }).first().click()
  await settle(page, 800)
  return w
}

test('[mapa-ped-ubicacion] los pedagogos comparten su ubicación con el latido', async () => {
  await shareLocation('pedagogo', '/pedagogy/pedagogos-locations', 10.9878, -74.7889)
  await shareLocation('pedagogo_afiliados', '/affiliate-pedagogy/pedagogos-locations', 10.9639, -74.7964)
})

test('[mapa-ped-nombres] Pedagogía › Líderes › Mapa: iniciales, «Ver nombres», el mouse y la lista', async ({ page }) => {
  const p = located.pedagogo
  test.skip(!p, 'necesita [mapa-ped-ubicacion]')
  const full = longName(p.person)
  const w = await openMap(page, '/#/pedagogia/lideres')

  // La bolita: sus iniciales, y el nombre corto al lado (prendido de entrada)
  const pin = page.getByRole('button', { name: `${full}, en línea`, exact: true })
  await expect(pin.locator('.eve-pin')).toHaveText(initialsOf(p.person))
  const toggle = page.getByRole('switch', { name: /Ver nombres/ })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(pin.locator('.eve-pin-name')).toBeVisible()
  await expect(pin.locator('.eve-pin-name')).toHaveText(shortName(p.person))

  // La lista: con todos, en línea
  const row = page.getByRole('list', { name: 'Pedagogos en el mapa' }).getByRole('button', { name: new RegExp(`^${escapeRe(full)}`) })
  await expect(row).toContainText('En línea ahora')

  // Apagado: sin nombre; al pasar el mouse, sale
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(pin.locator('.eve-pin-name')).toBeHidden()
  await pin.hover()
  await expect(pin.locator('.eve-pin-name')).toBeVisible()
  await page.mouse.move(2, 2)
  await expect(pin.locator('.eve-pin-name')).toBeHidden()

  // Tocar en la lista: el mapa va hasta él, lo resalta y abre su ventanita
  await row.click()
  await expect(row).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.leaflet-popup')).toContainText(full)
  await expect(pin.locator('.eve-pin--selected')).toHaveCount(1)

  // El equipo recuerda que se apagó
  await page.reload()
  await settle(page, 1000)
  await page.getByRole('tab', { name: /^Mapa/ }).first().click()
  await expect(page.getByRole('switch', { name: /Ver nombres/ })).toHaveAttribute('aria-checked', 'false')
  await expect(pin.locator('.eve-pin-name')).toBeHidden()
  await page.getByRole('switch', { name: /Ver nombres/ }).click()
  await expect(pin.locator('.eve-pin-name')).toBeVisible()
  await expectHealthy(page, w)
})

test('[mapa-ped-afiliados] Pedagogía › Afiliados › Mapa: la bolita con iniciales y nombre', async ({ page }) => {
  const p = located.pedagogo_afiliados
  test.skip(!p, 'necesita [mapa-ped-ubicacion]')
  const w = await openMap(page, '/#/pedagogia/afiliados')
  await expect(page.getByText('Dónde están los Pedagogos de Afiliados ahora')).toBeVisible()
  const pin = page.getByRole('button', { name: `${longName(p.person)}, en línea`, exact: true })
  await expect(pin.locator('.eve-pin')).toHaveText(initialsOf(p.person))
  await expect(pin.locator('.eve-pin-name')).toHaveText(shortName(p.person))
  await expectHealthy(page, w)
})
