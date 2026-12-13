import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { titleCaseName } from '../../../frontend-eve/src/utils/homeSummary.js'
import { PRIVATE, enterWith, expectHealthy, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok } from '../lib.mjs'

// El historial de llamadas del Admin por páginas (docs/contexto.md, punto 58), en una campaña nueva
// solo para esta prueba: el servidor filtra, cuenta y pagina; el Excel sale del servidor con los
// filtros; «Borrar todas las filtradas» borra solo esas y, si ya no son las que se veían, no borra
// nada. Usa el código de seguridad de la campaña: sin capturas, ni videos, ni trazas.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 62
const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')
const C = {}
const p = {}
const howMany = (n) => `${n.toLocaleString('es-CO')} ${n === 1 ? 'llamada' : 'llamadas'}`
const call = (person, result, note) => ok('POST', '/calls', C.admin, { personCedula: person.cedula, result, note })

test.beforeAll(async () => {
  Object.assign(C, await makeCampaign('QA LLAMADAS'))
  await ok('POST', '/groups', C.admin, { code: `L${F}`, name: `GRUPO LLAMADAS ${F}` })
  p.coordA = await makeCoordinator(F, 1, { as: C.admin, firstName: 'COORD UNO' })
  p.coordB = await makeCoordinator(F, 2, { as: C.admin, firstName: 'COORD DOS' })
  p.leaderA = await makeLeader(F, 3, p.coordA.cedula, { as: C.admin })
  p.leaderB = await makeLeader(F, 4, p.coordB.cedula, { as: C.admin })
  p.a1 = await makeAffiliate(F, 10, p.leaderA.cedula, { as: C.admin, firstName: 'UNO' })
  p.a2 = await makeAffiliate(F, 11, p.leaderA.cedula, { as: C.admin, firstName: 'DOS' })
  p.a3 = await makeAffiliate(F, 12, p.leaderB.cedula, { as: C.admin, firstName: 'TRES' })
  p.a4 = await makeAffiliate(F, 13, p.leaderB.cedula, { as: C.admin, firstName: 'CUATRO' })
  // Una por una, para que el orden (las más nuevas primero) sea este al revés
  await call(p.a1, 'confirmado')
  await call(p.a2, 'no_contesta')
  await call(p.a3, 'confirmado')
  await call(p.a4, 'buzon', 'Nota QA llamadas')
})

test('[lla-paginas] el servidor pagina, filtra y cuenta', async () => {
  const first = await ok('GET', '/calls?limit=2', C.admin)
  expect(first.total).toBe(4)
  expect(first.rows.map((c) => c.personCedula), 'las más nuevas primero').toEqual([p.a4.cedula, p.a3.cedula])
  expect(first.rows[0]).toMatchObject({ result: 'buzon', note: 'Nota QA llamadas', leaderCedula: p.leaderB.cedula, coordinatorCedula: p.coordB.cedula })
  const next = await ok('GET', '/calls?limit=2&offset=2', C.admin)
  expect(next.rows.map((c) => c.personCedula)).toEqual([p.a2.cedula, p.a1.cedula])
  expect((await ok('GET', '/calls?result=confirmado', C.admin)).total).toBe(2)
  expect((await ok('GET', `/calls?coordinatorCedula=${p.coordA.cedula}`, C.admin)).total).toBe(2)
  expect((await ok('GET', `/calls?leaderCedula=${p.leaderB.cedula}&result=confirmado`, C.admin)).total).toBe(1)
  expect((await ok('GET', `/calls?search=${p.a2.cedula}`, C.admin)).rows.map((c) => c.personCedula)).toEqual([p.a2.cedula])
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
  expect((await ok('GET', `/calls?dateFrom=${today}&dateTo=${today}`, C.admin)).total, 'las de hoy (día de Colombia)').toBe(4)
  expect((await ok('GET', '/calls?dateTo=2020-01-01', C.admin)).total).toBe(0)
  const options = await ok('GET', '/calls/history-options', C.admin)
  expect(options.callers).toHaveLength(1)
  expect(options.coordinators.map((c) => c.cedula).sort()).toEqual([p.coordA.cedula, p.coordB.cedula].sort())
})

test('[lla-lista] [lla-excel] la pantalla filtra con el servidor y el Excel sale con el filtro', async ({ page }) => {
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/#/llamadas')
  await settle(page, 800)
  const counter = page.getByText(/^[\d.]+ llamadas?$/)
  await expect(counter).toHaveText(howMany(4))
  await page.getByLabel('Coordinador', { exact: true }).selectOption({ label: titleCaseName(`${p.coordB.firstName} ${p.coordB.lastName}`) })
  await expect(counter, 'las del coordinador').toHaveText(howMany(2))
  await page.getByLabel('Resultado', { exact: true }).selectOption({ label: 'Confirmado — sí apoya' })
  await expect(counter, 'coordinador y resultado').toHaveText(howMany(1))
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar Excel' }).click()])
  expect(download.suggestedFilename()).toMatch(/^llamadas_\d{4}-\d{2}-\d{2}\.xlsx$/)
  const book = XLSX.readFile(await download.path())
  const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]])
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ CEDULA: p.a3.cedula, RESULTADO: 'Confirmado — sí apoya' })
  await expectHealthy(page, w)
})

test('[lla-borrar] «Borrar todas las filtradas» borra solo esas; si cambiaron, no borra nada', async ({ page }) => {
  // Si ya no son las que se veían, no se borra nada y se dice por qué
  const stale = await request('POST', '/calls/bulk-delete', {
    token: C.admin.token,
    body: { filter: { result: 'confirmado' }, expected: 3, specialCode: C.code },
  })
  expect(stale.status).toBe(400)
  expect(stale.data.message).toContain('Ahora son 2 llamadas con esos filtros, no 3')
  expect((await ok('GET', '/calls?limit=1', C.admin)).total, 'no se borró nada').toBe(4)

  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/#/llamadas')
  await settle(page, 800)
  const counter = page.getByText(/^[\d.]+ llamadas?$/)
  await page.getByLabel('Resultado', { exact: true }).selectOption({ label: 'Confirmado — sí apoya' })
  await expect(counter).toHaveText(howMany(2))
  await page.getByRole('button', { name: 'Borrar todas las filtradas (2)' }).click()
  const dialog = page.getByRole('dialog', { name: '¿Borrar las 2 llamadas del filtro?' })
  await dialog.getByLabel('Código de seguridad de la campaña').fill(C.code)
  await dialog.getByRole('button', { name: 'Borrar', exact: true }).click()
  const done = page.getByRole('dialog', { name: 'Listo' })
  await expect(done.getByRole('status')).toHaveText('Se borraron 2 llamadas.', { timeout: 60_000 })
  await done.getByRole('button', { name: 'Listo' }).click()
  await expect(counter, 'del filtro no queda ninguna').toHaveText(howMany(0))
  await page.getByLabel('Resultado', { exact: true }).selectOption({ index: 0 })
  await expect(counter, 'quedan las otras').toHaveText(howMany(2))

  // Borrar una sola: sale de la lista y la cuenta baja, sin volver a cargar
  await page.locator('main').getByRole('button', { name: 'Borrar', exact: true }).first().click()
  const one = page.getByRole('dialog', { name: '¿Borrar este registro de llamada?' })
  await one.getByRole('button', { name: 'Borrar', exact: true }).click()
  await expect(counter).toHaveText(howMany(1))
  const left = await ok('GET', '/calls', C.admin)
  expect(left.total).toBe(1)
  expect(left.rows[0].personCedula).toBe(p.a2.cedula)
  await expectHealthy(page, w)
})
