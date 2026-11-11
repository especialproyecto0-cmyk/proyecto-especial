import { expect, test } from '@playwright/test'
import { request, session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import {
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
  putPersonPhoto,
  saved,
} from '../lib.mjs'

// Los ayudantes del coordinador de prueba: el Admin los crea y los maneja en Digitadores ›
// Coordinadores, y después el coordinador los ve en su panel y uno de ellos digita.

test.describe.configure({ mode: 'serial' })

let coordinator // { cedula, name }
const helpers = {} // lo que se creó aquí: { named: { username, password }, unnamed: … }

const sheetOf = (page) => page.getByRole('dialog').filter({ has: page.getByText(/^Ayudantes de /) })
async function itemOf(page, name) {
  const li = sheetOf(page).locator('li').filter({ hasText: name })
  await expect(li).toBeVisible()
  const [username, password] = await li.locator('b').allInnerTexts()
  return { li, username, password }
}
// La ventana de la app que pregunta antes de hacerlo («¿Suspender a …?»)
async function confirmWith(page, label) {
  const dialog = page.getByRole('dialog', { name: /^¿/ })
  await dialog.getByRole('button', { name: label, exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('[car-ayudantes] El Admin agrega ayudantes a un coordinador, les cambia la contraseña, los suspende, reactiva y quita', async ({
  page,
}) => {
  const s = await session('coordinator')
  const person = (await getOk(`/lookup/person/${s.user.personCedula}`, 'admin')).person
  coordinator = { cedula: person.cedula, name: `${person.firstName} ${person.lastName}` }
  const first = person.firstName.split(' ')[0]
  const w = await enterAs(page, 'admin')
  await page.goto('/#/digitadores')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Coordinadores' }).click()
  await settle(page)
  const row = page.getByRole('checkbox', { name: new RegExp(`^Marcar a ${coordinator.name}$`, 'i') }).locator('xpath=..')
  await row.getByRole('button', { name: /\+ Ayudantes|ayudantes? ›/ }).click()
  const sheet = sheetOf(page)
  await expect(sheet).toBeVisible()

  // Uno con nombre y otro sin nombre
  await sheet.getByLabel('Nombre del ayudante (opcional)').fill('Mariana Prueba')
  await sheet.getByRole('button', { name: '+ Agregar ayudante' }).click()
  const named = await itemOf(page, 'Mariana Prueba')
  expect(named.username).toMatch(/\.ay\d+$/)
  await sheet.getByRole('button', { name: '+ Agregar ayudante' }).click()
  const unnamed = await itemOf(page, new RegExp(`Ayudante \\d+ de ${first}`, 'i'))
  helpers.named = { username: named.username, password: named.password }

  // Entra con su cuenta; al cambiarle la contraseña, la sesión que tenía deja de servir
  const before = await loginAs(named.username, named.password)
  expect(before.status, 'el ayudante entra').toBeLessThan(300)
  expect(before.body.user.role).toBe('ayudante')
  await named.li.getByRole('button', { name: 'Nueva contraseña' }).click()
  await confirmWith(page, 'Cambiar la contraseña')
  await expect(named.li.locator('b').nth(1)).not.toHaveText(named.password)
  helpers.named.password = await named.li.locator('b').nth(1).innerText()
  expect((await request('GET', '/coordinator-digit/me', { token: before.body.access_token })).status, 'la sesión vieja se cerró').toBe(401)
  expect((await loginAs(named.username, named.password)).status, 'la contraseña vieja ya no sirve').toBe(401)

  // Suspender le cierra la sesión y no lo deja entrar; reactivar lo deja entrar otra vez
  const live = await loginAs(helpers.named.username, helpers.named.password)
  expect(live.status).toBeLessThan(300)
  await named.li.getByRole('button', { name: 'Suspender' }).click()
  await confirmWith(page, 'Suspender')
  await expect(named.li.getByRole('button', { name: 'Reactivar' })).toBeVisible()
  expect((await request('GET', '/coordinator-digit/me', { token: live.body.access_token })).status, 'suspendido: su sesión se cerró').toBe(
    401,
  )
  expect((await loginAs(helpers.named.username, helpers.named.password)).status, 'suspendido no entra').toBeGreaterThanOrEqual(400)
  await named.li.getByRole('button', { name: 'Reactivar' }).click()
  await expect(named.li.getByRole('button', { name: 'Suspender' })).toBeVisible()
  expect((await loginAs(helpers.named.username, helpers.named.password)).status, 'reactivado entra').toBeLessThan(300)

  // Quitar al de sin nombre
  await unnamed.li.getByRole('button', { name: 'Quitar' }).click()
  await confirmWith(page, 'Quitar')
  await expect(unnamed.li).toBeHidden()
  expect((await loginAs(unnamed.username, unnamed.password)).status, 'el que se quitó no entra').toBeGreaterThanOrEqual(400)
  await page.keyboard.press('Escape')
  await expect(row.getByRole('button', { name: /ayudantes? ›/ })).toBeVisible()
  await expectHealthy(page, w, { allowRejected: [] })
})

// ── Lo que ve el coordinador y lo que hace su ayudante (en tamaño celular) ──────────────────────

const jpeg = (i = 0) => Buffer.from(FOTOS[i % FOTOS.length], 'base64')
const photoFile = { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: jpeg(1) }
const titleCase = (t) => t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
let leader // un líder nuevo del coordinador de prueba, con foto
let helperTyped // el afiliado que digitó el ayudante en [coo-ayudantes]
const OFFLINE = [/sin respuesta \(net::ERR_INTERNET_DISCONNECTED\)/]

async function allowDigit(cedula, photoRequired) {
  await ok('PATCH', '/coordinator-access/settings', 'admin', { photoRequired })
  const until = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
  await ok('PATCH', '/coordinator-access', 'admin', { cedulas: [cedula], set: { digitEnabled: true, digitUntil: until } })
}
async function openLeader(page, l) {
  await page.getByPlaceholder('Buscar líder por nombre o cédula…').fill(l.cedula)
  await page.getByRole('button', { name: new RegExp(titleCase(fullName(l))) }).click()
}
async function digit(page, p, { photo = false } = {}) {
  await page.getByLabel('Cédula *').fill(p.cedula)
  await page.getByLabel('Nombres *').fill(p.firstName)
  await page.getByLabel('Apellidos *').fill(p.lastName)
  if (photo) {
    // En el celular, «Cámara» (abre la cámara: capture) y «Galería»; con un solo botón Android abría solo la galería
    await expect(page.getByLabel(/^Tomar la foto de .+ con la cámara$/).first()).toHaveAttribute('capture', 'environment')
    await page.getByLabel(/^Escoger la foto de .+ de la galería$/).first().setInputFiles(photoFile)
  }
  await page.getByRole('button', { name: 'Guardar y seguir' }).click()
}
// «Lo que enviaste» o, al coordinador con lo de sus ayudantes, «Lo que enviaron tú y tus ayudantes»
const sent = (page) => page.getByRole('region', { name: /^Lo que envi/ })

test.describe('El coordinador y su ayudante', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('[coo-digitar] El coordinador escoge un líder y guarda afiliados con y sin foto, y uno sin señal', async ({ page, context }) => {
    const s = await session('coordinator')
    await putPersonPhoto(s.user.personCedula, jpeg(0))
    leader = await makeLeader(15, 1, s.user.personCedula)
    await putPersonPhoto(leader.cedula, jpeg(2))
    await allowDigit(s.user.personCedula, false)
    const people = [1, 2, 3].map((n) => ({
      cedula: cedulaOf(15, 10 + n),
      firstName: `DIGITADO ${n}`,
      lastName: 'POR COORDINADOR',
    }))
    const w = await enterAs(page, 'coordinator')
    await page.goto('/')
    await settle(page, 800)
    await openLeader(page, leader)

    const first = saved(page, /\/coordinator-digit\/affiliates$/)
    await digit(page, people[0], { photo: true })
    expect((await first).status()).toBeLessThan(300)
    await expect(page.getByLabel('Cédula *')).toHaveValue('')
    await digit(page, people[1])

    // Sin señal: queda en el celular («Por subir») y se sube solo cuando vuelve
    await context.setOffline(true)
    await digit(page, people[2])
    await expect(page.getByRole('list', { name: 'Por subir' }).getByText(new RegExp(titleCase(fullName(people[2])), 'i'))).toBeVisible()
    await context.setOffline(false)
    await expect(page.getByRole('list', { name: 'Por subir' })).toBeHidden({ timeout: 60_000 })

    for (const p of people) {
      await expect(
        sent(page)
          .locator('li')
          .filter({ hasText: new RegExp(titleCase(fullName(p)), 'i') })
          .getByText('Por verificar'),
      ).toBeVisible()
    }
    const drafts = await getOk(`/coordinator-digit/leaders/${leader.cedula}/drafts`, 'coordinator')
    expect((drafts.drafts ?? drafts).length).toBe(3)
    await expectHealthy(page, w, { allowApi: OFFLINE })
  })

  // Con señal débil «Guardando…» puede tardar: mientras tanto los campos no se tocan (antes, lo que se
  // escribía del siguiente se borraba al terminar de guardar) y al final el cursor queda en la cédula
  test('[coo-digitar] Mientras dice «Guardando…» no se puede escribir el siguiente; al terminar, el cursor vuelve a la cédula', async ({ page }) => {
    await allowDigit((await session('coordinator')).user.personCedula, false)
    const p = { cedula: cedulaOf(15, 20), firstName: 'DIGITADO LENTO', lastName: 'POR COORDINADOR' }
    const w = await enterAs(page, 'coordinator')
    await page.goto('/')
    await settle(page, 800)
    await openLeader(page, leader)
    let release
    const held = new Promise((done) => (release = done))
    await page.route(/\/coordinator-digit\/affiliates$/, async (route) => {
      await held
      await route.continue()
    })
    await page.getByLabel('Cédula *').fill(p.cedula)
    await page.getByLabel('Nombres *').fill(p.firstName)
    await page.getByLabel('Apellidos *').fill(p.lastName)
    await page.getByRole('button', { name: 'Guardar y seguir' }).click()
    await expect(page.getByRole('button', { name: 'Guardando…' })).toBeVisible()
    await expect(page.getByLabel('Cédula *')).toBeDisabled()
    await expect(page.getByLabel('Nombres *')).toBeDisabled()
    release()
    await expect(page.getByLabel('Cédula *')).toBeEnabled()
    await expect(page.getByLabel('Cédula *')).toHaveValue('')
    await expect(page.getByLabel('Cédula *')).toBeFocused()
    await page.unroute(/\/coordinator-digit\/affiliates$/)
    await expectHealthy(page, w)
  })

  test('[coo-ayudantes] El coordinador ve a su ayudante (plegado) y el ayudante digita para él', async ({ page, context, browser }) => {
    test.skip(!helpers.named, 'necesita el ayudante de [car-ayudantes]')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const w = await enterAs(page, 'coordinator')
    await page.goto('/')
    await settle(page, 800)
    const card = page.getByRole('region', { name: 'Tus ayudantes para digitar' })
    const head = card.getByRole('button', { name: /Tus ayudantes para digitar · \d+/ })
    await expect(head).toHaveAttribute('aria-expanded', 'false')
    await head.click()
    await card.getByRole('listitem').filter({ hasText: 'Mariana Prueba' }).getByRole('button', { name: /Usuario y contraseña/ }).click()
    await expect(card.getByText(helpers.named.username)).toBeVisible()
    await card.getByRole('button', { name: 'Copiar' }).click()
    await expect(card.getByRole('button', { name: '✓ Copiado' })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(helpers.named.username)
    await expect(card.getByRole('link', { name: 'Mandar por WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=/)
    await expectHealthy(page, w)

    // El ayudante: «Digitas para …», los líderes de ese coordinador, y digita uno
    const h = await loginAs(helpers.named.username, helpers.named.password)
    const helperContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      baseURL: page.url().split('/#')[0],
    })
    const hp = await helperContext.newPage()
    const hw = await enterWith(hp, h.body.access_token, h.body.user)
    await hp.goto('/')
    await settle(hp, 800)
    await expect(hp.getByText(/^Digitas para /)).toBeVisible()
    await openLeader(hp, leader)
    const p = { cedula: cedulaOf(15, 44), firstName: 'DIGITADO', lastName: 'POR AYUDANTE' }
    const done = saved(hp, /\/coordinator-digit\/affiliates$/)
    await digit(hp, p)
    expect((await done).status()).toBeLessThan(300)
    helperTyped = p
    await expect(sent(hp).getByText(new RegExp(titleCase(fullName(p)), 'i'))).toBeVisible()
    await expectHealthy(hp, hw)
    await helperContext.close()
  })

  test('[coo-ayudante-foto] Con la foto obligatoria, el ayudante no digita a un líder sin foto ni si el coordinador no tiene la suya', async ({
    page,
    browser,
  }) => {
    test.skip(!helpers.named, 'necesita el ayudante de [car-ayudantes]')
    const s = await session('coordinator')
    const coordFirst = titleCase((await getOk(`/lookup/person/${s.user.personCedula}`, 'admin')).person.firstName.split(' ')[0])
    const noPhoto = await makeLeader(15, 2, s.user.personCedula)
    await allowDigit(s.user.personCedula, true)
    const h = await loginAs(helpers.named.username, helpers.named.password)
    const w = await enterWith(page, h.body.access_token, h.body.user)
    await page.goto('/')
    await settle(page, 800)
    await page.getByPlaceholder('Buscar líder por nombre o cédula…').fill(noPhoto.cedula)
    const row = page.getByRole('button', { name: new RegExp(titleCase(fullName(noPhoto))) })
    await expect(row.getByText(`📷 Le falta la foto · se la toma ${coordFirst}`)).toBeVisible()
    await row.click()
    const lacking = page.getByRole('region', { name: 'Le falta la foto' })
    await expect(lacking.getByRole('button', { name: 'Escoger otro líder' })).toBeVisible()
    await expect(page.getByLabel(/^(Tomar|Escoger) la foto de /)).toHaveCount(0)
    // Cuando el coordinador le toma la foto, el ayudante ya puede digitarle
    await putPersonPhoto(noPhoto.cedula, jpeg(1))
    await lacking.getByRole('button', { name: /revisar otra vez/ }).click()
    await expect(page.getByLabel('Cédula *')).toBeVisible()
    await expectHealthy(page, w)

    // Un coordinador que todavía no ha puesto su foto: su ayudante espera
    const c2 = await makeCoordinator(15, 3)
    const l2 = await makeLeader(15, 4, c2.cedula)
    await putPersonPhoto(l2.cedula, jpeg(2))
    await allowDigit(c2.cedula, true)
    const list = await ok('POST', '/coordinator-helpers', 'admin', { coordinator: c2.cedula, name: 'Ayudante Espera' })
    const h2 = list.helpers.find((x) => /Espera/i.test(x.name))
    const login2 = await loginAs(h2.username, h2.password)
    const other = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      baseURL: page.url().split('/#')[0],
    })
    const p2 = await other.newPage()
    const w2 = await enterWith(p2, login2.body.access_token, login2.body.user)
    await p2.goto('/')
    await settle(p2, 800)
    const l2Button = p2.getByRole('button', { name: new RegExp(titleCase(fullName(l2))) })
    await expect(p2.getByText(/todavía no ha puesto su foto/)).toBeVisible()
    await expect(l2Button).toHaveCount(0)
    await putPersonPhoto(c2.cedula, jpeg(0))
    await p2.getByRole('button', { name: /revisar otra vez/ }).click()
    try {
      await expect(l2Button).toBeVisible()
    } catch (err) {
      await test.info().attach('pantalla del ayudante', { body: await p2.screenshot({ fullPage: true }), contentType: 'image/png' })
      await p2.screenshot({ path: test.info().outputPath('ayudante-espera.png'), fullPage: true })
      throw err
    }
    await expectHealthy(p2, w2)
    await other.close()
    await ok('PATCH', '/coordinator-access/settings', 'admin', { photoRequired: false })
  })

  // Punto 39: el coordinador ve y maneja lo de su ayudante (quién lo digitó, «Corregir ahora»); el
  // verificador ve quién lo corrigió; el ayudante sigue viendo solo lo suyo y que su coordinador se lo corrigió
  test('[coo-equipo] El coordinador ve lo que digitó su ayudante, se lo corrige y el verificador ve quién lo corrigió', async ({ page }) => {
    test.skip(!helpers.named || !helperTyped, 'necesita lo que digitó el ayudante en [coo-ayudantes]')
    const s = await session('coordinator')
    await allowDigit(s.user.personCedula, false)
    const drafts = await getOk(`/coordinator-digit/leaders/${leader.cedula}/drafts`, 'coordinator')
    const typed = drafts.find((d) => d.cedula === helperTyped.cedula)
    expect(typed?.typedBy, 'el coordinador ve lo del ayudante, con su nombre').toMatchObject({ username: helpers.named.username, gone: false })
    await ok('POST', '/coordinator-verify/return', 'admin', { ids: [typed.id], fields: ['phone'] })

    const w = await enterAs(page, 'coordinator')
    await page.goto('/')
    await settle(page, 800)
    await expect(page.getByText(/para corregir: .*de Mariana/)).toBeVisible()
    await openLeader(page, leader)
    const row = sent(page).locator('li').filter({ hasText: new RegExp(titleCase(fullName(helperTyped)), 'i') })
    await expect(row.getByText('Lo digitó Mariana Prueba')).toBeVisible()
    await page.getByRole('button', { name: 'Corregir ahora' }).click()
    const sheet = page.getByRole('dialog', { name: 'Corregir lo devuelto' })
    await expect(sheet.getByText(/Lo digitó Mariana Prueba/)).toBeVisible()
    await sheet.getByLabel(/celular/i).first().fill('3005550144')
    const done = saved(page, /\/coordinator-digit\/drafts\/\d+$/, 'PATCH')
    await sheet.getByRole('button', { name: /^Guardar/ }).click()
    expect((await done).status()).toBeLessThan(300)
    await expectHealthy(page, w)

    const view = await getOk(`/coordinator-verify/drafts/${typed.id}`, 'admin')
    expect(view.record.corrected.correctedBy, 'al verificador le sale quién lo corrigió').toMatchObject({ role: 'coordinator' })
    const h = await loginAs(helpers.named.username, helpers.named.password)
    const own = await ok('GET', `/coordinator-digit/leaders/${leader.cedula}/drafts`, { token: h.body.access_token })
    expect(own.every((d) => d.typedBy === null), 'el ayudante ve solo lo suyo').toBe(true)
    expect(own.find((d) => d.id === typed.id)?.correctedBy, 'y que se lo corrigió su coordinador').toMatchObject({ role: 'coordinator' })
  })
})
