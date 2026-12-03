import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { RUN, accountFor, closeNotice, enterWith, expectHealthy, loginAs, makeCampaign, makeCoordinator, ok, saved } from '../lib.mjs'

// Punto 87: actividades para los coordinadores mismos (un kit), en una campaña nueva solo para esta prueba.
// La registra el mismo coordinador desde su usuario («Para ti · Subir mi foto»), la pedagoga que el Admin le
// repartió en esa actividad (aunque tenga «Solo Visitas»; no depende de Pedagogía › Asignaciones) o el Admin
// desde la oficina. Una vez por coordinador. Y «Qué ve cada pedagogo»: sin tocar «Solo Visitas», varios a la vez.
test.describe.configure({ mode: 'serial' })

const F = 87
const S = {}
const call = (method, path, who, body) => request(method, path, { token: who.token, body })
const JPEG = Buffer.from(FOTOS[0], 'base64')
const photoFile = join(tmpdir(), `qa-kit-${RUN}.jpg`)
let marks = 0
const mark = () => `qa${RUN}k${(marks += 1)}${Date.now().toString(36)}`
const titleCase = (t) => t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
const nameOf = (c) => titleCase(`${c.firstName} ${c.lastName}`)

// La foto como la sube el celular: permiso firmado y directo al simulador de Amazon
async function sendToAmazon(target) {
  const form = new FormData()
  for (const [k, v] of Object.entries(target.fields)) form.append(k, v)
  form.append('file', new Blob([JPEG], { type: 'image/jpeg' }))
  const r = await fetch(target.url, { method: 'POST', body: form })
  if (!r.ok) throw new Error(`Amazon de prueba: HTTP ${r.status}`)
}
async function register(who, id, cedula) {
  const m = mark()
  const t = await call('GET', `/activities/mine/${id}/photo-ticket?leader=${encodeURIComponent(cedula)}&mark=${m}`, who)
  if (t.status !== 200) return t
  await sendToAmazon(t.data.photo)
  await sendToAmazon(t.data.thumb)
  return call('POST', `/activities/mine/${id}/deliveries`, who, { clientId: m, leaderCedula: cedula, photoPath: t.data.key })
}
async function fromOffice(id, cedula, note = '') {
  const m = mark()
  const t = await call('GET', `/activities/${id}/office-ticket?coordinator=${encodeURIComponent(cedula)}&mark=${m}`, S.C.admin)
  if (t.status !== 200) return t
  await sendToAmazon(t.data.photo)
  await sendToAmazon(t.data.thumb)
  return call('POST', `/activities/${id}/office-deliveries`, S.C.admin, { clientId: m, leaderCedula: cedula, photoPath: t.data.key, note })
}
const summary = async (id) => (await ok('GET', `/activities/${id}`, S.C.admin)).summary
const viewOf = async (userId) => (await ok('GET', '/activities/pedagogos', S.C.admin)).find((p) => p.userId === userId)?.view

async function newPedagogo(lastName) {
  const p = await ok('POST', '/users/pedagogos', S.C.admin, { firstName: 'PEDAGOGA', lastName: `${lastName} ${RUN}` })
  const l = await loginAs(p.username, p.password)
  const cedula = l.body.user.personCedula
  const userId = (await ok('GET', '/activities/pedagogos', S.C.admin)).find((x) => x.cedula === cedula)?.userId
  return { token: l.body.access_token, user: l.body.user, userId, cedula }
}

test.beforeAll(async () => {
  writeFileSync(photoFile, JPEG)
  S.C = await makeCampaign('KIT COORDINADORES')
  const A = S.C.admin
  await ok('POST', '/groups', A, { code: `K${RUN}`, name: `GRUPO KIT ${RUN}` })
  S.c = {}
  for (const n of [1, 2, 3, 4]) S.c[n] = await makeCoordinator(F, n, { as: A })
  S.coord1 = await accountFor(A, S.c[1].cedula, 'coordinator')
  S.coord2 = await accountFor(A, S.c[2].cedula, 'coordinator')
  S.ped = await newPedagogo('KIT')
  S.ped2 = await newPedagogo('OTRA')
})

