import { expect, test } from '@playwright/test'
import { request, session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import {
  accountFor,
  cedulaOf,
  enterAs,
  enterWith,
  expectHealthy,
  fullName,
  getOk,
  loginAs,
  makeCoordinator,
  makeLeader,
  ok,
  saved,
  sqlCopy,
} from '../lib.mjs'

// Punto 91: el líder digita su propia gente si el Admin se lo prende. El Admin lo prende desde
// Digitadores › «Líderes que digitan» (con su cuenta y el mensaje para mandarle), el líder digita
// solo para él desde su celular, el coordinador lo ve marcado, y el Admin lo apaga. También los
// coordinadores de confianza: todos sus líderes pueden, y los nuevos nacen con el permiso.

test.describe.configure({ mode: 'serial' })

const FILE = 91
const titleCase = (t) => t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
const inDays = (days) => new Date(Date.now() + days * 24 * 3600 * 1000).toISOString()
let coord // el coordinador nuevo (con su plazo para digitar)
let leaderA // a este se le prende uno por uno
let leaderB // este no tiene permiso (hasta que su coordinador sea de confianza)
let accountA // { username, password } de leaderA, sacados de la ventana de mensajes

const tokenOf = async (account) => {
  const r = await loginAs(account.username, account.password)
  expect(r.status, `${account.username} entra`).toBeLessThan(300)
  return r.body
}
const meAs = (token) => request('GET', '/coordinator-digit/me', { token })
const addAs = (token, leaderCedula, n) =>
  request('POST', '/coordinator-digit/affiliates', {
    token,
    body: { leaderCedula, cedula: cedulaOf(FILE, n), firstName: `AFILIADO ${n}`, lastName: `LIDER QA` },
  })

// La lista del Admin, buscando por cédula: la fila del líder y lo que dice su columna «Digitar»
async function openTab(page) {
  await page.goto('/#/digitadores')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Líderes que digitan' }).click()
  await settle(page)
}
async function markLeader(page, l) {
  await page.getByPlaceholder('Buscar líder por nombre, cédula o usuario…').fill(l.cedula)
  const box = page.getByRole('checkbox', { name: new RegExp(`^Marcar a ${titleCase(fullName(l))}$`, 'i') })
  await expect(box).toBeVisible()
  await box.check()
  return box.locator('xpath=ancestor::tr')
}
const bar = (page) => page.getByRole('region', { name: 'Con los marcados' })
const sheetWith = (page, title) => page.getByRole('dialog').filter({ has: page.getByText(title) })

test('[adm-lider-digita] El Admin le prende digitar a un líder con el plazo de su coordinador, le genera la cuenta y le sale el mensaje', async ({
  page,
}) => {
  coord = await makeCoordinator(FILE, 1)
  leaderA = await makeLeader(FILE, 2, coord.cedula)
  leaderB = await makeLeader(FILE, 3, coord.cedula)
  const coordUntil = inDays(10)
  await ok('PATCH', '/coordinator-access', 'admin', { cedulas: [coord.cedula], set: { digitEnabled: true, digitUntil: coordUntil } })

  const w = await enterAs(page, 'admin')
  await openTab(page)
  const row = await markLeader(page, leaderA)
  await expect(row).toContainText('Le falta la cuenta')
  await expect(row).toContainText('No puede')
  await bar(page).getByRole('button', { name: 'Prender digitar' }).click()

  // Por defecto: el plazo de su coordinador, alargar la cuenta y generar las que falten
  const sheet = sheetWith(page, /^Prender digitar a /)
  await expect(sheet.getByRole('radio', { name: 'El de su coordinador' })).toHaveAttribute('aria-checked', 'true')
  await expect(sheet.getByRole('checkbox', { name: /Generar la cuenta a los que no tienen/ })).toBeChecked()
  const change = saved(page, /\/leader-digit$/, 'PATCH')
  await sheet.getByRole('button', { name: /^Prender a / }).click()
  expect((await change).status()).toBeLessThan(300)

  // La ventana con su usuario, su contraseña (solo esta vez) y el mensaje para WhatsApp
  const accounts = sheetWith(page, /^Listo: .* ya pueden digitar$/)
  await expect(accounts).toBeVisible({ timeout: 30_000 })
  const item = accounts.locator('li').filter({ hasText: new RegExp(titleCase(fullName(leaderA)), 'i') })
  await expect(item.getByText('Cuenta nueva')).toBeVisible()
  const [username, password] = await item.locator('.font-mono').allInnerTexts()
  expect(username).toBeTruthy()
  expect(password).toBeTruthy()
  accountA = { username, password }
  await expect(item.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/(\d+)?\?text=/)
  await accounts.getByRole('button', { name: 'Listo' }).click()
  await expect(accounts).toBeHidden()

  // En la lista ya dice que puede, con el plazo de su coordinador
  await page.getByPlaceholder('Buscar líder por nombre, cédula o usuario…').fill(leaderA.cedula)
  const again = page.getByRole('row').filter({ hasText: new RegExp(titleCase(fullName(leaderA)), 'i') })
  await expect(again).toContainText('Puede')
  await expect(again).toContainText(username)
  const listed = await getOk(`/leader-digit?q=${leaderA.cedula}`, 'admin')
  const mine = listed.rows.find((r) => r.cedula === leaderA.cedula)
  expect(mine.state).toBe('open')
  expect(new Date(mine.until).toISOString()).toBe(new Date(coordUntil).toISOString())
  // «Marcar los N de este filtro» con cada filtro, solo y con búsqueda y coordinador (antes «Le falta la cuenta» daba error)
  for (const state of ['all', 'open', 'closed', 'off', 'noAccount']) {
    for (const extra of ['', `&q=${leaderA.cedula}`, `&coordinator=${coord.cedula}`]) {
      const r = await request('GET', `/leader-digit/cedulas?state=${state}${extra}`, { role: 'admin' })
      expect(r.status, `cédulas con «${state}»${extra}`).toBe(200)
    }
  }
  const missing = await getOk(`/leader-digit/cedulas?state=noAccount&coordinator=${coord.cedula}`, 'admin')
  expect(missing.cedulas).toEqual([leaderB.cedula])
  await expectHealthy(page, w)
})

test.describe('El líder digita su propia gente (celular)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('[lid-digita] El líder con permiso digita solo para él; el que no tiene permiso no puede', async ({ page }) => {
    test.skip(!accountA, 'necesita la cuenta de [adm-lider-digita]')
    await ok('PATCH', '/coordinator-access/settings', 'admin', { photoRequired: false })
    const a = await tokenOf(accountA)
    expect(a.user.role).toBe('leader')

    const w = await enterWith(page, a.access_token, a.user)
    await page.goto('/')
    await settle(page, 800)
    await expect(page.getByRole('tab', { name: 'Mis afiliados' })).toBeVisible()
    await page.getByRole('tab', { name: 'Digitar' }).click()
    await expect(page.getByText(/^Digita a tu gente\./)).toBeVisible()
    const p = { cedula: cedulaOf(FILE, 10), firstName: 'DIGITADO', lastName: 'POR SU LIDER' }
    await page.getByLabel('Cédula *').fill(p.cedula)
    await page.getByLabel('Nombres *').fill(p.firstName)
    await page.getByLabel('Apellidos *').fill(p.lastName)
    const added = saved(page, /\/coordinator-digit\/affiliates$/)
    await page.getByRole('button', { name: 'Guardar y seguir' }).click()
    expect((await added).status()).toBeLessThan(300)
    await expect(page.getByLabel('Cédula *')).toHaveValue('')
    await expect(
      page
        .getByRole('region', { name: /^Lo que envi/ })
        .locator('li')
        .filter({ hasText: new RegExp(titleCase(fullName(p)), 'i') })
        .getByText('Por verificar'),
    ).toBeVisible()
    await expectHealthy(page, w)

    // Le llega al verificador de su coordinador, como «NOMBRE, LÍDER»
    const toVerify = (await getOk('/coordinator-verify', 'admin')).coordinators.find((c) => c.cedula === coord.cedula)
    expect(toVerify?.toVerify, 'por verificar en lo de su coordinador').toBe(1)
    const campaign = (await session('admin')).user.campaign.id
    expect(
      sqlCopy(`SELECT s."enteredByName" FROM campaign_${campaign}.digitizer_sheets s WHERE s."fromCoordinator" = '${coord.cedula}'`),
    ).toBe(`${fullName(leaderA)}, LÍDER`)

    // Lo que ve por la API: solo él, solo lo suyo, y nada de otro líder
    const me = (await meAs(a.access_token)).data
    expect(me.leaderSelf.cedula).toBe(leaderA.cedula)
    expect(me.cedula).toBe(leaderA.cedula)
    expect(me.digit).toBe('open')
    const leaders = (await request('GET', '/coordinator-digit/leaders', { token: a.access_token })).data
    expect((leaders.leaders ?? leaders).map((l) => l.cedula)).toEqual([leaderA.cedula])
    expect((await addAs(a.access_token, leaderB.cedula, 11)).status, 'no digita para otro líder').toBe(403)
    expect(
      (await request('GET', `/coordinator-digit/leaders/${leaderB.cedula}/drafts`, { token: a.access_token })).status,
      'no ve lo de otro líder',
    ).toBe(403)
    expect((await request('GET', '/coordinator-digit/helpers', { token: a.access_token })).status, 'no maneja ayudantes').toBe(403)
    expect((await request('GET', '/leader-digit', { token: a.access_token })).status, 'no ve la lista del Admin').toBe(403)

    // El otro líder, sin permiso: entra a su panel de siempre y no puede guardar
    const b = await accountFor('admin', leaderB.cedula, 'leader')
    expect((await meAs(b.token)).data.digit).toBe('off')
    const refused = await addAs(b.token, leaderB.cedula, 12)
    expect(refused.status, 'sin permiso no guarda').toBeGreaterThanOrEqual(400)
    expect(refused.status).toBeLessThan(500)
    leaderB.account = { username: b.username, password: b.password }
  })

  test('[coo-lider-digita] El coordinador ve cuál de sus líderes puede digitar', async ({ page }) => {
    test.skip(!accountA, 'necesita la cuenta de [adm-lider-digita]')
    const c = await accountFor('admin', coord.cedula, 'coordinator')
    const w = await enterWith(page, c.token, c.user)
    await page.goto('/')
    await settle(page, 800)
    const itemA = page.getByRole('button', { name: new RegExp(titleCase(fullName(leaderA)), 'i') })
    await expect(itemA.getByText(/^Puede digitar · hasta el \d+ [a-z]{3}$/)).toBeVisible()
    const itemB = page.getByRole('button', { name: new RegExp(titleCase(fullName(leaderB)), 'i') })
    await expect(itemB).toBeVisible()
    await expect(itemB.getByText(/^Puede digitar/)).toHaveCount(0)
    await expectHealthy(page, w)
  })
})

