import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, cedulaOf, enterAs, expectHealthy, loginAs, makeCoordinator, makeLeader, ok, shot } from '../lib.mjs'

// La actividad de un coordinador en el celular: «Historial» en tarjetas (con buscar) y «Descargar».
// Un coordinador nuevo, con dos afiliados digitados por él.

test('[car-historial] En el celular: el historial del coordinador en tarjetas, con buscar, y «Descargar»', async ({ page }) => {
  const c = await makeCoordinator(42, 1, { firstName: 'COORD HISTORIAL' })
  const [account] = await ok('POST', '/users/bulk-generate', 'admin', { candidates: [{ personCedula: c.cedula, role: 'coordinator' }] })
  const cLogin = await loginAs(account.username, account.password)
  await ok('PATCH', '/coordinator-access/settings', 'admin', { photoRequired: false })
  const until = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
  await ok('PATCH', '/coordinator-access', 'admin', { cedulas: [c.cedula], set: { digitEnabled: true, digitUntil: until } })
  const leader = await makeLeader(42, 2, c.cedula)
  const people = [1, 2].map((n) => ({ cedula: cedulaOf(42, 10 + n), firstName: `HISTORIAL ${n}`, lastName: `QA ${RUN}` }))
  for (const p of people) {
    const r = await request('POST', '/coordinator-digit/affiliates', { token: cLogin.body.access_token, body: { leaderCedula: leader.cedula, ...p } })
    expect(r.status, JSON.stringify(r.data)?.slice(0, 200)).toBeLessThan(300)
  }

  const w = await enterAs(page, 'admin')
  await page.goto('/#/digitadores')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Coordinadores', exact: true }).click()
  await settle(page, 800)
  await page
    .getByRole('button', { name: new RegExp(`^Ver la actividad de ${c.firstName} ${c.lastName}`, 'i') })
    .filter({ visible: true })
    .first()
    .click()
  const sheet = page.getByRole('dialog', { name: /^Actividad de / })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('tab', { name: 'Historial' }).click()
  const cards = sheet.getByRole('list', { name: 'Lo que hizo' })
  await expect(cards.getByRole('listitem')).toHaveCount(2)
  await expect(cards.getByText('Por verificar').first()).toBeVisible()
  await sheet.getByLabel('Buscar').fill(people[0].cedula)
  await expect(cards.getByRole('listitem')).toHaveCount(1)
  await expect(cards).toContainText(people[0].cedula)
  await shot(page, 'p28-celular-historial')
  // «Descargar» abre la ventana con las fechas y los dos formatos
  await sheet.getByRole('button', { name: '⬇ Descargar' }).click()
  const box = page.getByRole('dialog', { name: /^Descargar la actividad de / })
  await expect(box.getByText('Excel', { exact: true })).toBeVisible()
  await expect(box.getByText('PDF', { exact: true })).toBeVisible()
  await shot(page, 'p28-celular-descargar')
  await box.getByRole('button', { name: 'Cancelar' }).click()
  await expect(box).toBeHidden()
  await expectHealthy(page, w)
})
