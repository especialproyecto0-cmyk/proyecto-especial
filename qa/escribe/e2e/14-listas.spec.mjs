import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, cedulaOf, enterAs, expectHealthy, getOk, upload } from '../lib.mjs'

// Listas largas de Organización: con más de una página (en el computador, de a 200).

const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')

test('[org-coord] En Coordinadores busca, ordena por columnas y pasa de página sin perder el orden', async ({ page }) => {
  // 205 coordinadores más, por Excel (como una carga de verdad)
  const group = (await getOk('/groups', 'admin'))[0].code
  const rows = Array.from({ length: 205 }, (_, i) => ({
    CEDULA: cedulaOf(90 + Math.floor(i / 100), i % 100),
    NOMBRES: 'COORD LISTA',
    APELLIDOS: `NUMERO ${String(i).padStart(3, '0')} ${RUN}`,
  }))
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Hoja1')
  const r = await upload('/coordinators/bulk-upload', 'admin', {
    name: 'coordinadores.xlsx',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }),
    fields: { groupCode: group },
  })
  expect(r.status, JSON.stringify(r.data)?.slice(0, 200)).toBeLessThan(300)
  const total = (await getOk('/coordinators', 'admin')).length
  expect(total).toBeGreaterThan(200)

  const w = await enterAs(page, 'admin')
  await page.goto('/#/organizacion/coordinadores')
  await settle(page, 1000)
  const table = page.locator('table').first()
  const cedulas = () =>
    table.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => tr.querySelectorAll('td')[1]?.textContent?.trim() ?? ''))

  // Buscar: encuentra al que se busca
  const search = page.getByPlaceholder('Buscar por nombre o cédula...')
  await search.fill(rows[17].CEDULA)
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table.getByText(rows[17].CEDULA)).toBeVisible()
  await search.fill('')

  // Ordenar por cédula (▲ y ▼) y pasar de página: el orden sigue
  await table.locator('th', { hasText: 'Cédula' }).click()
  await expect(table.locator('th', { hasText: 'Cédula' })).toContainText('▲')
  const firstPage = await cedulas()
  expect(firstPage.length).toBe(200)
  await page.getByRole('button', { name: /^Ver más \(\d+ restantes\)$/ }).click()
  const both = await cedulas()
  expect(both.length).toBe(Math.min(total, 400))
  expect(both.slice(0, 200)).toEqual(firstPage)
  const asc = [...both].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
  expect(both, 'el orden se mantiene al pasar de página').toEqual(asc)
  await table.locator('th', { hasText: 'Cédula' }).click()
  await expect(table.locator('th', { hasText: 'Cédula' })).toContainText('▼')
  const desc = await cedulas()
  expect(desc, 'de mayor a menor').toEqual([...desc].sort((a, b) => b.localeCompare(a, 'es', { numeric: true })))
  await expectHealthy(page, w)
})
