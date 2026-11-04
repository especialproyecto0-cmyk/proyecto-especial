import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, cedulaOf, enterWith, expectHealthy, makeCampaign, makeCoordinator, makeLeader, ok, sqlCopy } from '../lib.mjs'

// Campaña Edil: los afiliados que carga su Admin (aquí, por Excel) se cruzan solos contra el censo,
// sin pantalla de Censo. Campaña Edil nueva en la copia.

const F = 35
const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')
function excel(rows) {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Hoja1')
  return {
    name: 'afiliados-edil.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }),
  }
}

test('[edi-cruce] En una campaña Edil, los afiliados que se cargan se cruzan solos contra el censo', async ({ page }) => {
  const inCensus = sqlCopy('select cedula from public.census_records order by cedula limit 1')
  test.skip(!inCensus, 'el censo de la copia está vacío')
  const E = await makeCampaign('QA EDIL', { type: 'edil' })
  await ok('POST', '/groups', E.admin, { code: `E${RUN}`, name: `GRUPO EDIL ${RUN}` })
  const c = await makeCoordinator(F, 1, { as: E.admin })
  const l = await makeLeader(F, 2, c.cedula, { as: E.admin })
  const rows = [
    { CEDULA: inCensus, NOMBRES: 'EN EL CENSO', APELLIDOS: `EDIL ${RUN}` },
    { CEDULA: cedulaOf(F, 3), NOMBRES: 'SIN CENSO', APELLIDOS: `EDIL ${RUN}` },
  ]

  // El Admin de la Edil carga el Excel eligiendo el líder
  const w = await enterWith(page, E.admin.token, E.admin.user)
  await page.goto('/#/cargas/excel')
  await settle(page, 800)
  const card = page
    .locator('div.bg-white.rounded-lg.shadow')
    .filter({ has: page.getByText('Cargar Afiliados — eligiendo el Líder', { exact: true }) })
    .first()
  await card.locator('label:text-is("Coordinador") + select').selectOption(c.cedula)
  await card.locator('label:text-is("Líder") + select').selectOption(l.cedula)
  await card.locator('input[type=file]').setInputFiles(excel(rows))
  await expect(card.getByText('✓ Formato correcto — 2 filas detectadas')).toBeVisible()
  await card.getByRole('button', { name: 'Subir', exact: true }).click()
  await expect(card.getByText('2 de 2 cargados')).toBeVisible({ timeout: 60_000 })

  // Sin que nadie toque «Cruzar»: el del censo queda encontrado y el otro no
  const status = (cedula) => sqlCopy(`select "crossStatus" from campaign_${E.id}.affiliates where "personCedula" = '${cedula}'`)
  await expect.poll(() => status(inCensus), { message: 'el que está en el censo', timeout: 60_000 }).toBe('found')
  await expect.poll(() => status(cedulaOf(F, 3)), { message: 'el que no está', timeout: 60_000 }).toBe('not_found')
  // La Edil no tiene la pantalla de Censo
  await expect(page.getByRole('link', { name: /^Censo/ })).toHaveCount(0)
  await expectHealthy(page, w)
})