test('[act-coordinadores] [act-repartir] [act-vistas] Para coordinadores: él mismo, la pedagoga repartida o la oficina, una vez', async () => {
  const A = S.C.admin
  // Sin tocar, los pedagogos tienen «Solo Visitas»
  expect(await viewOf(S.ped.userId)).toBe('visits')

  // Crear: a los coordinadores (los 4), cada uno la registra él mismo
  expect((await call('POST', '/activities', A, { name: 'Kit', to: 'otros', scope: 'all' })).status).toBe(400)
  expect((await call('POST', '/activities', A, { name: 'Kit', to: 'coordinators' })).status).toBe(400)
  S.kit = await ok('POST', '/activities', A, {
    name: `Kit ${RUN}`,
    description: 'Chaleco y gorra',
    to: 'coordinators',
    self: true,
    scope: 'all',
  })
  expect(S.kit).toMatchObject({ target: 'coordinators', self: true, total: 4, delivered: 0 })
  expect((await ok('GET', '/activities', A)).find((x) => x.id === S.kit.id)).toMatchObject({ target: 'coordinators', total: 4 })

  // Al coordinador le sale «Para ti»; a la pedagoga sin reparto, nada (tiene «Solo Visitas»)
  const mine1 = await ok('GET', '/activities/mine', S.coord1)
  expect(mine1.activities.find((x) => x.id === S.kit.id)).toMatchObject({
    target: 'coordinators',
    delivery: null,
    me: { cedula: S.c[1].cedula },
  })
  expect(await ok('GET', '/activities/mine', S.ped)).toEqual({ view: 'visits', activities: [] })

  // Repartir: a la pedagoga, el coordinador 2 (uno que no existe se salta); solo el Admin
  expect(
    (await call('PATCH', `/activities/${S.kit.id}/handout`, S.coord1, { coordinators: [S.c[2].cedula], pedagogo: S.ped.cedula })).status,
  ).toBe(403)
  expect(
    (await call('PATCH', `/activities/${S.kit.id}/handout`, A, { coordinators: [S.c[2].cedula], pedagogo: S.c[3].cedula })).status,
  ).toBe(400)
  expect(
    await ok('PATCH', `/activities/${S.kit.id}/handout`, A, { coordinators: [S.c[2].cedula, '9999999999'], pedagogo: S.ped.cedula }),
  ).toMatchObject({
    changed: 1,
    skipped: 1,
  })
  // Ahora sí le sale, aunque siga con «Solo Visitas», con solo ese coordinador
  const mineP = await ok('GET', '/activities/mine', S.ped)
  expect(mineP.view).toBe('visits')
  expect(mineP.activities).toHaveLength(1)
  expect(mineP.activities[0]).toMatchObject({ id: S.kit.id, target: 'coordinators', total: 1, delivered: 0 })
  const list = await ok('GET', `/activities/mine/${S.kit.id}/leaders`, S.ped)
  expect(list.rows.map((r) => r.cedula)).toEqual([S.c[2].cedula])
  expect((await call('GET', `/pedagogy/my-leaders`, S.ped)).status).toBe(200)

  // Cada uno lo suyo
  expect((await register(S.ped, S.kit.id, S.c[1].cedula)).status).toBe(403)
  expect((await register(S.coord1, S.kit.id, S.c[2].cedula)).status).toBe(403)
  expect((await register(S.coord1, S.kit.id, S.c[1].cedula)).status).toBe(201)
  expect((await register(S.ped, S.kit.id, S.c[2].cedula)).status).toBe(201)
  // Una vez por coordinador: al coordinador 2 le dice quién se le adelantó
  const late = await register(S.coord2, S.kit.id, S.c[2].cedula)
  expect(late.status).toBe(409)
  expect(late.data.message).toMatch(/^Ya la registró PEDAGOGA KIT/)
  const mine2 = (await ok('GET', '/activities/mine', S.coord2)).activities.find((x) => x.id === S.kit.id)
  expect(mine2.delivery).toMatchObject({ byMe: false, byRole: 'pedagogo', note: null })

  // Desde la oficina, a cualquiera de la actividad (no a quien ya la tiene)
  expect((await fromOffice(S.kit.id, S.c[1].cedula)).status).toBe(409)
  expect((await fromOffice(S.kit.id, S.c[3].cedula, 'Lo recogió en la sede')).status).toBe(201)
  expect(await summary(S.kit.id)).toMatchObject({
    total: 4,
    delivered: 3,
    missing: 1,
    bySelf: 1,
    byPedagogos: 1,
    byOffice: 1,
    handedOut: 1,
    unassigned: 3,
  })

  // La lista de «Repartir» con sus filtros
  const all = await ok('GET', `/activities/${S.kit.id}/handout`, A)
  expect(all.total).toBe(4)
  expect(all.rows.find((r) => r.cedula === S.c[3].cedula).delivery).toMatchObject({ byRole: 'admin', note: 'Lo recogió en la sede' })
  expect((await ok('GET', `/activities/${S.kit.id}/handout?state=missing`, A)).rows.map((r) => r.cedula)).toEqual([S.c[4].cedula])
  expect((await ok('GET', `/activities/${S.kit.id}/handout?state=unassigned`, A)).total).toBe(3)
  expect((await call('GET', `/activities/${S.kit.id}/handout`, S.coord1)).status).toBe(403)

  // «Traer lo de Pedagogía»: solo a los que no tienen pedagoga en la actividad; Pedagogía no cambia
  await ok('POST', '/pedagogy/assignments', A, { pedagogoCedula: S.ped2.cedula, coordinatorCedula: S.c[4].cedula })
  await ok('POST', '/pedagogy/assignments', A, { pedagogoCedula: S.ped2.cedula, coordinatorCedula: S.c[2].cedula })
  expect(await ok('POST', `/activities/${S.kit.id}/handout/from-pedagogy`, A)).toMatchObject({ filled: 1, handedOut: 2 })
  const after = await ok('GET', `/activities/${S.kit.id}/handout`, A)
  expect(after.rows.find((r) => r.cedula === S.c[2].cedula).pedagogoCedula, 'el que ya tenía, igual').toBe(S.ped.cedula)
  expect(after.rows.find((r) => r.cedula === S.c[4].cedula).pedagogoCedula).toBe(S.ped2.cedula)

  // El Excel y la ficha del coordinador
  const xlsx = await call('GET', `/activities/${S.kit.id}/export.xlsx`, A)
  expect(xlsx.status).toBe(200)
  const ficha = await ok('GET', `/activities/leader/${S.c[3].cedula}`, A)
  expect(ficha.find((r) => r.id === S.kit.id)).toMatchObject({ target: 'coordinators', delivered: true, deliveredByRole: 'admin' })

  // Sin «él mismo», al coordinador ya no le sale
  await ok('PATCH', `/activities/${S.kit.id}`, A, { self: false })
  expect((await ok('GET', '/activities/mine', S.coord1)).activities.some((x) => x.id === S.kit.id)).toBe(false)
  await ok('PATCH', `/activities/${S.kit.id}`, A, { self: true })

  // Qué ve cada pedagogo: varios de una vez, en el Historial
  expect(await ok('PATCH', '/activities/pedagogos/views', A, { userIds: [S.ped.userId, S.ped2.userId], view: 'both' })).toEqual({
    changed: 2,
    view: 'both',
  })
  expect(await viewOf(S.ped2.userId)).toBe('both')
  expect(JSON.stringify(await ok('GET', '/history?kind=cuenta', A))).toContain('Cambió lo que ven en el celular 2 pedagogos de líderes')
  await ok('PATCH', '/activities/pedagogos/views', A, { userIds: [S.ped.userId, S.ped2.userId], view: 'visits' })
})

