import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { getOk } from '../lib/api.mjs'
import { enterAs, settle, expectHealthy } from './lib.mjs'

// Campo › Actividades (punto 64), solo mirando: el Admin, el Supervisor y el Visor la abren sin
// errores; solo el Admin crea y cierra. Si la campaña de prueba tiene alguna, se abre la primera con
// sus pestañas. Lo que escribe (crear, entregar, borrar) está en escribe/e2e/64 y 65.

const has = (role) => CONFIGURED_ROLES.includes(role)

for (const role of ['admin', 'supervisor', 'viewer']) {
  test.describe(`Actividades (${role})`, () => {
    test.skip(!has(role), `sin usuario ${role}`)

    test(`[act-permisos] [act-admin] ${role}: la lista y cómo va cada una, sin errores`, async ({ page }) => {
      const w = await enterAs(page, role)
      await page.goto('/#/actividades')
      await settle(page, 800)
      await expect(page.getByRole('heading', { name: 'Actividades' })).toBeVisible()
      await expect(page.getByRole('button', { name: '+ Nueva actividad' })).toHaveCount(role === 'admin' ? 1 : 0)
      const list = await getOk('/activities', role)
      if (list.length > 0) {
        await page.goto(`/#/actividades?actividad=${list[0].id}`)
        await settle(page, 800)
        await expect(page.getByRole('heading', { name: list[0].name })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Descargar Excel' })).toHaveCount(role === 'viewer' ? 0 : 1)
        await expect(page.getByRole('button', { name: /^(Cerrar actividad|Volver a abrir)$/ })).toHaveCount(role === 'admin' ? 1 : 0)
        for (const tab of ['Por quién entregó', 'Líderes y fotos', 'Por coordinador']) {
          await page.getByRole('tab', { name: tab }).click()
          await settle(page, 400)
        }
      }
      await expectHealthy(page, w)
    })
  })
}
