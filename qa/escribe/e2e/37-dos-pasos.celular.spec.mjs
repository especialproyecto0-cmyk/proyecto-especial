import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { PRIVATE, RUN, expectHealthy, sqlCopy, watch } from '../lib.mjs'

// En el celular, activar la verificación en dos pasos también ofrece agregar EVE a la app desde el
// mismo celular («Agrégala desde aquí»). Con un Super Admin que existe solo en la copia.

test.use(PRIVATE)

const bcrypt = createRequire(join(QA_DIR, '..', 'backend-eve', 'package.json'))('bcrypt')

test('[sup-2fa-activar] En el celular: «Agrégala desde aquí» abre la app de autenticación con EVE', async ({ page }) => {
  const username = `qa.sa.celular.${RUN}`
  const password = `Qa-${randomBytes(9).toString('base64url')}`
  sqlCopy(
    `insert into public.platform_admins (username, "passwordHash", name) values ('${username}', '${await bcrypt.hash(password, 10)}', 'SUPER ADMIN DE PRUEBA')`,
  )
  const w = watch(page)
  await page.goto('/')
  await page.locator('#login-user').fill(username)
  await page.locator('#login-pass').fill(password)
  await page.locator('button[type=submit]').click()
  await expect(page.getByRole('heading', { name: 'Protege tu cuenta de Super Admin' })).toBeVisible()
  const add = page.getByRole('link', { name: '¿La app está en este celular? Agrégala desde aquí' })
  await expect(add).toBeVisible()
  expect(await add.getAttribute('href'), 'abre la app de autenticación').toMatch(/^otpauth:\/\/totp\//)
  await expect(page.getByRole('img', { name: 'Código QR para agregar EVE a la app de autenticación' })).toBeVisible()
  await expectHealthy(page, w)
})
