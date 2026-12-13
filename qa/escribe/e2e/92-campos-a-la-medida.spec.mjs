import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { ficha, settle } from '../../e2e/lib.mjs'
import {
  PRIVATE,
  RUN,
  accountFor,
  enterWith,
  expectHealthy,
  fullName,
  loginAs,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  saved,
  sqlCopy,
} from '../lib.mjs'

// Punto 92: los campos obligatorios a la medida de cada persona (coordinador con su ayudante, líder que
// digita y digitador), la columna «Líderes que digitan», el nombre que abre la ficha, los nombres con
// mayúscula inicial, y qué pasa con los líderes que digitan al suspender a su coordinador (y su ayudante).
// En una campaña nueva de la copia. Con el código de seguridad: sin capturas.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const FILE = 92
const titleCase = (t) => t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
const inDays = (days) => new Date(Date.now() + days * 24 * 3600 * 1000).toISOString()
const sheetWith = (page, title) => page.getByRole('dialog').filter({ has: page.getByText(title) })
const meOf = async (path, token) => (await request('GET', path, { token })).data

let camp // la campaña nueva
let A // su Admin
let c // el coordinador (digita, con un ayudante)
let l1 // su líder que digita
let helper // { token } del ayudante
let leader // { token } del líder

async function openDigitizers(page, tab) {
  await page.goto('/#/digitadores')
  await settle(page, 800)
  if (tab) {
    await page.getByRole('tab', { name: tab }).click()
    await settle(page)
  }
}

// La ventana «Campos obligatorios para …»: escoge en cada campo y guarda con el código
async function chooseFields(page, title, choices) {
  const sheet = sheetWith(page, title)
  await expect(sheet).toBeVisible()
  for (const [field, choice] of Object.entries(choices)) {
    await sheet.getByRole('group', { name: field, exact: true }).getByRole('radio', { name: choice, exact: true }).check()
  }
  await sheet.getByLabel('Código de seguridad de la campaña').fill(camp.code)
  const done = saved(page, /\/digitizers\/required-fields\/people$/)
  await sheet.getByRole('button', { name: /^Guardar/ }).click()
  expect((await done).status()).toBeLessThan(300)
  await expect(sheet).toBeHidden()
}

