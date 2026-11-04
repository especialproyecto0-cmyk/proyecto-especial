import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, cedulaOf, enterAs, expectHealthy, getOk } from '../lib.mjs'

// Cargas › Por Excel: coordinadores, líderes (los dos modos) y afiliados (con jerarquía y eligiendo
// el líder), un archivo equivocado y el bloqueo mientras sube. Los Excel se arman aquí mismo con la
// librería que usa la app.

const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')
function excel(rows, name = 'carga.xlsx') {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Hoja1')
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }),
  }
}
const ced = (n) => cedulaOf(13, n)
const card = (page, title) =>
  page
    .locator('div.bg-white.rounded-lg.shadow')
    .filter({ has: page.getByText(title, { exact: true }) })
    .first()
const selectAfter = (scope, label) => scope.locator(`label:text-is("${label}") + select`)

// Sube el Excel en una tarjeta y espera el resultado: «N de N cargados», «N nuevos»
async function uploadIn(scope, file, rows) {
  await scope.locator('input[type=file]').setInputFiles(file)
  await expect(scope.getByText(`✓ Formato correcto — ${rows} fila${rows === 1 ? '' : 's'} detectada${rows === 1 ? '' : 's'}`)).toBeVisible()
  await scope.getByRole('button', { name: 'Subir', exact: true }).click()
  await expect(scope.getByText(`${rows} de ${rows} cargados`)).toBeVisible({ timeout: 60_000 })
  await expect(scope.getByText(`${rows} nuevos`)).toBeVisible()
}

const COORDS = [1, 2].map((n) => ({
  CEDULA: ced(n),
  NOMBRES: 'COORD EXCEL',
  APELLIDOS: `NUMERO ${n} ${RUN}`,
  TELCELU: `30012${RUN.slice(-3)}0${n}`,
}))
const LEADERS_FIXED = [3, 4, 5].map((n) => ({ CEDULA: ced(n), NOMBRES: 'LIDER EXCEL', APELLIDOS: `NUMERO ${n} ${RUN}` }))
const LEADERS_MIXED = [6, 7].map((n, i) => ({
  COORDINA: COORDS[i].CEDULA,
  CEDULA: ced(n),
  NOMBRES: 'LIDER MIXTO',
  APELLIDOS: `NUMERO ${n} ${RUN}`,
}))
const AFF_TREE = [8, 9, 10].map((n) => ({ LIDER: ced(6), CEDULA: ced(n), NOMBRES: 'AFILIADO EXCEL', APELLIDOS: `NUMERO ${n} ${RUN}` }))
const AFF_PICKED = [11, 12].map((n) => ({ CEDULA: ced(n), NOMBRES: 'AFILIADO ELEGIDO', APELLIDOS: `NUMERO ${n} ${RUN}` }))

test.describe.configure({ mode: 'serial' })

test('[car-coord] Carga un Excel de coordinadores con su grupo', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  const group = (await getOk('/groups', 'admin'))[0]
  await page.goto('/#/cargas/excel')
  await settle(page)
  const c = card(page, 'Cargar Coordinadores')
  await selectAfter(c, 'Grupo *').selectOption(group.code)
  await uploadIn(c, excel(COORDS), COORDS.length)
  const coordinators = await getOk('/coordinators', 'admin')
  for (const row of COORDS) expect(coordinators.find((x) => x.personCedula === row.CEDULA)?.groupCode, row.CEDULA).toBe(group.code)
  await expectHealthy(page, w)
})

test('[car-lid] Carga un Excel de líderes con su coordinador (uno para todos, y el Excel con varios)', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/cargas/excel')
  await settle(page)
  const c = card(page, 'Cargar Líderes')
  await selectAfter(c, 'Coordinador *').selectOption(COORDS[0].CEDULA)
  await uploadIn(c, excel(LEADERS_FIXED), LEADERS_FIXED.length)
  await c.getByText('El Excel trae el Coordinador de cada uno (varios en el mismo archivo)').click()
  await uploadIn(c, excel(LEADERS_MIXED), LEADERS_MIXED.length)
  const leaders = await getOk('/leaders', 'admin')
  const coordinatorOf = (cedula) => leaders.find((l) => l.personCedula === cedula)?.coordinatorCedula
  for (const row of LEADERS_FIXED) expect(coordinatorOf(row.CEDULA), row.CEDULA).toBe(COORDS[0].CEDULA)
  for (const row of LEADERS_MIXED) expect(coordinatorOf(row.CEDULA), row.CEDULA).toBe(row.COORDINA)
  await expectHealthy(page, w)
})

test('[car-afil] Carga un Excel de afiliados, con y sin columna de líder', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/cargas/excel')
  await settle(page)
  await uploadIn(card(page, 'Cargar Afiliados — con jerarquía en el Excel'), excel(AFF_TREE), AFF_TREE.length)
  const c = card(page, 'Cargar Afiliados — eligiendo el Líder')
  await selectAfter(c, 'Coordinador').selectOption(COORDS[0].CEDULA)
  await selectAfter(c, 'Líder').selectOption(LEADERS_FIXED[0].CEDULA)
  await uploadIn(c, excel(AFF_PICKED), AFF_PICKED.length)
  const tree = await getOk(`/affiliates/by-leader/${ced(6)}`, 'admin')
  const picked = await getOk(`/affiliates/by-leader/${LEADERS_FIXED[0].CEDULA}`, 'admin')
  for (const row of AFF_TREE)
    expect(
      tree.some((a) => a.personCedula === row.CEDULA),
      row.CEDULA,
    ).toBe(true)
  for (const row of AFF_PICKED)
    expect(
      picked.some((a) => a.personCedula === row.CEDULA),
      row.CEDULA,
    ).toBe(true)
  await expectHealthy(page, w)
})

