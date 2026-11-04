import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { RUN, enterAs, expectHealthy, getOk, saved } from '../lib.mjs'

// Organización: grupos, ficha (editar y transferir) y buscar, cambiando datos de verdad en la copia.

test('[org-grupos-crear] Crea, edita y elimina un grupo de prueba', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  const code = `QA${RUN}`
  const name = `GRUPO QA ${RUN}`

  // Cargas › Manual › Grupo
  await page.goto('/#/cargas/manual')
  await settle(page)
  await page.getByLabel('Código *').fill(code)
  await page.getByLabel('Nombre *').fill(name)
  const created = saved(page, /\/groups$/)
  await page.getByRole('button', { name: 'Crear Grupo' }).click()
  expect((await created).status()).toBeLessThan(300)
  await expect(page.getByText(`Grupo "${name}" creado`)).toBeVisible()

  // Organización › Grupos: lo busca, le cambia el nombre y lo elimina
  await page.goto('/#/organizacion/grupos')
  await settle(page)
  await page.getByPlaceholder('Buscar grupo...').fill(code)
  await page.getByRole('cell', { name: code, exact: true }).click()
  const modal = page.getByText(`Código: ${code}`).locator('xpath=ancestor::div[contains(@class,"rounded")][1]/..')
  await modal.getByLabel('Nombre').fill(`${name} EDITADO`)
  const edited = saved(page, new RegExp(`/groups/${code}$`), 'PATCH')
  await modal.getByRole('button', { name: 'Guardar cambios' }).click()
  expect((await edited).status()).toBeLessThan(300)
  await expect(page.getByRole('cell', { name: `${name} EDITADO`, exact: true })).toBeVisible()
  expect((await getOk(`/groups/${code}`, 'admin')).name).toBe(`${name} EDITADO`)

  await page.getByRole('cell', { name: code, exact: true }).click()
  await page.getByRole('button', { name: 'Eliminar' }).click()
  const removed = saved(page, new RegExp(`/groups/${code}$`), 'DELETE')
  await page.getByRole('button', { name: 'Sí, eliminar' }).click()
  expect((await removed).status()).toBeLessThan(300)
  await expect(page.getByRole('cell', { name: code, exact: true })).toBeHidden()
  expect((await getOk('/groups', 'admin')).some((g) => g.code === code)).toBe(false)
  await expectHealthy(page, w)
})
