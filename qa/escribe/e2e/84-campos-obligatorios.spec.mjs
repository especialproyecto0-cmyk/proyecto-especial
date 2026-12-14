import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import {
  PRIVATE,
  RUN,
  accountFor,
  cedulaOf,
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

// Punto 86: «Campos obligatorios al digitar afiliados» (Cargas › Digitadores › Equipo). Plegada en una línea;
// «Cambiar» pide el código de seguridad, y los interruptores van aparte para coordinadores y digitadores. El
// formulario no guarda sin lo pedido: «Falta el …» y «Para guardar falta: …». Queda en el Historial.
// En una campaña nueva de la copia (el cambio no toca a las demás pruebas). Con el código de seguridad: sin capturas.
test.use(PRIVATE)

const titleCase = (t) => t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
// Con pocos líderes la lista no trae buscador: se busca solo si está
async function searchIfThere(p, placeholder, text) {
  const box = p.getByPlaceholder(placeholder)
  if (await box.count()) await box.fill(text)
}

test('[dig-obligatorios] El Admin pide campos con el código de seguridad y el coordinador y el digitador no guardan sin ellos', async ({
  page,
  browser,
}) => {
  const camp = await makeCampaign('QA OBLIGATORIOS')
  const A = camp.admin
  expect(await ok('GET', '/digitizers/required-fields', A), 'sin nada pedido').toEqual({ coordinator: [], leader: [], digitizer: [] })

  // Sin el código, con un código malo o con otro rol, no
  const noCode = await request('PATCH', '/digitizers/required-fields', { token: A.token, body: { digitizer: ['phone'] } })
  expect(noCode.status, 'sin el código').toBe(400)
  const wrong = await request('POST', '/digitizers/required-fields/open', { token: A.token, body: { specialCode: `NO${RUN}` } })
  expect(wrong.status, 'con un código malo').toBe(400)
  const sup = await request('GET', '/digitizers/required-fields', { role: 'supervisor' })
  if (sup.status !== 401) expect(sup.status, 'el Supervisor no').toBe(403)

  // La gente: un coordinador que digita (sin la foto obligatoria) y una digitadora con su líder
  await ok('POST', '/groups', A, { code: `O${RUN}`, name: `GRUPO OBLIGATORIOS ${RUN}` })
  const c = await makeCoordinator(84, 1, { as: A })
  const l = await makeLeader(84, 11, c.cedula, { as: A })
  await ok('PATCH', '/coordinator-access/settings', A, { photoRequired: false })
  const until = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
  await ok('PATCH', '/coordinator-access', A, { cedulas: [c.cedula], set: { digitEnabled: true, digitUntil: until } })
  const coordinator = await accountFor(A, c.cedula, 'coordinator')
  await ok('PATCH', `/platform/campaigns/${camp.id}/digitizer-quota`, 'superadmin', { quota: 3 })
  await ok('PATCH', `/platform/campaigns/${camp.id}/digitizer-sheets`, 'superadmin', { enabled: false })
  const d = await ok('POST', '/digitizers', A, { firstName: 'DIGITADORA', lastName: `OBLIGATORIOS ${RUN}`, scope: { affiliates: true } })
  await ok('POST', `/digitizers/${d.personCedula ?? d.cedula}/assignments`, A, { leaderCedulas: [l.cedula] })
  const digitizer = await loginAs(d.username, d.password)

  // El Admin: plegada dice lo de hoy; «Cambiar» pide el código; cada interruptor guarda solo, con su aviso
  const w = await enterWith(page, A.token, A.user)
  await page.goto('/#/digitadores')
  await settle(page, 800)
  const card = page.getByRole('region', { name: 'Campos obligatorios al digitar afiliados' })
  await expect(card).toContainText('Coordinadores: ninguno · Líderes que digitan: ninguno · Digitadores: ninguno')
  await expect(card.getByRole('switch')).toHaveCount(0)
  await card.getByRole('button', { name: 'Cambiar ▾' }).click()
  const dialog = page.getByRole('dialog', { name: 'Cambiar los campos obligatorios' })
  await dialog.getByLabel('Código de seguridad de la campaña').fill(`NO${RUN}`)
  await dialog.getByRole('button', { name: 'Abrir' }).click()
  await expect(dialog.getByText(/Código de seguridad incorrecto/)).toBeVisible()
  await expect(card.getByRole('switch')).toHaveCount(0)
  await dialog.getByLabel('Código de seguridad de la campaña').fill(camp.code)
  await dialog.getByRole('button', { name: 'Abrir' }).click()
  await expect(dialog).toBeHidden()

  const phoneDig = card.getByRole('switch', { name: 'Celular obligatorio para los digitadores' })
  let done = saved(page, /\/digitizers\/required-fields$/, 'PATCH')
  await phoneDig.click()
  expect((await done).status()).toBeLessThan(300)
  await expect(phoneDig).toHaveAttribute('aria-checked', 'true')
  await expect(card.getByRole('status')).toHaveText(/Listo: desde ahora, los digitadores no pueden guardar un afiliado sin celular\./)
  const barrioCoord = card.getByRole('switch', { name: 'Barrio obligatorio para los coordinadores' })
  done = saved(page, /\/digitizers\/required-fields$/, 'PATCH')
  await barrioCoord.click()
  expect((await done).status()).toBeLessThan(300)
  await expect(barrioCoord).toHaveAttribute('aria-checked', 'true')
  await card.getByRole('button', { name: 'Cerrar ▴' }).click()
  await expect(card.getByRole('switch')).toHaveCount(0)
  await expect(card).toContainText('Coordinadores: barrio · Líderes que digitan: ninguno · Digitadores: celular')
  await expectHealthy(page, w, { allowApi: [/required-fields\/open/], allowRejected: [/required-fields\/open/] })
  expect(await ok('GET', '/digitizers/required-fields', A)).toEqual({ coordinator: ['neighborhood'], leader: [], digitizer: ['phone'] })
  const history = sqlCopy(
    `SELECT count(*) FROM public.sensitive_log WHERE "campaignId" = ${camp.id} AND title = 'Cambió los campos obligatorios al digitar afiliados'`,
  )
  expect(Number(history), 'cada cambio queda en el Historial').toBe(2)

  // El coordinador: «Barrio *»; sin barrio no guarda y dice qué falta; con barrio, sí
  const app = page.url().split('/#')[0]
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: app })
  const cp = await phone.newPage()
  const cw = await enterWith(cp, coordinator.token, coordinator.user)
  await cp.goto('/')
  await settle(cp, 800)
  await searchIfThere(cp, 'Buscar líder por nombre o cédula…', l.cedula)
  await cp.getByRole('button', { name: new RegExp(titleCase(fullName(l))) }).click()
  await expect(cp.getByLabel('Barrio *')).toBeVisible()
  await expect(cp.getByLabel('Teléfono celular *')).toHaveCount(0)
  const fromCoord = { cedula: cedulaOf(84, 21), firstName: 'CON BARRIO', lastName: `QA ${RUN}` }
  await cp.getByLabel('Cédula *').fill(fromCoord.cedula)
  await cp.getByLabel('Nombres *').fill(fromCoord.firstName)
  await cp.getByLabel('Apellidos *').fill(fromCoord.lastName)
  await cp.getByRole('button', { name: 'Guardar y seguir' }).click()
  await expect(cp.getByText('Falta el barrio')).toBeVisible()
  await expect(cp.getByRole('alert').filter({ hasText: 'Para guardar falta: barrio.' })).toBeVisible()
  await expect(cp.getByLabel('Barrio *')).toBeFocused()
  await cp.getByLabel('Barrio *').fill('EL PRADO')
  await expect(cp.getByText('Falta el barrio')).toHaveCount(0)
  done = saved(cp, /\/coordinator-digit\/affiliates$/)
  await cp.getByRole('button', { name: 'Guardar y seguir' }).click()
  expect((await done).status()).toBeLessThan(300)
  await expectHealthy(cp, cw)
  await phone.close()

  // La digitadora: «Teléfono celular *»; sin celular no guarda; con celular, sí
  const desk = await browser.newContext({ baseURL: app })
  const dp = await desk.newPage()
  const dw = await enterWith(dp, digitizer.body.access_token, digitizer.body.user)
  await dp.goto('/')
  await settle(dp, 800)
  await searchIfThere(dp, 'Buscar líder o cédula…', l.cedula)
  await dp
    .getByRole('button', { name: new RegExp(titleCase(fullName(l)), 'i') })
    .first()
    .click()
  await expect(dp.getByLabel('Teléfono celular *')).toBeVisible()
  await expect(dp.getByLabel('Barrio *')).toHaveCount(0)
  const fromDigitizer = { cedula: cedulaOf(84, 31), firstName: 'CON CELULAR', lastName: `QA ${RUN}` }
  await dp.getByLabel('Cédula *').fill(fromDigitizer.cedula)
  await dp.getByLabel('Nombres *').fill(fromDigitizer.firstName)
  await dp.getByLabel('Apellidos *').fill(fromDigitizer.lastName)
  await dp.getByRole('button', { name: 'Guardar y seguir' }).click()
  await expect(dp.getByText('Falta el celular')).toBeVisible()
  await expect(dp.getByRole('alert').filter({ hasText: 'Para guardar falta: celular.' })).toBeVisible()
  await dp.getByLabel('Teléfono celular *').fill('3001234567')
  done = saved(dp, /\/digitizer\/affiliates$/)
  await dp.getByRole('button', { name: 'Guardar y seguir' }).click()
  expect((await done).status()).toBeLessThan(300)
  await expectHealthy(dp, dw)
  await desk.close()

  const inBase = (await ok('GET', `/affiliates/by-leader/${l.cedula}`, A)).map((a) => a.personCedula)
  expect(inBase, 'lo de la digitadora entró a la base (lo del coordinador espera verificación)').toEqual(
    expect.arrayContaining([fromDigitizer.cedula]),
  )
})
