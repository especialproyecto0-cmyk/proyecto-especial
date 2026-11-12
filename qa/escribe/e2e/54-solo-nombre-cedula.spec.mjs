import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { APP_URL } from '../../lib/env.mjs'
import {
  RUN,
  accountFor,
  enterWith,
  expectHealthy,
  fullName,
  getOk,
  leaderUploadsPhoto,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  saved,
} from '../lib.mjs'

// «Los líderes solo ven nombre y cédula» (Configuración, punto 42 del contexto), en una campaña nueva de la copia:
// sale apagado si nunca se tocó; el Admin lo prende y, en la lista donde el líder sube los volantes, cada afiliado le
// llega solo con nombre, cédula y lo de la foto (también al coordinador que es líder cuando entra como líder). Tampoco
// lo saca por otro lado: el mapa le dice que no y al subir el volante la respuesta va recortada. El Coordinador en su
// panel y el Admin siguen viendo todo. Se apaga y vuelve como siempre.
test.describe.configure({ mode: 'serial' })

const F = 54 // código de este archivo para las cédulas (ver cedulaOf)
const camp = {}
let A // la sesión del Admin de la campaña de la prueba
let c, l, aff, leader // un coordinador, su líder (con cuenta) y un afiliado del líder con teléfono y dirección
const PHONE = '3105550154'
// Las rutas del mapa: traen el puesto y la mesa (el Excel, todo). Ninguna pantalla del líder las usa
const MAP = ['/map/voting-places', '/map/voting-places/X/affiliates', '/map/recent-uploads', '/map/unlocated/noCensus', '/map/export.xlsx']
const mapStatus = async (who) => Promise.all(MAP.map(async (path) => [path, (await request('GET', path, { token: who.token })).status]))
// Lo que le llega al líder con el botón prendido (ver nameAndCedulaOnly en el servidor)
const NAME_ONLY = [
  'crossStatus',
  'leaderCedula',
  'nameOnly',
  'person',
  'personCedula',
  'photoPath',
  'photoStatus',
  'reviewedAt',
  'uploadedAt',
]

test.beforeAll(async () => {
  Object.assign(camp, await makeCampaign('QA SOLO NOMBRE'))
  A = camp.admin
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
  c = await makeCoordinator(F, 1, { as: A })
  l = await makeLeader(F, 2, c.cedula, { as: A })
  aff = await makeAffiliate(F, 3, l.cedula, { as: A, phone: PHONE, address: 'CALLE 54 # 10-20' })
  leader = await accountFor(A, l.cedula, 'leader')
})

// El afiliado de la prueba tal como le llega a quien pide la lista del líder
const affiliateOf = async (leaderCedula, cedula, who) =>
  (await ok('GET', `/affiliates/by-leader/${leaderCedula}`, who)).find((a) => a.personCedula === cedula)

// Una captura de un pedazo de pantalla, para revisarla a mano: solo si QA_CAPTURAS dice dónde
const capture = async (locator, name) => {
  if (process.env.QA_CAPTURAS) await locator.screenshot({ path: `${process.env.QA_CAPTURAS}/${name}.png` })
}

async function openSettings(browser) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2, baseURL: APP_URL })
  const page = await context.newPage()
  const w = await enterWith(page, A.token, A.user)
  await page.goto('/#/configuracion')
  await settle(page, 1000)
  return { context, page, w, toggle: page.getByRole('switch', { name: 'Los líderes solo ven nombre y cédula' }) }
}

async function flip(admin, to) {
  const done = saved(admin.page, /\/system\/settings$/, 'PATCH')
  await admin.toggle.click()
  expect((await done).status()).toBeLessThan(300)
  await expect(admin.toggle).toHaveAttribute('aria-checked', String(to))
}