test('[adm-lider-digita] El Admin le apaga digitar al líder: ya no guarda y vuelve a su panel de siempre', async ({ page, browser }) => {
  test.skip(!accountA, 'necesita la cuenta de [adm-lider-digita]')
  const w = await enterAs(page, 'admin')
  await openTab(page)
  await markLeader(page, leaderA)
  await bar(page).getByRole('button', { name: 'Apagar' }).click()
  const sheet = sheetWith(page, /^Apagar digitar a /)
  const change = saved(page, /\/leader-digit$/, 'PATCH')
  await sheet.getByRole('button', { name: /^Apagar a / }).click()
  expect((await change).status()).toBeLessThan(300)
  await expect(page.getByText(/ya no puede digitar\./)).toBeVisible()
  await expectHealthy(page, w)

  const a = await tokenOf(accountA)
  expect((await meAs(a.access_token)).data.digit).toBe('off')
  const refused = await addAs(a.access_token, leaderA.cedula, 13)
  expect(refused.status, 'apagado no guarda').toBeGreaterThanOrEqual(400)
  expect(refused.status).toBeLessThan(500)

  // Su pantalla: el panel de siempre, sin la pestaña «Digitar»
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const lp = await context.newPage()
  const lw = await enterWith(lp, a.access_token, a.user)
  await lp.goto('/')
  await settle(lp, 800)
  await expect(lp.getByRole('tab', { name: 'Digitar' })).toHaveCount(0)
  await expectHealthy(lp, lw)
  await context.close()
})

