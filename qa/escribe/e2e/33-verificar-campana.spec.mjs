import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import {
  PRIVATE,
  RUN,
  enterAs,
  enterWith,
  expectHealthy,
  finishIntegration,
  loginAs,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  downloaded,
  saved,
  shot,
  sqlCopy,
} from '../lib.mjs'

const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')

// Verificar una campaña antes de integrarla: el Super Admin lo prende, un digitador del destino con
// «Verificar» decide persona por persona y, al integrar, entra solo lo aprobado y de arriba hacia
// abajo (un afiliado no antes que su líder). Repetirla agrega solo lo nuevo verificado. Después, el
// calendario de ese digitador en el destino muestra lo que verificó de la otra campaña.

test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 33
const S = {} // origen
const D = {} // destino
const p = {} // la gente del origen
const V = {} // el verificador (digitador del destino)

test.beforeAll(async () => {
  Object.assign(S, await makeCampaign('QA VERIF ORIGEN'))
  Object.assign(D, await makeCampaign('QA VERIF DESTINO'))
  await ok('POST', '/groups', S.admin, { code: `V${RUN}`, name: `GRUPO VERIF ${RUN}` })
  await ok('POST', '/groups', D.admin, { code: `W${RUN}`, name: `GRUPO DESTINO ${RUN}` })
  p.c = await makeCoordinator(F, 1, { as: S.admin })
  p.l1 = await makeLeader(F, 2, p.c.cedula, { as: S.admin })
  p.l2 = await makeLeader(F, 3, p.c.cedula, { as: S.admin })
  p.ok1 = await makeAffiliate(F, 4, p.l1.cedula, { as: S.admin, firstName: 'APROBADO' })
  p.no = await makeAffiliate(F, 5, p.l1.cedula, { as: S.admin, firstName: 'FALLECIDO' })
  p.waits = await makeAffiliate(F, 6, p.l2.cedula, { as: S.admin, firstName: 'ESPERA SU LIDER' })
  p.back = await makeAffiliate(F, 7, p.l2.cedula, { as: S.admin, firstName: 'DEVUELTO' })
  // El Super Admin le aprueba un digitador al destino
  await ok('PATCH', `/platform/campaigns/${D.id}/digitizer-quota`, 'superadmin', { quota: 2 })
  const d = await ok('POST', '/digitizers', D.admin, { firstName: 'VERIFICADOR', lastName: `CAMPANA ${RUN}`, scope: { verify: true } })
  const login = await loginAs(d.username, d.password)
  Object.assign(V, { username: d.username, name: `VERIFICADOR CAMPANA ${RUN}`, token: login.body.access_token, user: login.body.user })
})

const inD = (cedula, table) => Number(sqlCopy(`select count(*) from campaign_${D.id}.${table} where "personCedula" = '${cedula}'`))
const decide = (cedula, body) => ok('POST', `/campaign-verify/${S.id}/records/${cedula}`, V, body)

async function openIntegrate(page) {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Integrar' }).click()
  await page.getByLabel('Origen', { exact: true }).selectOption(String(S.id))
  await page.getByLabel('Destino', { exact: true }).selectOption(String(D.id))
  return w
}
const line = (box, text) => box.locator('li').filter({ hasText: text })

async function previewAndIntegrate(page) {
  await page.getByRole('button', { name: 'Ver qué pasaría' }).click()
  const box = page.locator('div.rounded-lg.shadow').filter({ hasText: 'Vista previa — todavía no se ha cambiado nada' })
  await expect(box).toBeVisible()
  const text = (await box.innerText()).replace(/\s+/g, ' ')
  await box.getByRole('button', { name: 'Integrar', exact: true }).click()
  const done = saved(page, /\/platform\/integrate\/start$/)
  await page
    .getByRole('dialog', { name: /^¿Integrar «/ })
    .getByRole('button', { name: 'Integrar', exact: true })
    .click()
  expect((await done).status()).toBeLessThan(300)
  await finishIntegration(page)
  await expect(page.getByText(`Listo: «${S.name}» dentro de «${D.name}»`)).toBeVisible({ timeout: 60_000 })
  return { box, text }
}

