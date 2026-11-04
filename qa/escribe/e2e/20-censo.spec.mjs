import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { enterAs, expectHealthy, getOk, makeAffiliate, saved } from '../lib.mjs'

// El censo (en la copia: es uno solo para todas las campañas): el Super Admin sube censo.DBF y
// divipol.DBF y agrega registros a mano; el Admin ve lo cargado, cruza y compara una base externa.

const backend = createRequire(join(QA_DIR, '..', 'backend-eve', 'package.json'))
const { DBFFile } = backend('dbffile')
const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')
const xlsxFile = (rows, name) => ({
  name,
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  buffer: (() => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Hoja1')
    return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
  })(),
})

test.describe.configure({ mode: 'serial' })
const shared = {}

// Un censo chico: 2 puestos, los afiliados de prueba de este archivo y los del líder de prueba
async function censusFiles(cedulas) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-escribe-censo-'))
  const puestos = [1, 2].map((k) => ({
    DIVDEP: '08',
    DIVMUN: '001',
    DIVZON: '01',
    DIVPUE: String(k).padStart(2, '0'),
    DIVNOMDEP: 'ATLANTICO',
    DIVNOMMUN: 'BARRANQUILLA',
    DIVNOMPUE: `COLEGIO QA ${k}`,
    DIVDIRPUE: `CALLE ${k} # 1-1`,
    DIVNOMLOC: 'RIOMAR',
  }))
  const divipol = await DBFFile.create(join(dir, 'divipol.dbf'), [
    { name: 'DIVDEP', type: 'C', size: 2 },
    { name: 'DIVMUN', type: 'C', size: 3 },
    { name: 'DIVZON', type: 'C', size: 2 },
    { name: 'DIVPUE', type: 'C', size: 2 },
    { name: 'DIVNOMDEP', type: 'C', size: 30 },
    { name: 'DIVNOMMUN', type: 'C', size: 30 },
    { name: 'DIVNOMPUE', type: 'C', size: 60 },
    { name: 'DIVDIRPUE', type: 'C', size: 60 },
    { name: 'DIVNOMLOC', type: 'C', size: 30 },
  ])
  await divipol.appendRecords(puestos)
  const censo = await DBFFile.create(join(dir, 'censo.dbf'), [
    { name: 'CENCED', type: 'C', size: 15 },
    { name: 'CENDEP', type: 'C', size: 2 },
    { name: 'CENMUN', type: 'C', size: 3 },
    { name: 'CENZON', type: 'C', size: 2 },
    { name: 'CENPUE', type: 'C', size: 2 },
    { name: 'CENMESA', type: 'C', size: 4 },
  ])
  await censo.appendRecords(
    cedulas.map((c, i) => ({ CENCED: c, CENDEP: '08', CENMUN: '001', CENZON: '01', CENPUE: i % 2 ? '02' : '01', CENMESA: '1' })),
  )
  const read = (name) => ({ name, mimeType: 'application/octet-stream', buffer: readFileSync(join(dir, name)) })
  const files = { censo: read('censo.dbf'), divipol: read('divipol.dbf') }
  rmSync(dir, { recursive: true, force: true })
  return files
}
const crossOf = async (leader, cedula) =>
  (await getOk(`/affiliates/by-leader/${leader}`, 'admin')).find((a) => a.personCedula === cedula)?.crossStatus

test('[cen-subir] [cen-estado] El Super Admin sube censo.DBF y divipol.DBF; el Admin ve el censo cargado', async ({ page, browser }) => {
  const leader = (await session('leader')).user.personCedula
  const inCenso = await makeAffiliate(30, 1, leader)
  const outside = await makeAffiliate(30, 2, leader)
  const theirs = (await getOk(`/affiliates/by-leader/${leader}`, 'admin')).map((a) => a.personCedula).filter((c) => c !== outside.cedula)
  Object.assign(shared, { leader, inCenso, outside })
  const files = await censusFiles([...new Set([...theirs, inCenso.cedula])])
  const total = new Set([...theirs, inCenso.cedula]).size

  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await page
    .getByRole('button', { name: 'Censo nacional' })
    .or(page.getByRole('tab', { name: 'Censo nacional' }))
    .first()
    .click()
  await settle(page)
  const inputs = page.locator('input[type=file][accept=".dbf"]')
  await inputs.nth(0).setInputFiles(files.censo)
  await inputs.nth(1).setInputFiles(files.divipol)
  await page.getByRole('button', { name: 'Subir archivo(s)' }).click()
  // Termina sin trabarse: el conteo de la base llega al del archivo
  await expect(page.getByText(`${total.toLocaleString('es-CO')} registros`)).toBeVisible({ timeout: 120_000 })
  const notice = page.getByRole('button', { name: /^(Entendido|Listo|Cerrar)$/ })
  if (await notice.count()) await notice.first().click()
  await expectHealthy(page, w)

  // El Admin ve qué censo está cargado
  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: page.url().split('/#')[0] })
  const ap = await admin.newPage()
  const aw = await enterAs(ap, 'admin')
  await ap.goto('/#/censo')
  await settle(ap, 800)
  await expect(ap.getByText('Archivos actuales')).toBeVisible()
  await expect(ap.getByText(`${total.toLocaleString('es-CO')} registros`)).toBeVisible()
  await expectHealthy(ap, aw)
  await admin.close()
})