test('[adm-confianza] Coordinador de confianza: sus líderes pueden (los nuevos también), uno se apaga a mano; al quitarla, dejan de poder', async ({
  page,
}) => {
  test.skip(!leaderB?.account, 'necesita la cuenta de [lid-digita]')
  const w = await enterAs(page, 'admin')
  await openTab(page)
  await page.getByRole('button', { name: 'Marcar coordinadores de confianza' }).click()
  const sheet = sheetWith(page, 'Coordinadores de confianza')
  await sheet.getByPlaceholder('Buscar coordinador…').fill(coord.firstName)
  await sheet
    .locator('label')
    .filter({ hasText: new RegExp(titleCase(fullName(coord)), 'i') })
    .getByRole('checkbox')
    .check()
  await sheet.getByRole('radio', { name: 'Sin fecha límite' }).click()
  await sheet.getByRole('checkbox', { name: /Generar la cuenta a sus líderes/ }).uncheck()
  const trust = saved(page, /\/leader-digit\/trusted$/, 'PATCH')
  await sheet.getByRole('button', { name: /^Hacer de confianza a / }).click()
  expect((await trust).status()).toBeLessThan(300)
  // Los dos (al primero se le había apagado cuando su coordinador no era de confianza)
  const accounts = sheetWith(page, /^Listo: .* ya pueden digitar$/)
  await expect(accounts).toBeVisible()
  await expect(accounts.locator('li')).toHaveCount(2)
  await accounts.getByRole('button', { name: 'Listo' }).click()
  const chip = page.getByRole('listitem').filter({ hasText: new RegExp(titleCase(fullName(coord)), 'i') })
  await expect(chip).toContainText('2 líderes')
  await expect(chip).toContainText('sin fecha límite')
  const a = await tokenOf(accountA)
  const b = await tokenOf(leaderB.account)
  expect((await meAs(a.access_token)).data.digit, 'de confianza: puede').toBe('open')
  expect((await meAs(b.access_token)).data.digit, 'de confianza: puede').toBe('open')
  const leaderC = await makeLeader(FILE, 4, coord.cedula)
  const listed = await getOk(`/leader-digit?q=${leaderC.cedula}`, 'admin')
  expect(listed.rows.find((r) => r.cedula === leaderC.cedula)?.source, 'el nuevo nace con el permiso').toBe('trusted')

  // Apagarle a uno solo: queda «Apagado a mano» y no se le vuelve a prender por su coordinador
  const row = await markLeader(page, leaderB)
  await bar(page).getByRole('button', { name: 'Apagar' }).click()
  const off = saved(page, /\/leader-digit$/, 'PATCH')
  await sheetWith(page, /^Apagar digitar a /)
    .getByRole('button', { name: /^Apagar a / })
    .click()
  expect((await off).status()).toBeLessThan(300)
  await expect(row).toContainText('Apagado a mano')
  await expect(chip).toContainText('1 apagado a mano')
  expect((await meAs(b.access_token)).data.digit, 'apagado a mano').toBe('off')
  expect((await meAs(a.access_token)).data.digit, 'los demás siguen').toBe('open')

  // Quitarle la confianza (pregunta antes, con la ventana de la app)
  await chip.getByRole('button', { name: 'Cambiar' }).click()
  await sheetWith(page, 'Cambiar el plazo de sus líderes').getByRole('button', { name: 'Quitarle la confianza' }).click()
  const confirm = page.getByRole('dialog', { name: /^¿Quitarle la confianza a / })
  const removed = saved(page, /\/leader-digit\/trusted$/, 'PATCH')
  await confirm.getByRole('button', { name: 'Quitar la confianza' }).click()
  expect((await removed).status()).toBeLessThan(300)
  await expect(chip).toBeHidden()
  expect((await meAs(a.access_token)).data.digit, 'sin confianza ya no puede').toBe('off')
  await page.getByPlaceholder('Buscar líder por nombre, cédula o usuario…').fill(leaderB.cedula)
  const rowB = page.getByRole('row').filter({ hasText: new RegExp(titleCase(fullName(leaderB)), 'i') })
  await expect(rowB).toContainText('No puede')
  await expect(rowB).not.toContainText('Apagado a mano')
  await expectHealthy(page, w)
})