test('[dig-medida] Campos a la medida del coordinador (y su ayudante), del líder que digita y del digitador', async ({ page }) => {
  camp = await makeCampaign('QA A LA MEDIDA')
  A = camp.admin
  expect(await ok('GET', '/digitizers/required-fields', A), 'nace sin nada pedido y con la columna de líderes').toEqual({
    coordinator: [],
    leader: [],
    digitizer: [],
  })

  // Lo de todos: barrio a coordinadores y líderes, celular a los digitadores
  await ok('PATCH', '/digitizers/required-fields', A, {
    specialCode: camp.code,
    coordinator: ['neighborhood'],
    leader: ['neighborhood'],
    digitizer: ['phone'],
  })

  // Sin el código, un grupo que no existe o un campo que no se puede pedir: no; otro rol: no
  const body = { group: 'coordinator', cedulas: ['123456'], fields: { phone: 'require' } }
  expect((await request('POST', '/digitizers/required-fields/people', { token: A.token, body })).status, 'sin el código').toBe(400)
  const badGroup = await request('POST', '/digitizers/required-fields/people', {
    token: A.token,
    body: { ...body, group: 'visor', specialCode: camp.code },
  })
  expect(badGroup.status, 'un grupo que no existe').toBe(400)
  const badField = await request('POST', '/digitizers/required-fields/people', {
    token: A.token,
    body: { ...body, fields: { email: 'require' }, specialCode: camp.code },
  })
  expect(badField.status, 'un campo que no se puede pedir').toBe(400)
  const sup = await request('GET', '/digitizers/required-fields/people', { role: 'supervisor' })
  if (sup.status !== 401) expect(sup.status, 'el Supervisor no').toBe(403)

  // La gente: un coordinador que digita con su ayudante, su líder que digita y un digitador
  await ok('POST', '/groups', A, { code: `M${RUN}`, name: `GRUPO A LA MEDIDA ${RUN}` })
  c = await makeCoordinator(FILE, 1, { as: A })
  l1 = await makeLeader(FILE, 11, c.cedula, { as: A })
  await ok('PATCH', '/coordinator-access/settings', A, { photoRequired: false })
  await ok('PATCH', '/coordinator-access', A, { cedulas: [c.cedula], set: { digitEnabled: true, digitUntil: inDays(7) } })
  c.account = await accountFor(A, c.cedula, 'coordinator')
  const helpers = await ok('POST', '/coordinator-helpers', A, { coordinator: c.cedula, name: 'AYUDA MEDIDA' })
  const h = helpers.helpers.find((x) => x.name.includes('AYUDA'))
  const hLogin = await loginAs(h.username, h.password)
  expect(hLogin.status, 'el ayudante entra').toBeLessThan(300)
  helper = { token: hLogin.body.access_token }
  await ok('PATCH', '/leader-digit', A, { cedulas: [l1.cedula], action: 'on', until: 'coordinator' })
  leader = await accountFor(A, l1.cedula, 'leader')
  await ok('PATCH', `/platform/campaigns/${camp.id}/digitizer-quota`, 'superadmin', { quota: 3 })
  await ok('PATCH', `/platform/campaigns/${camp.id}/digitizer-sheets`, 'superadmin', { enabled: false })
  const d = await ok('POST', '/digitizers', A, { firstName: 'DIGITADORA', lastName: `MEDIDA ${RUN}`, scope: { affiliates: true } })
  const dLogin = await loginAs(d.username, d.password)

  // Coordinadores: marcarlo y «Campos obligatorios…»: sin barrio y con celular (vale para su ayudante)
  const w = await enterWith(page, A.token, A.user)
  await openDigitizers(page, 'Coordinadores')
  await page.getByRole('checkbox', { name: new RegExp(`^Marcar a ${fullName(c)}$`, 'i') }).check()
  await page.getByRole('button', { name: 'Campos obligatorios…' }).click()
  await chooseFields(page, 'Campos obligatorios para 1 coordinador', { Barrio: 'No pedirlo', Celular: 'Pedirlo' })
  await expect(page.getByText('Listo: 1 coordinador queda con sus campos a su medida (sin barrio · con celular).')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Campos obligatorios a su medida: sin barrio · con celular/ })).toBeVisible()
  expect((await meOf('/coordinator-digit/me', c.account.token)).requiredFields, 'el coordinador').toEqual(['phone'])
  expect((await meOf('/coordinator-digit/me', helper.token)).requiredFields, 'su ayudante, igual que él').toEqual(['phone'])

  // Líderes que digitan: su nombre con mayúscula inicial y que abre la ficha; a su medida, con la foto
  await openDigitizers(page, 'Líderes que digitan')
  await page.getByPlaceholder('Buscar líder por nombre, cédula o usuario…').fill(l1.cedula)
  const row = page.getByRole('row').filter({ hasText: new RegExp(titleCase(fullName(l1)), 'i') })
  await expect(row).toContainText(titleCase(fullName(l1)))
  await expect(row).toContainText('Como todos')
  await row.getByRole('button', { name: new RegExp(`^Cambiar los campos obligatorios de `) }).click()
  await chooseFields(page, 'Campos obligatorios para 1 líder', { 'Foto del afiliado': 'Pedirlo' })
  await expect(row).toContainText('A su medida')
  await expect(row).toContainText('con foto')
  expect((await meOf('/coordinator-digit/me', leader.token)).requiredFields, 'el líder: lo de su columna más la foto').toEqual([
    'neighborhood',
    'photo',
  ])
  await page.getByRole('button', { name: /^Campos a su medida/ }).click()
  await expect(page.getByRole('row').filter({ hasText: new RegExp(titleCase(fullName(l1)), 'i') })).toBeVisible()
  await row.getByRole('button', { name: titleCase(fullName(l1)), exact: true }).click()
  await expect(ficha(page)).toBeVisible()
  await expect(ficha(page)).toContainText(l1.cedula)
  await page.keyboard.press('Escape')
  await expect(ficha(page)).toBeHidden()

  // Equipo: «Cambiar» en la tarjeta de la digitadora: el celular no se le pide
  await openDigitizers(page, 'Equipo')
  await page.getByRole('button', { name: /^Cambiar los campos obligatorios de / }).click()
  await chooseFields(page, 'Campos obligatorios para 1 digitador', { Celular: 'No pedirlo' })
  expect((await meOf('/digitizer/me', dLogin.body.access_token)).requiredFields, 'la digitadora').toEqual([])

  // La tarjeta plegada cuenta los 3 y con «Ver» los muestra; «Volver a lo de todos» a la digitadora
  const card = page.getByRole('region', { name: 'Campos obligatorios al digitar afiliados' })
  await expect(card).toContainText('Líderes que digitan: barrio')
  await expect(card).toContainText('A la medida de cada persona · 3')
  await card.getByRole('button', { name: 'Ver' }).click()
  const dialog = page.getByRole('dialog', { name: 'Cambiar los campos obligatorios' })
  await dialog.getByLabel('Código de seguridad de la campaña').fill(camp.code)
  await dialog.getByRole('button', { name: 'Abrir' }).click()
  await expect(dialog).toBeHidden()
  const own = card.getByRole('listitem').filter({ hasText: 'Digitadora Medida' })
  await expect(own).toContainText('No se le pide: celular')
  const back = saved(page, /\/digitizers\/required-fields\/people$/)
  await own.getByRole('button', { name: 'Volver a lo de todos' }).click()
  expect((await back).status()).toBeLessThan(300)
  await expect(card.getByText(/vuelve a lo de todos\./)).toBeVisible()
  expect((await meOf('/digitizer/me', dLogin.body.access_token)).requiredFields, 'otra vez como todos').toEqual(['phone'])
  await expectHealthy(page, w, { allowApi: [/required-fields\/open/], allowRejected: [/required-fields\/open/] })

  // El Historial: con nombres y sin cédulas
  const titles = sqlCopy(
    `SELECT string_agg(title, ' | ' ORDER BY id) FROM public.sensitive_log WHERE "campaignId" = ${camp.id} AND title LIKE '%a su medida%' OR ("campaignId" = ${camp.id} AND title LIKE 'Volvió a lo de todos%')`,
  )
  expect(titles).toContain('Le puso campos obligatorios a su medida a')
  expect(titles).toContain('Volvió a lo de todos los campos obligatorios de')
  expect(titles).not.toMatch(/\d{6,}/)
})

