import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { enterAs, expectHealthy, fullName, getOk, makeCoordinator, ok, saved } from '../lib.mjs'

// El plazo para digitar de un coordinador, con los atajos, cuando su cuenta vence antes.


test('[car-plazo] Ponle el plazo de digitar con los atajos a uno cuya cuenta vence antes', async ({ page }) => {
  // Un coordinador con cuenta que vence en 2 días
  const c = await makeCoordinator(7, 1)
  await ok('POST', '/users/bulk-generate', 'admin', { candidates: [{ personCedula: c.cedula, role: 'coordinator' }] })
  const soon = new Date(Date.now() + 2 * 24 * 3600 * 1000)
  await ok('POST', '/users/access-until', 'admin', { cedulas: [c.cedula], until: soon.toISOString() })

  const w = await enterAs(page, 'admin')
  await page.goto('/#/cargas/digitadores')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Coordinadores' }).click()
  await settle(page)
  const row = page.getByRole('checkbox', { name: new RegExp(`^Marcar a ${fullName(c)}$`, 'i') }).locator('xpath=..')
  await row.locator('button', { hasText: '✎' }).click()
  const sheet = page.getByRole('dialog', { name: new RegExp(`^Digitar · `) })
  await expect(sheet).toBeVisible()
  await sheet.getByText('Puede digitar', { exact: true }).click()
  const when = sheet.getByRole('radiogroup', { name: 'Hasta cuándo' })

  // «Fecha y hora…» pide la fecha y la hora; «8 horas» y «1 semana» dicen en palabras hasta cuándo
  await when.getByRole('radio', { name: 'Fecha y hora…' }).click()
  await expect(sheet.getByLabel('Fecha')).toBeVisible()
  await expect(sheet.getByLabel('Hora')).toBeVisible()
  await when.getByRole('radio', { name: '8 horas' }).click()
  await expect(sheet.getByText(/Puede digitar hasta /)).toBeVisible()
  await when.getByRole('radio', { name: '1 semana' }).click()
  await expect(sheet.getByText(/Puede digitar hasta /)).toBeVisible()

  // Su cuenta vence antes: lo avisa y ofrece alargarla, ya marcado
  await expect(sheet.getByText(/⚠ Su cuenta vence antes:/)).toBeVisible()
  const extend = sheet.getByRole('checkbox', { name: /^Alargar también su cuenta hasta / })
  await expect(extend).toBeChecked()
  const done = saved(page, /\/coordinator-access$/, 'PATCH')
  await sheet.getByRole('button', { name: 'Guardar', exact: true }).click()
  expect((await done).status()).toBeLessThan(300)
  await expect(sheet).toBeHidden()

  // En el servidor: puede digitar una semana, y su cuenta quedó hasta ese mismo momento
  const access = (await getOk('/coordinator-access', 'admin'))
  const mine = (access.rows ?? access.coordinators ?? access).find((r) => r.cedula === c.cedula || r.personCedula === c.cedula)
  const until = new Date(mine.digitUntil)
  expect(until.getTime() - Date.now()).toBeGreaterThan(6 * 24 * 3600 * 1000)
  const users = await getOk('/users', 'admin')
  const account = (users.users ?? users).find((u) => u.personCedula === c.cedula)
  expect(Math.abs(new Date(account.accessUntil).getTime() - until.getTime())).toBeLessThan(60_000)
  await expectHealthy(page, w)
})
