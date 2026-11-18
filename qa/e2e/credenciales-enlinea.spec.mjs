import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { session } from '../lib/api.mjs'
import { enterAs, settle, expectHealthy } from './lib.mjs'

// Credenciales › Usuarios con acceso (docs/contexto.md, punto 50): «N en línea ahora» dice lo mismo
// que el botón «● En línea» (antes contaba a todos los que alguna vez entraron), y la fila de quien
// mira dice «Tú». Solo se mira: nada se guarda.

const number = (text) => Number((text.match(/(\d[\d.]*)/) ?? [])[1]?.replace(/\./g, '') ?? NaN)

test('[cre-enlinea] Credenciales: «en línea ahora» cuadra con el botón «En línea» y la fila propia dice «Tú»', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const w = await enterAs(page, 'admin')
  await page.goto('/#/credenciales')
  await settle(page, 1200)
  const chip = page.getByRole('group', { name: 'Estado de la cuenta' }).getByRole('button', { name: /En línea/ })
  const link = page.getByRole('button', { name: /en línea ahora/ })
  await expect(link).toBeVisible()
  const fromChip = number(await chip.innerText())
  const fromLink = number(await link.innerText())
  expect(Number.isFinite(fromChip), 'el botón dice un número').toBe(true)
  expect(fromLink, '«en línea ahora» = el botón «En línea»').toBe(fromChip)
  // Quien mira (el Admin de la QA) sale con «Tú» en su fila, una sola vez
  const me = (await session('admin')).user.username
  await page.getByPlaceholder('Buscar por nombre, cédula o usuario...').fill(me)
  await settle(page, 400)
  await expect(page.getByText('Tú', { exact: true }).filter({ visible: true })).toHaveCount(1)
  await expectHealthy(page, w)
})
