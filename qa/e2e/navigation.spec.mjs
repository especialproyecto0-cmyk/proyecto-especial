import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES, credentialFor } from '../lib/env.mjs'
import { getOk } from '../lib/api.mjs'
import { enterAs, watch, settle, expectHealthy } from './lib.mjs'

// Navegación general: el formulario de entrada, Atrás, recargar, el buscador
// de arriba, la ficha (con Imprimir ficha) y cerrar sesión.

test.describe('Navegación', () => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')

  test('[ent-login] el formulario de entrada: datos malos avisan; los buenos entran', async ({ page }) => {
    const w = watch(page)
    const cred = credentialFor('admin')
    await page.goto('/')
    await page.locator('input[type=text], input[name=username]').first().fill(cred.username)
    await page.locator('input[type=password]').fill(cred.password + 'x')
    // El ojo deja ver la contraseña y la vuelve a tapar
    const eye = page.getByRole('button', { name: 'Mostrar contraseña' })
    await eye.click()
    await expect(page.locator('#login-pass')).toHaveAttribute('type', 'text')
    await eye.click()
    await expect(page.locator('#login-pass')).toHaveAttribute('type', 'password')
    await page.locator('button[type=submit]').click()
    await expect(page.getByText(/incorrect/i).first()).toBeVisible()
    await page.locator('input[type=password]').fill(cred.password)
    await page.locator('button[type=submit]').click()
    await expect(page.getByRole('button', { name: 'Cerrar sesión' }).first()).toBeAttached()
    w.apiErrors.length = 0 // el 401 de la contraseña mala es lo esperado
    await settle(page)
    await expectHealthy(page, w)
  })

  test('[ent-atras] [ent-recargar] Atrás vuelve a la pantalla anterior y recargar deja la misma', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/inicio')
    await settle(page)
    await page.goto('/#/organizacion/lideres')
    await settle(page)
    await page.goto('/#/informes?informe=consolidado')
    await settle(page)
    await page.goBack()
    await settle(page)
    expect(page.url()).toContain('#/organizacion/lideres')
    await page.reload()
    await settle(page)
    expect(page.url()).toContain('#/organizacion/lideres')
    await expect(page.locator('[aria-current="page"]').first()).toHaveText(/Organización/)
    await expectHealthy(page, w)
  })

  test('[ent-buscar] [fic-datos] [fic-imprimir] el buscador abre la ficha y la ficha se imprime', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const leaders = await getOk('/leaders', 'admin')
    const leader = leaders.find((l) => l.coordinatorCedula)
    await page.goto('/#/inicio')
    await settle(page)
    const search = page.getByPlaceholder(/Buscar persona/).first()
    await search.fill(leader.personCedula)
    await settle(page, 1200)
    await search.press('Enter')
    await settle(page, 800)
    const print = page.getByRole('button', { name: /Imprimir ficha/ })
    await expect(print).toBeVisible()
    await expect(page.getByText(`CC ${leader.personCedula}`).first()).toBeVisible()
    await print.click()
    const dialog = page.getByRole('dialog', { name: 'Vista previa' })
    await expect(dialog).toBeVisible({ timeout: 60_000 })
    await expect(dialog.getByText(/carta vertical/i).first()).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Descargar PDF' }).last()).toBeEnabled({ timeout: 60_000 })
    // «Qué sale»: arranca con todo; sin la lista de afiliados, el PDF se vuelve a armar
    const parts = dialog.getByRole('button', { name: /^Qué sale: todo/ })
    await expect(parts).toBeVisible()
    await parts.click()
    await page.getByRole('dialog', { name: 'Qué sale en la ficha' }).getByLabel(/^Sus afiliados/).uncheck()
    await expect(dialog.getByRole('button', { name: /^Qué sale: \d+ de \d+/ })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Descargar PDF' }).last()).toBeEnabled({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
    await expectHealthy(page, w)
  })

  test('[fic-visor] el Visor ve la ficha sin el botón Editar', async ({ page }) => {
    test.skip(!CONFIGURED_ROLES.includes('viewer'), 'sin usuario Visor')
    const w = await enterAs(page, 'viewer')
    const leaders = await getOk('/leaders', 'admin')
    await page.goto(`/#/organizacion/lideres?ficha=${leaders[0].personCedula}`)
    await settle(page, 1000)
    await expect(page.getByRole('button', { name: /Imprimir ficha/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Editar/ })).toHaveCount(0)
    await expectHealthy(page, w)
  })

  test('[ent-salir] cerrar sesión vuelve a la entrada y no deja datos', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/inicio')
    await settle(page)
    // En el celular, "Salir" está en la barra de arriba; en el computador,
    // "Cerrar sesión" abajo del menú lateral
    const salir = page.getByRole('button', { name: 'Salir', exact: true })
    const logout = (await salir.isVisible()) ? salir : page.getByRole('button', { name: 'Cerrar sesión' }).first()
    const dialog = page.getByRole('dialog', { name: '¿Cerrar sesión?' })
    // Antes de salir pregunta; Cancelar deja todo como estaba
    await logout.click()
    await dialog.getByRole('button', { name: 'Cancelar' }).click()
    await expect(dialog).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('token'))).not.toBeNull()
    await logout.click()
    await dialog.getByRole('button', { name: 'Cerrar sesión' }).click()
    await expect(page.locator('input[type=password]')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull()
    // Recargar no devuelve la sesión
    await page.reload()
    await settle(page)
    await expect(page.locator('input[type=password]')).toBeVisible()
    await expectHealthy(page, w)
  })
})
