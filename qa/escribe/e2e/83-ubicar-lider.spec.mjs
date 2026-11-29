import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, closeNotice, enterWith, expectHealthy, makeCampaign, makeCoordinator, makeLeader, ok, sqlCopy } from '../lib.mjs'

// Punto 81: el líder que Google dejó solo en la calle sale aproximado en el mapa de Pedagogía (borde naranja
// punteado y «Ubicación: Solo la calle»); el Admin lo pone a mano con «Poner en el mapa», y «Buscarlo en
// Google Maps ↗» busca la dirección limpia (la que se le manda a Google), sin el bloque. Solo el Admin.
// En una campaña nueva de la copia; sin Google (se simula lo que habría dejado).

test('[ped-ubicar] En el mapa de Pedagogía, el líder aproximado se ve distinto y el Admin lo pone a mano', async ({ page }) => {
  const camp = await makeCampaign('QA UBICAR')
  const A = camp.admin
  await ok('POST', '/groups', A, { code: `U${RUN}`, name: `GRUPO UBICAR ${RUN}` })
  const c = await makeCoordinator(83, 1, { as: A })
  const l = await makeLeader(83, 11, c.cedula, { as: A, address: 'KR 31 #64-55 BLOQUE 2', municipality: 'BARRANQUILLA' })
  // Como si Google solo hubiera encontrado la calle
  sqlCopy(
    `UPDATE campaign_${camp.id}.persons SET lat = 10.9685, lng = -74.7813, "geoPrecision" = 'street', "geocodedAt" = now(), "geocodedAddress" = address WHERE cedula = '${l.cedula}'`,
  )
  const located = (await ok('GET', '/pedagogy/leaders-locations', A)).find((x) => x.personCedula === l.cedula)
  expect(located.searchAddress, 'la dirección limpia, sin el bloque').toBe('Carrera 31 64-55')
  expect(located.person.geoPrecision).toBe('street')

  // Solo el Admin pone el punto
  const sup = await request('PATCH', `/pedagogy/leaders/${l.cedula}/home`, { role: 'supervisor', body: { lat: 10.97, lng: -74.79 } })
  if (sup.status !== 401) expect(sup.status, 'el Supervisor no').toBe(403)
  const outside = await request('PATCH', `/pedagogy/leaders/${l.cedula}/home`, { token: A.token, body: { lat: 40.4, lng: -3.7 } })
  expect(outside.status, 'fuera de Colombia, no').toBe(400)

  const w = await enterWith(page, A.token, A.user)
  await page.goto('/#/pedagogia/lideres?vista=mapa')
  await settle(page, 800)
  await page.getByRole('button', { name: 'Ver Líderes' }).click()
  await expect(page.getByText(/1 aproximado \(borde naranja punteado/)).toBeVisible()
  await page.locator('.leaflet-interactive').first().click()
  await expect(page.getByText('Ubicación: Solo la calle · puede estar lejos de la casa')).toBeVisible()
  await page.getByRole('button', { name: 'Poner en el mapa' }).click()

  const sheet = page.getByRole('dialog', { name: /Poner la casa en el mapa/ })
  await expect(sheet).toBeVisible()
  const search = await sheet.getByRole('link', { name: /Buscarlo en Google Maps/ }).getAttribute('href')
  expect(decodeURIComponent(search), 'busca la dirección limpia y el municipio').toContain('Carrera 31 64-55, BARRANQUILLA, Colombia')
  expect(search).not.toContain('BLOQUE')
  const map = sheet.locator('.leaflet-container')
  const box = await map.boundingBox()
  await map.click({ position: { x: box.width / 2 + 20, y: box.height / 2 + 10 } })
  await sheet.getByRole('button', { name: 'Guardar el punto' }).click()
  await closeNotice(page)
  await expect(sheet).toBeHidden()
  expect(sqlCopy(`select "geoPrecision" from campaign_${camp.id}.persons where cedula = '${l.cedula}'`), 'queda puesta a mano').toBe(
    'manual',
  )
  await expect(page.getByText(/aproximado/)).toHaveCount(0)
  await expectHealthy(page, w)
})
