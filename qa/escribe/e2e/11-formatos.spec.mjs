import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { RUN, enterAs, expectHealthy, getOk } from '../lib.mjs'

// Formatos guardados de Informes: guardar uno, un nombre repetido y borrar (el Supervisor borra los
// suyos, no los del Admin).

const ADMIN_FORMAT = `FORMATO ADMIN ${RUN}`
const SUP_FORMAT = `FORMATO SUPERVISOR ${RUN}`

async function saveFormat(page, name) {
  await page.getByRole('button', { name: '★ Guardar formato' }).click()
  await page.getByLabel('Nombre del formato').fill(name)
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
}

test.describe.configure({ mode: 'serial' })

test('[fmt-guardar] [fmt-repetido] El Admin guarda un formato y no lo deja repetir el nombre', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/informes?informe=directorio')
  await settle(page, 800)
  await saveFormat(page, ADMIN_FORMAT)
  await expect(page.getByText(`Guardado: «${ADMIN_FORMAT}». Ya le sale a todo el equipo en Formatos.`)).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(ADMIN_FORMAT) }).first()).toBeVisible()
  // El mismo nombre otra vez: no lo deja y dice por qué
  await saveFormat(page, ADMIN_FORMAT)
  await expect(page.getByText(`Ya existe un formato llamado "${ADMIN_FORMAT}"`)).toBeVisible()
  const formats = await getOk('/report-formats', 'admin')
  expect((formats.formats ?? formats).filter((f) => f.name === ADMIN_FORMAT).length).toBe(1)
  await expectHealthy(page, w, { allowRejected: [/POST \/report-formats$/] })
})

test('[fmt-borrar] El Supervisor ve el del Admin sin ✕, guarda el suyo y lo borra', async ({ page }) => {
  const w = await enterAs(page, 'supervisor')
  await page.goto('/#/informes?informe=directorio')
  await settle(page, 800)
  // El del Admin le sale a todo el equipo, pero el Supervisor no lo puede borrar
  await expect(page.getByRole('button', { name: new RegExp(ADMIN_FORMAT) }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: `Borrar el formato ${ADMIN_FORMAT}` })).toHaveCount(0)
  await saveFormat(page, SUP_FORMAT)
  await expect(page.getByText(`Guardado: «${SUP_FORMAT}».`, { exact: false })).toBeVisible()
  await page.getByRole('button', { name: `Borrar el formato ${SUP_FORMAT}` }).click()
  const dialog = page.getByRole('dialog', { name: `¿Borrar el formato «${SUP_FORMAT}»?` })
  await dialog.getByRole('button', { name: 'Borrar', exact: true }).click()
  await expect(page.getByRole('button', { name: `Borrar el formato ${SUP_FORMAT}` })).toHaveCount(0)
  const formats = await getOk('/report-formats', 'admin')
  expect((formats.formats ?? formats).some((f) => f.name === SUP_FORMAT)).toBe(false)
  await expectHealthy(page, w)
})