test('[cre-suspender-coordinador] Al suspender a un coordinador pregunta qué hacer con sus líderes que digitan; su ayudante se corta', async ({
  page,
}) => {
  test.skip(!c?.account || !helper || !leader, 'necesita la gente de [dig-medida]')
  const w = await enterWith(page, A.token, A.user)
  const suspend = async (choice) => {
    await page.goto('/#/credenciales')
    await settle(page, 800)
    await page.getByPlaceholder('Buscar por nombre, cédula o usuario...').fill(c.account.username)
    await page.getByRole('row').filter({ hasText: c.account.username }).getByRole('button', { name: 'Suspender' }).click()
    const ask = page.getByRole('dialog', { name: /^¿Suspender a / })
    await expect(ask).toContainText('1 de sus líderes puede digitar su propia gente. ¿Qué hacemos con él?')
    await expect(ask.getByRole('button', { name: 'Suspender' })).toBeDisabled()
    await ask.getByRole('radio', { name: new RegExp(choice) }).check()
    const done = saved(page, /\/users\/suspend$/)
    await ask.getByRole('button', { name: 'Suspender' }).click()
    expect((await done).status()).toBeLessThan(300)
    await expect(ask).toBeHidden()
  }

  // «Que sigan digitando»: el líder sigue; en su pestaña, el aviso y la etiqueta. El ayudante, cortado.
  await suspend('Que sigan digitando')
  expect((await meOf('/coordinator-digit/me', leader.token)).digit, 'el líder sigue').toBe('open')
  const cut = await request('GET', '/coordinator-digit/me', { token: helper.token })
  expect(cut.status, 'el ayudante, cortado').toBe(403)
  expect(cut.data.message).toBe('Tu coordinador está suspendido: no puedes digitar hasta que el admin lo reactive.')
  await openDigitizers(page, 'Líderes que digitan')
  const warn = page.getByRole('status').filter({ hasText: 'sigue digitando aunque su coordinador está suspendido' })
  await expect(warn).toContainText('1 líder')
  await warn.getByRole('button', { name: 'Ver' }).click()
  const row = page.getByRole('row').filter({ hasText: new RegExp(titleCase(fullName(l1)), 'i') })
  await expect(row).toContainText('Su coordinador está suspendido')
  await expect(row.getByRole('button', { name: titleCase(fullName(c)), exact: true })).toBeVisible()

  // Al reactivarlo, el ayudante vuelve solo
  await ok('POST', '/users/reactivate', A, { cedulas: [c.cedula] })
  expect((await request('GET', '/coordinator-digit/me', { token: helper.token })).status, 'el ayudante vuelve').toBe(200)

  // «Apagarles digitar también»: el líder ya no puede, y al reactivarlo no se le vuelve a prender
  await suspend('Apagarles digitar también')
  await expect(page.getByText('Su líder ya no puede digitar.')).toBeVisible()
  expect((await meOf('/coordinator-digit/me', leader.token)).digit, 'apagado con su coordinador').toBe('off')
  await ok('POST', '/users/reactivate', A, { cedulas: [c.cedula] })
  expect((await meOf('/coordinator-digit/me', leader.token)).digit, 'no se prende solo').toBe('off')
  const titles = sqlCopy(`SELECT count(*) FROM public.sensitive_log WHERE "campaignId" = ${camp.id} AND title LIKE 'Les apagó digitar a los líderes de %'`)
  expect(Number(titles), 'queda en el Historial').toBe(1)
  await expectHealthy(page, w)
})