test('[act-repartir] [act-vistas] En el computador: crear, repartir a varios y registrar desde la oficina', async ({ page }) => {
  const w = await enterWith(page, S.C.admin.token, S.C.admin.user)
  await page.goto('/#/actividades')
  await settle(page, 800)

  // Para líderes, si ningún pedagogo ve «Actividades», lo dice y se las prende ahí mismo
  await page.getByRole('button', { name: '+ Nueva actividad' }).click()
  await expect(page.getByText('Ningún pedagogo ve «Actividades» en su celular:')).toBeVisible()
  let done = saved(page, /\/activities\/pedagogos\/views$/, 'PATCH')
  await page.getByRole('button', { name: 'Prendérselas a los 2' }).click()
  expect((await done).status()).toBeLessThan(300)
  expect(await closeNotice(page)).toContain('Listo: los 2 pedagogos ya ven «Actividades» en el celular.')
  await expect(page.getByText('Ningún pedagogo ve «Actividades» en su celular:')).toHaveCount(0)
  expect(await viewOf(S.ped.userId)).toBe('both')
  await ok('PATCH', '/activities/pedagogos/views', S.C.admin, { userIds: [S.ped.userId, S.ped2.userId], view: 'visits' })

  // A los coordinadores: crear y repartir
  await page.getByRole('button', { name: 'A los coordinadores' }).click()
  await expect(page.getByText('Cada coordinador, desde su usuario')).toBeVisible()
  await page.getByPlaceholder('Ej. Kit de campaña diciembre').fill(`Gorras ${RUN}`)
  done = saved(page, /\/activities$/)
  await page.getByRole('button', { name: 'Crear y repartir' }).click()
  const created = await (await done).json()
  await expect(page.getByRole('heading', { name: `Gorras ${RUN}` })).toBeVisible()
  const repartir = page.getByRole('region', { name: 'Repartir' })
  await expect(repartir.getByText('Repartir: quién se la registra a cada coordinador')).toBeVisible()

  // Varios a la vez: los coordinadores 1 y 4 a la pedagoga
  await repartir.getByRole('checkbox', { name: `Escoger a ${nameOf(S.c[1])}` }).check()
  await repartir.getByRole('checkbox', { name: `Escoger a ${nameOf(S.c[4])}` }).check()
  await repartir.getByLabel('Pedagoga para los escogidos').selectOption({ label: `Pedagoga Kit ${RUN}` })
  done = saved(page, /\/handout$/, 'PATCH')
  await repartir.getByRole('button', { name: 'Aplicar' }).click()
  expect((await done).status()).toBeLessThan(300)
  expect(await closeNotice(page)).toContain('Listo: 2 coordinadores quedan con Pedagoga Kit')
  const handout = await ok('GET', `/activities/${created.id}/handout?state=unassigned`, S.C.admin)
  expect(handout.rows.map((r) => r.cedula).sort()).toEqual([S.c[2].cedula, S.c[3].cedula].sort())

  // «Registrar» desde la oficina, con la foto
  const row = repartir.getByRole('listitem').filter({ hasText: nameOf(S.c[2]) })
  await row.getByRole('button', { name: 'Registrar' }).click()
  const sheet = page.getByRole('dialog', { name: 'Registrar desde la oficina' })
  await sheet.getByRole('button', { name: 'Guardar' }).click()
  await expect(sheet.getByText('Escoge la foto.')).toBeVisible()
  await sheet.getByLabel(/de la galería/).setInputFiles(photoFile)
  done = saved(page, /\/office-deliveries$/)
  await sheet.getByRole('button', { name: 'Guardar' }).click()
  expect((await done).status()).toBe(201)
  expect(await closeNotice(page)).toContain('quedó registrada')
  await expect(repartir.getByRole('listitem').filter({ hasText: nameOf(S.c[2]) })).toContainText('Registrada')
  expect(await summary(created.id)).toMatchObject({ delivered: 1, byOffice: 1, handedOut: 2 })
  await expectHealthy(page, w)

  // Pedagogía › Asignaciones: el conteo y cambiar a varios
  await page.goto('/#/pedagogia/lideres')
  await settle(page, 800)
  const card = page.getByRole('region', { name: 'Qué ve cada pedagogo' })
  await expect(card.getByRole('button', { name: 'Solo Visitas 2' })).toBeVisible()
  await card.getByRole('checkbox', { name: 'Escoger a todos' }).check()
  await card.getByLabel('Qué van a ver los escogidos').selectOption('activities')
  done = saved(page, /\/activities\/pedagogos\/views$/, 'PATCH')
  await card.getByRole('button', { name: 'Cambiar' }).click()
  expect((await done).status()).toBeLessThan(300)
  expect(await closeNotice(page)).toContain('Listo: 2 pedagogos quedan en «Solo Actividades».')
  await expect(card.getByRole('button', { name: 'Solo Actividades 2' })).toBeVisible()
  await expect(card).toContainText(`Gorras ${RUN} · 2 coordinadores`)
  await expectHealthy(page, w)
  await ok('PATCH', '/activities/pedagogos/views', S.C.admin, { userIds: [S.ped.userId, S.ped2.userId], view: 'visits' })
  S.gorras = created
})

