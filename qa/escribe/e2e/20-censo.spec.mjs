import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { request, session } from '../../lib/api.mjs'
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
  // Termina sin trabarse: el conteo de la base llega al del archivo. Exacto: mientras importa, el
  // avance («… 0 de 20 registros.») y el conteo de antes (ej. «520 registros») también lo traen.
  await expect(page.getByText(`${total.toLocaleString('es-CO')} registros`, { exact: true })).toBeVisible({ timeout: 120_000 })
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
  await expect(ap.getByText(`${total.toLocaleString('es-CO')} registros`, { exact: true })).toBeVisible()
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

// n.º 61: «Cruzar» con 287 mil afiliados dejaba el servidor sin atender a nadie casi un minuto, y dos a la vez lo repetían
test('[cen-uno] Dos «Cruzar» a la vez en la misma campaña: uno cruza y el otro dice que ya se está cruzando', async () => {
  test.skip(!shared.leader, 'necesita el censo de [cen-subir]')
  const both = await Promise.all([1, 2].map(() => request('POST', '/census/cross', { role: 'admin' })))
  const statuses = both.map((r) => r.status).sort()
  expect(statuses[0], 'uno cruza').toBeLessThan(300)
  expect(statuses[1], 'el otro no').toBe(409)
  expect(both.find((r) => r.status === 409).data.message).toBe(
    'Ya se está cruzando el censo de esta campaña. Espera a que termine y vuelve a mirar el resultado.',
  )
  const again = await request('POST', '/census/cross', { role: 'admin' })
  expect(again.status, 'al terminar, se puede cruzar otra vez').toBeLessThan(300)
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

// Punto 67 (ADR 0018): el Super Admin le quita el cruce con el censo a una campaña y se lo devuelve.
// Al final la campaña queda otra vez con el censo y cruzada, como la dejó [cen-cruzar].
async function toCensus(page) {
  await page.goto('/')
  await settle(page, 800)
  await page
    .getByRole('button', { name: 'Censo nacional' })
    .or(page.getByRole('tab', { name: 'Censo nacional' }))
    .first()
    .click()
  await settle(page)
}

test('[cen-quitar] El Super Admin le quita el censo a una campaña: sus afiliados quedan sin puesto', async ({ page }) => {
  test.skip(!shared.leader, 'necesita el censo de [cen-subir]')
  const name = (await session('admin')).user.campaign.name
  expect(await crossOf(shared.leader, shared.inCenso.cedula), 'antes, cruzado').toBe('found')
  // Cómo estaban (el de afuera ya puede estar «en censo» por el registro a mano de [cen-mano])
  shared.beforeOff = { outside: await crossOf(shared.leader, shared.outside.cedula) }
  const w = await enterAs(page, 'superadmin')
  await toCensus(page)
  await page.getByRole('button', { name: `Quitarle el censo a ${name}` }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(`¿Quitarle el censo a ${name}?`)).toBeVisible()
  await expect(dialog.getByText('El Admin deja de ver «Censo electoral».')).toBeVisible()
  await dialog.getByRole('button', { name: 'Quitarle el censo' }).click()
  await expect(dialog.getByText(/ya no tiene censo/)).toBeVisible({ timeout: 60_000 })
  await dialog.getByRole('button', { name: 'Entendido' }).click()
  await expect(page.getByRole('button', { name: `Devolverle el censo a ${name}` })).toBeVisible()
  await expect(page.getByRole('button', { name: `Quitarle el censo a ${name}` })).toHaveCount(0)
  expect(await crossOf(shared.leader, shared.inCenso.cedula), 'después, sin cruzar').toBe('not_crossed')
  expect(await crossOf(shared.leader, shared.outside.cedula), 'el no encontrado también').toBe('not_crossed')
  await expectHealthy(page, w)
})

test('[cen-sin] La campaña sin censo: el Admin no lo ve ni cruza, y lo que usa el puesto lo dice', async ({ page }) => {
  test.skip(!shared.leader, 'necesita [cen-quitar]')
  const w = await enterAs(page, 'admin')
  await page.goto('/#/inicio')
  await expect(page.getByText('Esta campaña no tiene el cruce con el censo').first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Censo electoral' })).toHaveCount(0)
  await page.goto('/#/mapa')
  await expect(page.getByText(/por eso el mapa no muestra puestos ni cobertura/)).toBeVisible()
  await page.goto('/#/informes?informe=distribucion-por-puesto')
  await expect(page.getByText(/este informe no tiene datos/)).toBeVisible()
  await page.goto('/#/transporte/distancia')
  await expect(page.getByText(/no se puede medir la distancia/)).toBeVisible()
  const cross = await request('POST', '/census/cross', { role: 'admin' })
  expect(cross.status, 'el servidor tampoco la deja cruzar').toBe(403)
  expect(await crossOf(shared.leader, shared.inCenso.cedula)).toBe('not_crossed')
  await expectHealthy(page, w)
})

test('[cen-devolver] El Super Admin le devuelve el censo: se cruza de una vez', async ({ page }) => {
  test.skip(!shared.leader, 'necesita [cen-quitar]')
  const name = (await session('admin')).user.campaign.name
  const w = await enterAs(page, 'superadmin')
  await toCensus(page)
  await page.getByRole('button', { name: `Devolverle el censo a ${name}` }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(`¿Devolverle el censo a ${name}?`)).toBeVisible()
  await dialog.getByRole('button', { name: 'Devolverle el censo y cruzar' }).click()
  await expect(dialog.getByText(`Listo: ${name} tiene el censo otra vez`)).toBeVisible({ timeout: 60_000 })
  await expect(dialog.getByText('en censo')).toBeVisible()
  await dialog.getByRole('button', { name: 'Entendido' }).click()
  await expect(page.getByRole('button', { name: `Quitarle el censo a ${name}` })).toBeVisible()
  expect(await crossOf(shared.leader, shared.inCenso.cedula), 'cruzado otra vez').toBe('found')
  expect(await crossOf(shared.leader, shared.outside.cedula), 'el de afuera, como estaba').toBe(shared.beforeOff.outside)
  expect((await request('GET', '/census/status', { role: 'admin' })).status, 'el Admin vuelve a ver su censo').toBe(200)
  await expectHealthy(page, w)
})