test('[con-lid-solo-nombre] [lid-solo-nombre] Prendido, el líder ve a sus afiliados solo con nombre y cédula; el Coordinador y el Admin, todo', async ({
  page,
  browser,
}) => {
  // Apagado si nunca se tocó: el líder ve teléfono, dirección y «Pendiente de cruce»
  expect((await getOk('/system/settings', A)).leadersOnlyNameAndCedula).toBe(false)
  const full = await affiliateOf(l.cedula, aff.cedula, leader)
  expect(full.person.phone).toBe(PHONE)
  const address = full.person.address
  expect(address, 'la dirección quedó guardada').toBeTruthy()

  const lw = await enterWith(page, leader.token, leader.user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByLabel('Buscar por nombre o cédula').first().fill(aff.cedula)
  await expect(page.getByText(fullName(aff)).first()).toBeVisible()
  await expect(page.getByText(PHONE)).toBeVisible()
  await expect(page.getByText(address)).toBeVisible()
  await expect(page.getByText('Pendiente de cruce')).toBeVisible()
  await expectHealthy(page, lw)

  // El Admin lo prende en Configuración
  const admin = await openSettings(browser)
  await expect(admin.toggle).toHaveAttribute('aria-checked', 'false')
  await expect(admin.page.getByText('Apagado: los líderes ven a sus afiliados como siempre.')).toBeVisible()
  await flip(admin, true)
  const on = admin.page.getByText(/^Prendido: los líderes solo ven el nombre y la cédula de sus afiliados\./)
  await expect(on).toBeVisible()
  await capture(admin.page.locator('div.bg-white.rounded-lg.shadow').filter({ has: admin.toggle }), '54-configuracion')
  await expectHealthy(admin.page, admin.w)

  // Al líder el servidor le manda solo eso
  const trimmed = await affiliateOf(l.cedula, aff.cedula, leader)
  expect(Object.keys(trimmed).sort()).toEqual(NAME_ONLY)
  expect(trimmed.person).toEqual({ cedula: aff.cedula, firstName: aff.firstName, lastName: aff.lastName })
  expect(JSON.stringify(trimmed)).not.toContain(PHONE)

  // Y su pantalla muestra nombre y cédula, sin teléfono, dirección ni puesto; puede subir el volante igual
  await page.reload()
  await settle(page, 800)
  await page.getByLabel('Buscar por nombre o cédula').first().fill(aff.cedula)
  await expect(page.getByText(fullName(aff)).first()).toBeVisible()
  await expect(page.getByText(`CC ${aff.cedula}`)).toBeVisible()
  await expect(page.getByText(PHONE)).toHaveCount(0)
  await expect(page.getByText(address)).toHaveCount(0)
  await expect(page.getByText('Pendiente de cruce')).toHaveCount(0)
  await expect(page.getByText(/Cámara/).first()).toBeVisible()
  await expectHealthy(page, lw)

  // En el celular, igual
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    baseURL: APP_URL,
  })
  const pp = await phone.newPage()
  const pw = await enterWith(pp, leader.token, leader.user)
  await pp.goto('/')
  await settle(pp, 800)
  await expect(pp.getByText(fullName(aff)).first()).toBeVisible()
  await expect(pp.getByText(PHONE)).toHaveCount(0)
  expect(await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'sin correrse a los lados').toBe(true)
  await capture(pp, '54-lider-celular')
  await expectHealthy(pp, pw)
  await phone.close()

  // Tampoco por otro lado: el mapa le dice que no, y al subir el volante la respuesta le llega recortada
  expect(await mapStatus(leader)).toEqual(MAP.map((path) => [path, 403]))
  const reply = await leaderUploadsPhoto(aff.cedula, Buffer.from(FOTOS[0], 'base64'), leader)
  expect(Object.keys(reply).sort()).toEqual(NAME_ONLY)
  expect(reply.photoStatus).toBe('uploaded')
  expect(JSON.stringify(reply)).not.toContain(PHONE)

  // El Coordinador en su panel y el Admin siguen viendo todo
  await ok('PATCH', '/coordinator-access', A, { cedulas: [c.cedula], set: { showLeaders: true } }) // su panel con «Mis Líderes»
  const coordinator = await accountFor(A, c.cedula, 'coordinator')
  expect((await affiliateOf(l.cedula, aff.cedula, coordinator)).person).toMatchObject({ phone: PHONE, address })
  expect((await affiliateOf(l.cedula, aff.cedula, A)).person).toMatchObject({ phone: PHONE, address })
  await admin.context.close()
})

test('[con-lid-solo-nombre] El coordinador que también es líder: en su panel ve todo; al entrar como líder, solo nombre y cédula', async ({
  page,
}) => {
  test.skip(!leader, 'necesita la campaña de la primera prueba')
  const both = await makeCoordinator(F, 4, { as: A })
  await ok('POST', '/leaders', A, {
    cedula: both.cedula,
    firstName: both.firstName,
    lastName: both.lastName,
    coordinatorCedula: both.cedula,
  })
  const mine = await makeAffiliate(F, 5, both.cedula, { as: A, phone: '3105550155' })
  await ok('PATCH', '/coordinator-access', A, { cedulas: [both.cedula], set: { showLeaders: true } })
  const coordinator = await accountFor(A, both.cedula, 'coordinator')

  // Como coordinador, en su panel, todo
  expect((await affiliateOf(both.cedula, mine.cedula, coordinator)).person.phone).toBe('3105550155')
  // Como líder («Ver como: Líder»), solo nombre y cédula
  const asLeader = await ok('POST', '/auth/switch-role', coordinator, { role: 'leader' })
  expect(asLeader.user.role).toBe('leader')
  const trimmed = await affiliateOf(both.cedula, mine.cedula, { token: asLeader.access_token })
  expect(Object.keys(trimmed).sort()).toEqual(NAME_ONLY)
  expect(await mapStatus({ token: asLeader.access_token }), 'como líder, tampoco el mapa').toEqual(MAP.map((path) => [path, 403]))

  // En la pantalla: pasa a su panel de líder y no ve el teléfono
  const w = await enterWith(page, coordinator.token, coordinator.user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('group', { name: 'Ver como' }).getByRole('button', { name: /Líder/ }).click()
  await expect(page.getByRole('heading', { name: 'Mis Afiliados' })).toBeVisible()
  await settle(page, 800)
  await expect(page.getByText(fullName(mine)).first()).toBeVisible()
  await expect(page.getByText('3105550155')).toHaveCount(0)
  await expectHealthy(page, w)
})

test('[con-lid-solo-nombre] Apagado, el líder vuelve a ver a sus afiliados como siempre', async ({ page, browser }) => {
  test.skip(!leader, 'necesita la campaña de la primera prueba')
  const admin = await openSettings(browser)
  await expect(admin.toggle).toHaveAttribute('aria-checked', 'true')
  await flip(admin, false)
  await expect(admin.page.getByText('Apagado: los líderes ven a sus afiliados como siempre.')).toBeVisible()
  await expectHealthy(admin.page, admin.w)
  await admin.context.close()

  expect((await affiliateOf(l.cedula, aff.cedula, leader)).person.phone).toBe(PHONE)
  expect(await mapStatus(leader), 'y el mapa vuelve a responderle').toEqual(MAP.map((path) => [path, 200]))
  const w = await enterWith(page, leader.token, leader.user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByLabel('Buscar por nombre o cédula').first().fill(aff.cedula)
  await expect(page.getByText(PHONE)).toBeVisible()
  await expectHealthy(page, w)
})