test('[act-coordinadores] [act-repartir] En el celular: «Para ti» del coordinador y la pedagoga con «Solo Visitas»', async ({
  browser,
}) => {
  // El coordinador 4 no la tiene: «Para ti · Subir mi foto» (la de Gorras; la del Kit también le sale)
  const app = test.info().project.use.baseURL
  const phone = () => browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: app })
  const ctx = await phone()
  const c4 = await accountFor(S.C.admin, S.c[4].cedula, 'coordinator')
  const cp = await ctx.newPage()
  const cw = await enterWith(cp, c4.token, c4.user)
  await cp.goto('/#/actividades')
  await settle(cp, 800)
  const kit = cp.getByRole('region', { name: `Para ti: Kit ${RUN}` })
  await expect(kit).toBeVisible()
  await kit.getByRole('button', { name: 'Subir mi foto' }).click()
  const sheet = cp.getByRole('dialog', { name: 'Subir mi foto' })
  await sheet.getByRole('button', { name: 'Guardar' }).click()
  await expect(sheet.getByText('Toma o escoge tu foto.')).toBeVisible()
  await sheet.getByLabel('Escoger tu foto de la galería').setInputFiles(photoFile)
  const done = saved(cp, new RegExp(`/activities/mine/${S.kit.id}/deliveries$`))
  await sheet.getByRole('button', { name: 'Guardar' }).click()
  expect((await done).status()).toBe(201)
  await expect(kit).toContainText('La registraste tú', { timeout: 20_000 })
  await expectHealthy(cp, cw)
  await ctx.close()

  // La pedagoga (Solo Visitas) ve «Actividades» con los coordinadores que le repartieron en Gorras
  const ctx2 = await phone()
  const pp = await ctx2.newPage()
  const pw = await enterWith(pp, S.ped.token, S.ped.user)
  await pp.goto('/#/actividades')
  await settle(pp, 800)
  await expect(pp.getByRole('tab', { name: 'Actividades' })).toBeVisible()
  await expect(pp.getByText('coordinadores que te tocan ya la tienen')).toBeVisible()
  await expect(pp.getByRole('button', { name: 'Registrar' }).first()).toBeVisible()
  await expectHealthy(pp, pw)
  await ctx2.close()
})
