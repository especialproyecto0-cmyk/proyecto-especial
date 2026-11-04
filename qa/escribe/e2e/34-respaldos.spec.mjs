import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import {
  PRIVATE,
  RUN,
  enterAs,
  expectHealthy,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  saved,
  sqlCopy,
} from '../lib.mjs'

// Super Admin › Respaldos: restaurar en una campaña de prueba el respaldo que se guardó antes de
// BORRAR TODO. Vuelve lo de ese momento y se pierde lo que se hizo después. Campaña nueva en la copia.

test.use(PRIVATE)

const F = 34

test('[sup-restaurar] Restaura un respaldo en una campaña de prueba: vuelven los datos de ese momento', async ({ page }) => {
  const R = await makeCampaign('QA RESTAURAR')
  await ok('POST', '/groups', R.admin, { code: `R${RUN}`, name: `GRUPO RESTAURAR ${RUN}` })
  const c = await makeCoordinator(F, 1, { as: R.admin })
  const l = await makeLeader(F, 2, c.cedula, { as: R.admin })
  const a = [await makeAffiliate(F, 3, l.cedula, { as: R.admin }), await makeAffiliate(F, 4, l.cedula, { as: R.admin })]
  const count = (table) => Number(sqlCopy(`select count(*) from campaign_${R.id}.${table}`))
  const before = { coordinators: count('coordinators'), leaders: count('leaders'), affiliates: count('affiliates') }

  // BORRAR TODO guarda el respaldo de antes; después se carga algo nuevo (que se va a perder)
  await ok('DELETE', '/system/wipe-all', R.admin, { specialCode: R.code })
  expect(count('affiliates'), 'quedó vacía').toBe(0)
  await ok('POST', '/groups', R.admin, { code: `N${RUN}`, name: `GRUPO NUEVO ${RUN}` })
  const later = await makeCoordinator(F, 9, { as: R.admin, groupCode: `N${RUN}`, firstName: 'DESPUES DEL RESPALDO' })

  // Respaldos: el de esa campaña, «Restaurar…»
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Respaldos' }).click()
  const list = page.getByRole('region', { name: 'Respaldos guardados' })
  // (el filtro por campaña sale cuando hay respaldos de varias)
  await expect(list.locator('li').first()).toBeVisible()
  const pick = list.getByLabel('Campaña', { exact: true })
  if (await pick.isVisible()) await pick.selectOption(String(R.id))
  const rows = list.locator('li').filter({ hasText: 'Borrar TODO' }).filter({ hasText: R.name })
  await expect(rows).toHaveCount(1)
  await rows.getByRole('button', { name: /^Restaurar el respaldo / }).click()

  // 1. Qué traer: esta campaña, comparada con hoy
  const sheet = page.getByRole('dialog', { name: /^Restaurar el respaldo / })
  const box = sheet.getByRole('checkbox', { name: new RegExp(R.name) })
  await expect(box).toBeVisible()
  if (!(await box.isChecked())) await box.check()
  await sheet.getByRole('button', { name: 'Siguiente: confirmar' }).click()

  // 2. Confirmar escribiendo RESTAURAR
  const restore = sheet.getByRole('button', { name: 'Restaurar', exact: true })
  await expect(restore).toBeDisabled()
  await sheet.locator('#restore-confirm').fill('RESTAURAR')
  const done = saved(page, /\/platform\/backups\/[^/]+\/restore$/)
  await restore.click()
  expect((await done).status()).toBeLessThan(300)
  await expect(sheet.getByText('✅ Listo: quedó restaurado')).toBeVisible({ timeout: 120_000 })
  await expect(sheet.getByText(new RegExp(`${R.name}: [\\d.]+ filas`))).toBeVisible()

  // Volvió lo de ese momento y se fue lo de después
  expect({ coordinators: count('coordinators'), leaders: count('leaders'), affiliates: count('affiliates') }).toEqual(before)
  for (const p of [c, l, ...a])
    expect(Number(sqlCopy(`select count(*) from campaign_${R.id}.persons where cedula = '${p.cedula}'`)), p.cedula).toBe(1)
  expect(
    Number(sqlCopy(`select count(*) from campaign_${R.id}.coordinators where "personCedula" = '${later.cedula}'`)),
    'lo de después del respaldo ya no está',
  ).toBe(0)
  await expectHealthy(page, w)
})