test('[car-malo] Carga un archivo equivocado: otras columnas, vacío o que no es un Excel', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/cargas/excel')
  await settle(page)
  const c = card(page, 'Cargar Afiliados — con jerarquía en el Excel')
  const input = c.locator('input[type=file]')
  const upload = c.getByRole('button', { name: 'Subir', exact: true })

  // Otras columnas: dice cuáles faltan y no deja subir
  await input.setInputFiles(excel([{ NOMBRE: 'ANA', TELEFONO: '3001234567' }], 'otro.xlsx'))
  await expect(c.getByText(/⚠ Faltan columnas obligatorias: LIDER, CEDULA, NOMBRES, APELLIDOS/)).toBeVisible()
  await expect(upload).toBeDisabled()
  await c.getByRole('button', { name: 'Cancelar' }).click()

  // Vacío (solo los encabezados): tampoco deja subir
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['LIDER', 'CEDULA', 'NOMBRES', 'APELLIDOS']]), 'Hoja1')
  await input.setInputFiles({
    name: 'vacio.xlsx',
    mimeType: 'application/octet-stream',
    buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }),
  })
  await expect(upload).toBeDisabled()
  await c.getByRole('button', { name: 'Cancelar' }).click()

  // Un archivo que no es un Excel: o no se puede leer, o no trae las columnas; nunca deja subir
  await input.setInputFiles({ name: 'foto.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('esto no es un excel') })
  await expect(
    c
      .getByRole('alert')
      .or(c.getByText(/⚠ Faltan columnas obligatorias/))
      .first(),
  ).toBeVisible()
  await expect(upload).toBeDisabled()
  await expectHealthy(page, w)
})

test('[car-bloqueo] Mientras sube un Excel, la pantalla queda bloqueada y no deja navegar', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  // La carga se demora a propósito unos segundos, como una grande
  await page.route('**/affiliates/bulk-upload', async (route) => {
    await new Promise((r) => setTimeout(r, 4000))
    await route.continue()
  })
  await page.goto('/#/cargas/excel')
  await settle(page)
  const menu = page.getByRole('button', { name: /^Informes$/ }).first()
  await expect(menu).toBeVisible()
  const c = card(page, 'Cargar Afiliados — con jerarquía en el Excel')
  const rows = [{ LIDER: ced(6), CEDULA: ced(13), NOMBRES: 'AFILIADO BLOQUEO', APELLIDOS: `PRUEBA ${RUN}` }]
  await c.locator('input[type=file]').setInputFiles(excel(rows))
  await c.getByRole('button', { name: 'Subir', exact: true }).click()
  await expect(page.getByText(/Subiendo 1 registro\.\.\. esto puede tardar/)).toBeVisible()
  // El menú queda tapado: no se puede tocar mientras sube
  const blocked = await menu
    .click({ trial: true, timeout: 1500 })
    .then(() => false)
    .catch(() => true)
  expect(blocked, 'el menú se puede tocar mientras sube').toBe(true)
  expect(page.url()).toContain('#/cargas/excel')
  await expect(c.getByText('1 de 1 cargados')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/Subiendo 1 registro/)).toBeHidden()
  await expectHealthy(page, w)
})

test('[car-export] En Exportar descarga Coordinadores, Líderes, Afiliados y Todo junto', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/cargas/exportar')
  await settle(page)
  const dialog = page.getByRole('dialog', { name: 'Vista previa' })
  async function download(open) {
    await open.click()
    const button = dialog.getByRole('button', { name: 'Descargar Excel' }).last()
    await expect(button).toBeEnabled({ timeout: 90_000 })
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
    const book = XLSX.read(
      await file.createReadStream().then(
        (st) =>
          new Promise((ok) => {
            const parts = []
            st.on('data', (d) => parts.push(d))
            st.on('end', () => ok(Buffer.concat(parts)))
          }),
      ),
    )
    await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
    return book
  }
  const cedulas = (book, sheet) => JSON.stringify(XLSX.utils.sheet_to_json(book.Sheets[sheet], { header: 1 }))
  const each = page.getByRole('button', { name: 'Ver Excel' })
  // Lo que se cargó en las pruebas de arriba sale en cada archivo
  expect(cedulas(await download(each.nth(0)), 'Coordinadores')).toContain(COORDS[0].CEDULA)
  expect(cedulas(await download(each.nth(1)), 'Lideres')).toContain(LEADERS_FIXED[0].CEDULA)
  expect(cedulas(await download(each.nth(2)), 'Afiliados')).toContain(AFF_TREE[0].CEDULA)
  const all = await download(page.getByRole('button', { name: 'Ver todo (3 hojas)' }))
  expect(all.SheetNames).toEqual(['Coordinadores', 'Lideres', 'Afiliados'])
  expect(cedulas(all, 'Afiliados')).toContain(AFF_PICKED[0].CEDULA)
  await expectHealthy(page, w)
})