test('[cen-cruzar] El Admin cruza los afiliados contra el censo', async ({ page }) => {
  test.skip(!shared.leader, 'necesita el censo de [cen-subir]')
  const w = await enterAs(page, 'admin')
  await page.goto('/#/censo')
  await settle(page, 800)
  const done = saved(page, /\/census\/cross$/)
  await page.getByRole('button', { name: 'Cruzar Censo' }).click()
  expect((await done).status()).toBeLessThan(300)
  await settle(page)
  expect(await crossOf(shared.leader, shared.inCenso.cedula), 'el que está en el censo').toBe('found')
  expect(await crossOf(shared.leader, shared.outside.cedula), 'el que no está').toBe('not_found')
  await expectHealthy(page, w)
})

test('[cen-mano] El Super Admin agrega un registro a mano al censo y se aplica al cruzar', async ({ page, browser }) => {
  test.skip(!shared.leader, 'necesita el censo de [cen-subir]')
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await page
    .getByRole('button', { name: 'Censo nacional' })
    .or(page.getByRole('tab', { name: 'Censo nacional' }))
    .first()
    .click()
  await settle(page)
  const row = {
    CEDULA: shared.outside.cedula,
    DEPARTAMENTO: 'ATLANTICO',
    MUNICIPIO: 'BARRANQUILLA',
    PUESTO: 'COLEGIO QA 1',
    DIRECCION: 'CALLE 1 # 1-1',
    MESA: '2',
  }
  await page
    .locator('input[type=file][accept=".xlsx,.xls"]')
    .last()
    .setInputFiles(xlsxFile([row], 'extra.xlsx'))
  await page.getByRole('button', { name: 'Subir registros' }).click()
  await expect(page.getByText(/Guardados:\s*1/)).toBeVisible({ timeout: 60_000 })
  await expectHealthy(page, w)

  // Al cruzar otra vez, el que no estaba ya sale en el censo
  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: page.url().split('/#')[0] })
  const ap = await admin.newPage()
  const aw = await enterAs(ap, 'admin')
  await ap.goto('/#/censo')
  await settle(ap, 800)
  const done = saved(ap, /\/census\/cross$/)
  await ap.getByRole('button', { name: 'Cruzar Censo' }).click()
  expect((await done).status()).toBeLessThan(300)
  expect(await crossOf(shared.leader, shared.outside.cedula)).toBe('found')
  await expectHealthy(ap, aw)
  await admin.close()
})

test('[ext-subir] Compara una base externa: cuántas coinciden con afiliados y cuántas no', async ({ page }) => {
  const leader = (await session('leader')).user.personCedula
  const mine = (await getOk(`/affiliates/by-leader/${leader}`, 'admin')).slice(0, 3).map((a) => a.personCedula)
  const strangers = ['1000000001', '1000000002']
  const w = await enterAs(page, 'admin')
  await page.goto('/#/comparar')
  await settle(page, 800)
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(
      xlsxFile(
        [...mine, ...strangers].map((c) => ({ CEDULA: c })),
        'externa.xlsx',
      ),
    )
  await page.getByRole('button', { name: 'Comparar', exact: true }).click()
  const box = (label) => page.getByText(label, { exact: true }).locator('xpath=..')
  await expect(box('Cédulas en la lista')).toContainText(String(mine.length + strangers.length))
  await expect(box('Coinciden con un afiliado')).toContainText(String(mine.length))
  await expect(box('No coinciden')).toContainText(String(strangers.length))
  await expectHealthy(page, w)
})
