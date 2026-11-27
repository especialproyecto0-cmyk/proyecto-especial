import { expect, test } from '@playwright/test'
import { session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import {
  RUN,
  cedulaOf,
  enterAs,
  enterWith,
  expectHealthy,
  fullName,
  getOk,
  loginAs,
  makeLeader,
  ok,
  saved,
  ensureDigitizerQuota,
} from '../lib.mjs'

// Un digitador digita afiliados con foto en modo directo (la foto queda enseguida en su ficha) y en
// modo planilla (entra al integrarla, como foto de registro). Sin foto se guarda igual.

const photo = { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(FOTOS[2], 'base64') }
const titleCase = (t) => t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
const image = async (cedula) => getOk(`/person-photos/${cedula}/image`, 'admin')

async function openLeader(page, l) {
  await page.getByPlaceholder('Buscar líder o cédula…').fill(l.cedula)
  await page
    .getByRole('button', { name: new RegExp(titleCase(fullName(l)), 'i') })
    .first()
    .click()
}
async function digit(page, p, withPhoto) {
  await page.getByLabel('Cédula *').fill(p.cedula)
  await page.getByLabel('Nombres *').fill(p.firstName)
  await page.getByLabel('Apellidos *').fill(p.lastName)
  if (withPhoto) await page.getByLabel(/^Escoger la foto de /).setInputFiles(photo)
  const done = saved(page, /\/digitizer\/affiliates$/)
  await page.getByRole('button', { name: 'Guardar y seguir' }).click()
  expect((await done).status()).toBeLessThan(300)
}

test('[car-digitadorfoto] Un digitador digita con foto en modo directo y en planilla, y el Admin integra la planilla', async ({
  page,
  browser,
}) => {
  const s = await session('coordinator')
  const leader = await makeLeader(18, 1, s.user.personCedula)
  await ensureDigitizerQuota()
  const d = await ok('POST', '/digitizers', 'admin', { firstName: 'DIGITADORA', lastName: `FOTOS ${RUN}`, scope: { affiliates: true } })
  await ok('POST', `/digitizers/${d.personCedula ?? d.cedula}/assignments`, 'admin', { leaderCedulas: [leader.cedula] })
  const login = await loginAs(d.username, d.password)
  const people = [1, 2, 3].map((n) => ({
    cedula: cedulaOf(18, 10 + n),
    firstName: `CON DIGITADOR ${n}`,
    lastName: `QA ${RUN}`,
  }))

  // Modo directo: con foto, la foto queda enseguida en su ficha; sin foto se guarda igual. Con el modo planilla
  // apagado por el Super Admin entra directo (pasar de planilla a directo desde el Admin pide el código; punto 77)
  const admin = await session('admin')
  const campaignId = JSON.parse(Buffer.from(admin.token.split('.')[1], 'base64url').toString()).cid
  await ok('PATCH', `/platform/campaigns/${campaignId}/digitizer-sheets`, 'superadmin', { enabled: false })
  const w = await enterWith(page, login.body.access_token, login.body.user)
  await page.goto('/')
  await settle(page, 800)
  await openLeader(page, leader)
  await digit(page, people[0], true)
  await expect(page.getByText('📷 Con foto.')).toBeVisible({ timeout: 30_000 })
  await digit(page, people[1], false)
  expect((await image(people[0].cedula)).image, 'con foto en su ficha').toMatch(/^data:image\//)
  const inBase = (await getOk(`/affiliates/by-leader/${leader.cedula}`, 'admin')).map((a) => a.personCedula)
  expect(inBase).toEqual(expect.arrayContaining([people[0].cedula, people[1].cedula]))
  await expectHealthy(page, w)

  // Modo planilla (lo habilita el Super Admin y queda «En planilla» de una): no entra hasta integrar
  await ok('PATCH', `/platform/campaigns/${campaignId}/digitizer-sheets`, 'superadmin', { enabled: true })
  await page.goto('/')
  await settle(page, 800)
  await openLeader(page, leader)
  await digit(page, people[2], true)
  expect(
    (await getOk(`/affiliates/by-leader/${leader.cedula}`, 'admin')).some((a) => a.personCedula === people[2].cedula),
    'en planilla no entra todavía',
  ).toBe(false)

  // El Admin integra la planilla: entra con su foto de registro
  const adminContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: page.url().split('/#')[0] })
  const ap = await adminContext.newPage()
  const aw = await enterAs(ap, 'admin')
  await ap.goto('/#/digitadores')
  await settle(ap, 800)
  await ap.getByRole('tab', { name: /^Planillas/ }).click()
  await settle(ap)
  await ap
    .getByRole('checkbox', { name: new RegExp(`^Marcar la planilla de ${leader.firstName}`, 'i') })
    .first()
    .check()
  await ap.getByRole('button', { name: 'Integrar a la base' }).click()
  const dialog = ap.getByRole('dialog', { name: /^Integrar / })
  const done = saved(ap, /\/digitizers\/sheets\/\d+\/integrate$/)
  await dialog
    .getByRole('button', { name: /^Integrar/ })
    .last()
    .click()
  expect((await done).status()).toBeLessThan(300)
  expect(
    (await getOk(`/affiliates/by-leader/${leader.cedula}`, 'admin')).some((a) => a.personCedula === people[2].cedula),
    'entró al integrar',
  ).toBe(true)
  const registered = await image(people[2].cedula)
  expect(registered.image, 'con su foto').toMatch(/^data:image\//)
  expect(registered.kind).toBe('registro')
  await expectHealthy(ap, aw)
  await adminContext.close()
  // Como estaba: directo (el Super Admin apaga el modo planilla)
  await ok('PATCH', `/platform/campaigns/${campaignId}/digitizer-sheets`, 'superadmin', { enabled: false })
})