test('[sup-integrarverificado] Con la verificación prendida entra solo lo aprobado, de arriba hacia abajo; repetirla agrega lo nuevo', async ({
  page,
}) => {
  // Sin verificación, Integrar lo dice en una línea y lleva a Verificación
  const w = await openIntegrate(page)
  await expect(page.getByText('Sin verificación: pasa todo, verificado o no.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Ir a Verificación ›' }).click()

  // Super Admin › Verificación › «+ Nueva verificación»: origen, destino y qué va a pasar
  await page.getByRole('button', { name: '+ Nueva verificación' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nueva verificación' })
  await sheet.getByLabel(/^1\. La campaña que se revisa/).selectOption(String(S.id))
  await sheet.getByLabel(/^2\. La campaña que la revisa y la recibe/).selectOption(String(D.id))
  await expect(sheet.getByText('Qué va a pasar')).toBeVisible()
  await expect(sheet).toContainText(`A «${D.name}» le sale «Verificar «${S.name}»» en su menú`)
  const on = saved(page, /\/platform\/verify$/, 'PATCH')
  await sheet.getByRole('button', { name: 'Prender la verificación' }).click()
  expect((await on).status()).toBeLessThan(300)
  const card = page.getByRole('region', { name: `«${S.name}» la verifica «${D.name}»` })
  await expect(card).toBeVisible()
  await expect(card.getByText('● Prendida')).toBeVisible()
  await shot(page, 'p27-superadmin-verificacion')
  // Asignarle el coordinador al verificador del destino
  await ok('PATCH', '/platform/verify/assignments', 'superadmin', {
    sourceId: S.id,
    coordinators: [p.c.cedula],
    verifierUsername: V.username,
  })

  // El verificador decide: coordinador y primer líder ✓; un afiliado ✓, otro ✗ (fallecido); del
  // segundo líder (sin verificar todavía) un afiliado ✓ y otro devuelto para corregir
  const sources = await ok('GET', '/campaign-verify/sources', V)
  expect(JSON.stringify(sources), 'el verificador ve la campaña de origen').toContain(S.name)
  for (const who of [p.c, p.l1, p.ok1, p.waits]) await decide(who.cedula, { decision: 'ok' })
  await decide(p.no.cedula, { decision: 'rejected', reason: 'deceased' })
  await ok('POST', `/campaign-verify/${S.id}/return`, V, { cedulas: [p.back.cedula], fields: ['phone'], note: 'Prueba' })

  // Integrar: la vista previa dice cuántos esperan a su líder y cuántos no pasan todavía
  // Desde la tarjeta: «Integrar lo verificado» abre Integrar con las dos campañas ya escogidas
  await page.reload()
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Verificación' }).click()
  await page.getByRole('region', { name: `«${S.name}» la verifica «${D.name}»` }).getByRole('button', { name: /^Integrar lo verificado/ }).click()
  await expect(page.getByLabel('Origen', { exact: true })).toHaveValue(String(S.id))
  await expect(page.getByLabel('Destino', { exact: true })).toHaveValue(String(D.id))
  await expect(page.getByText('✓ Verificación prendida:', { exact: false })).toBeVisible()
  await expect(page.getByText(`Copia lo ya verificado de «${S.name}»`, { exact: false })).toBeVisible()
  const first = await previewAndIntegrate(page)
  expect(first.text).toMatch(/Solo lo verificado\. 1 aprobados esperan a que se apruebe su líder o coordinador · \d+ no pasan todavía/)

  // En el destino: solo lo aprobado y con todo lo de arriba aprobado
  expect(inD(p.c.cedula, 'coordinators'), 'el coordinador aprobado').toBe(1)
  expect(inD(p.l1.cedula, 'leaders'), 'el líder aprobado').toBe(1)
  expect(inD(p.ok1.cedula, 'affiliates'), 'el afiliado aprobado').toBe(1)
  expect(inD(p.no.cedula, 'affiliates'), '«No entra» no pasa').toBe(0)
  expect(inD(p.l2.cedula, 'leaders'), 'el líder sin verificar no pasa').toBe(0)
  expect(inD(p.waits.cedula, 'affiliates'), 'el aprobado espera a su líder').toBe(0)
  expect(inD(p.back.cedula, 'affiliates'), 'el devuelto no pasa').toBe(0)

  // Se aprueba el segundo líder: al repetirla entra él y el afiliado que esperaba; el devuelto no
  await decide(p.l2.cedula, { decision: 'ok' })
  const second = await previewAndIntegrate(page)
  expect(second.text).toMatch(/1 líderes nuevos/)
  expect(inD(p.l2.cedula, 'leaders'), 'ahora entra el líder').toBe(1)
  expect(inD(p.waits.cedula, 'affiliates'), 'y el que esperaba').toBe(1)
  expect(inD(p.back.cedula, 'affiliates'), 'el devuelto sigue sin pasar').toBe(0)
  expect(inD(p.ok1.cedula, 'affiliates'), 'lo de antes no se repite').toBe(1)
  await expectHealthy(page, w)
})

test('[car-digitador-calendario-campana] El calendario del verificador muestra lo que verificó de la otra campaña', async ({ page }) => {
  const w = await enterWith(page, D.admin.token, D.admin.user)
  await page.goto('/#/digitadores')
  await settle(page, 1000)
  await page
    .getByRole('button', { name: `Ver la actividad de ${V.name}`, exact: false })
    .first()
    .click()
  const sheet = page.getByRole('dialog', { name: /^Actividad de / })
  await expect(sheet).toBeVisible()

  // Hoy: «De la campaña …: N aprobados · M no entran · K devueltos», con «Ver los N»
  const day = sheet.getByRole('region', { name: 'El día' })
  const line = day.getByText(new RegExp(`^De la campaña ${S.name}: `))
  await expect(line).toBeVisible()
  await expect(line).toHaveText(`De la campaña ${S.name}: 5 aprobados · 1 no entra · 1 devuelto`)
  await day.getByRole('button', { name: 'Ver los 7' }).click()
  for (const [who, state] of [
    [p.ok1, '✓ Entra'],
    [p.no, '✗ No entra'],
    [p.back, '↩ Devuelto'],
  ])
    await expect(day.locator('li').filter({ hasText: who.firstName }).getByText(state)).toBeVisible()

  // El resumen dice cuántos fueron de otra campaña
  await expect(sheet.getByText(/7 verificados de otra campaña/).first()).toBeVisible()

  // «Historial»: lo que verificó de la otra campaña, uno por uno, y el Excel con su hoja
  await sheet.getByRole('tab', { name: 'Historial' }).click()
  await sheet.getByRole('button', { name: /^Lo que verificó · 7$/ }).click()
  const table = sheet.getByRole('table', { name: 'Lo que hizo' })
  await expect(table.getByRole('row')).toHaveCount(8) // el encabezado y los 7
  await expect(table.getByText('Verificó de otra campaña').first()).toBeVisible()
  await expect(table.getByText(new RegExp(S.name, 'i')).first()).toBeVisible()
  await shot(page, 'p28-historial-digitador')
  await sheet.getByRole('button', { name: '⬇ Descargar' }).click()
  const box = page.getByRole('dialog', { name: /^Descargar la actividad de / })
  const excel = await downloaded(page, () => box.getByRole('button', { name: 'Descargar el Excel' }).click())
  const book = XLSX.read(excel.bytes)
  expect(book.SheetNames).toEqual(['Por día', 'Todo lo que digitó', 'Lo que verificó', 'Plazos'])
  const verified = XLSX.utils.sheet_to_json(book.Sheets['Lo que verificó'])
  expect(verified).toHaveLength(7)
  expect(verified.every((r) => r.De === S.name)).toBe(true)
  await expectHealthy(page, w)
})
