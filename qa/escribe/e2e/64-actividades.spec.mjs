import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { RUN, accountFor, enterWith, expectHealthy, loginAs, makeCampaign, makeCoordinator, makeLeader, ok, sqlCopy } from '../lib.mjs'

// «Actividades» con los líderes (docs/contexto.md, punto 64; ADR 0016), en una campaña nueva solo para
// esta prueba: el Admin crea y cierra; el coordinador y la pedagoga entregan con foto, solo a sus
// líderes y una vez por líder; corregir, borrar con motivo, la ficha, el líder eliminado, qué ve la
// pedagoga y la Edil. Lo del celular (cámara o galería, sin señal) está en 65-actividades.celular.
test.describe.configure({ mode: 'serial' })

const F = 64
const S = {}
const call = (method, path, who, body) => request(method, path, { token: who.token, body })
const JPEG = Buffer.from(FOTOS[0], 'base64')
let marks = 0
const mark = () => `qa${RUN}x${(marks += 1)}${Date.now().toString(36)}`

// La foto como la sube el celular: permiso firmado y directo al simulador de Amazon
async function sendToAmazon(target) {
  const form = new FormData()
  for (const [k, v] of Object.entries(target.fields)) form.append(k, v)
  form.append('file', new Blob([JPEG], { type: 'image/jpeg' }))
  const r = await fetch(target.url, { method: 'POST', body: form })
  if (!r.ok) throw new Error(`Amazon de prueba: HTTP ${r.status}`)
}
async function photo(who, id, leader, m) {
  const t = await call('GET', `/activities/mine/${id}/photo-ticket?leader=${encodeURIComponent(leader)}&mark=${m}`, who)
  if (t.status !== 200) return { status: t.status, data: t.data }
  await sendToAmazon(t.data.photo)
  await sendToAmazon(t.data.thumb)
  return { status: 200, key: t.data.key }
}
async function deliver(who, id, leader, note = '') {
  const m = mark()
  const up = await photo(who, id, leader, m)
  if (up.status !== 200) return up
  return call('POST', `/activities/mine/${id}/deliveries`, who, { clientId: m, leaderCedula: leader, photoPath: up.key, note })
}
const summary = async (id) => (await ok('GET', `/activities/${id}`, S.C.admin)).summary
const schema = () => `campaign_${Number(S.C.id)}`

test.beforeAll(async () => {
  S.C = await makeCampaign('ACTIVIDADES')
  const A = S.C.admin
  // Una campaña nueva no tiene grupos: todo coordinador va en uno
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
  S.c1 = await makeCoordinator(F, 1, { as: A })
  S.c2 = await makeCoordinator(F, 2, { as: A })
  S.l = {}
  for (const n of [11, 12, 13]) S.l[n] = await makeLeader(F, n, S.c1.cedula, { as: A })
  for (const n of [21, 22]) S.l[n] = await makeLeader(F, n, S.c2.cedula, { as: A })
  S.coord1 = await accountFor(A, S.c1.cedula, 'coordinator')
  S.coord2 = await accountFor(A, S.c2.cedula, 'coordinator')
  const p = await ok('POST', '/users/pedagogos', A, { firstName: 'PEDAGOGA', lastName: `ACTIVIDADES ${RUN}` })
  const pLogin = await loginAs(p.username, p.password)
  S.ped = { token: pLogin.body.access_token, user: pLogin.body.user, userId: p.id ?? p.user?.id }
  await ok('POST', '/pedagogy/assignments', A, { pedagogoCedula: S.ped.user.personCedula, coordinatorCedula: S.c1.cedula })
  // Sin tocar, un pedagogo tiene «Solo Visitas» (punto 87): a esta se le prenden las Actividades
  const pedRow = (await ok('GET', '/activities/pedagogos', A)).find((x) => x.cedula === S.ped.user.personCedula)
  expect(pedRow?.view, 'sin tocar, Solo Visitas').toBe('visits')
  await ok('PATCH', '/activities/pedagogos/views', A, { userIds: [pedRow.userId], view: 'both' })
  const helpers = await ok('POST', '/coordinator-helpers', A, { coordinator: S.c1.cedula, name: 'Ayudante Actividades' })
  const h = helpers.helpers.find((x) => /Actividades/i.test(x.name))
  const hLogin = await loginAs(h.username, h.password)
  S.helper = { token: hLogin.body.access_token, user: hLogin.body.user }
})

test('[act-crear] [act-permisos] El Admin crea actividades; a cada uno le salen solo las que le tocan', async () => {
  const A = S.C.admin
  expect((await call('POST', '/activities', A, { who: 'both', scope: 'all' })).data.message).toBe('Escribe el nombre de la actividad')
  expect((await call('POST', '/activities', A, { name: 'Bonos', who: 'both', scope: 'some', coordinators: [] })).data.message).toBe(
    'Elige al menos un coordinador',
  )
  S.a = await ok('POST', '/activities', A, {
    name: `Anchetas ${RUN}`,
    description: 'Una ancheta por líder',
    who: 'both',
    scope: 'all',
    deadline: '2026-12-20',
  })
  expect(S.a).toMatchObject({ open: true, who: 'both', total: 5, delivered: 0 })
  // Solo para los coordinadores, y solo los líderes del coordinador dos
  S.b = await ok('POST', '/activities', A, { name: `Bonos ${RUN}`, who: 'coordinators', scope: 'some', coordinators: [S.c2.cedula] })
  expect(S.b.total).toBe(2)

  const m1 = await ok('GET', '/activities/mine', S.coord1)
  expect(m1.activities.map((a) => a.id)).toEqual([S.a.id])
  expect(m1.activities[0]).toMatchObject({ total: 3, delivered: 0 })
  const m2 = await ok('GET', '/activities/mine', S.coord2)
  expect(m2.activities.map((a) => a.id).sort()).toEqual([S.a.id, S.b.id].sort())
  const mp = await ok('GET', '/activities/mine', S.ped)
  expect(mp).toMatchObject({ view: 'both' })
  expect(mp.activities.map((a) => a.id)).toEqual([S.a.id])
  // El coordinador ve solo sus líderes; el ayudante no entra
  const list = await ok('GET', `/activities/mine/${S.a.id}/leaders`, S.coord1)
  expect(list.rows.map((r) => r.cedula).sort()).toEqual([S.l[11].cedula, S.l[12].cedula, S.l[13].cedula].sort())
  expect((await call('GET', '/activities/mine', S.helper)).status).toBe(403)
  expect((await call('GET', `/activities/mine/${S.a.id}/photo-ticket?leader=${S.l[21].cedula}&mark=${mark()}`, S.coord1)).status).toBe(403)
  expect((await call('GET', `/activities/mine/${S.b.id}/leaders`, S.ped)).status).toBe(403)
  // Lo del Admin no lo usan ellos
  expect((await call('GET', `/activities/${S.a.id}`, S.coord1)).status).toBe(403)
  expect((await call('POST', '/activities', S.coord1, { name: 'No', who: 'both', scope: 'all' })).status).toBe(403)
})

test('[act-una] [act-corregir] Una entrega por líder, con foto; quien la entregó la corrige', async () => {
  const first = await deliver(S.coord1, S.a.id, S.l[11].cedula, 'La recibió la esposa')
  expect(first.status).toBe(201)
  expect(first.data).toMatchObject({ byMe: true, byRole: 'coordinator', note: 'La recibió la esposa' })
  S.d11 = first.data
  // Mandada dos veces (sin señal) queda una
  const [row] = sqlCopy(`select "clientId", "photoPath" from ${schema()}.activity_deliveries where id = ${Number(S.d11.id)}`).split('\n')
  const [clientId, photoPath] = row.split('|')
  const again = await call('POST', `/activities/mine/${S.a.id}/deliveries`, S.coord1, { clientId, leaderCedula: S.l[11].cedula, photoPath })
  expect(again.status).toBe(201)
  expect(again.data.id).toBe(S.d11.id)
  // A la pedagoga, que también lo tiene, le sale quién se le adelantó
  const late = await photo(S.ped, S.a.id, S.l[11].cedula, mark())
  expect(late.status).toBe(409)
  expect(late.data.message).toMatch(/^Ya la entregó COORD .* \(coordinador\) el /)
  // Sin foto, o con una foto que no subió, no se guarda
  expect(
    (await call('POST', `/activities/mine/${S.a.id}/deliveries`, S.ped, { clientId: mark(), leaderCedula: S.l[12].cedula })).status,
  ).toBe(400)
  const ghost = `c${S.C.id}/actividades/act-${S.a.id}/${S.l[12].cedula}/${mark()}.jpg`
  const noPhoto = await call('POST', `/activities/mine/${S.a.id}/deliveries`, S.ped, {
    clientId: mark(),
    leaderCedula: S.l[12].cedula,
    photoPath: ghost,
  })
  expect(noPhoto.data.message).toMatch(/no alcanzó a subir/)
  // Mandar a propósito la foto de otra entrega no la borra ni la toma
  const stolen = await call('POST', `/activities/mine/${S.a.id}/deliveries`, S.ped, {
    clientId: mark(),
    leaderCedula: S.l[11].cedula,
    photoPath,
  })
  expect(stolen.status).toBe(409)
  expect(sqlCopy(`select "photoPath" from ${schema()}.activity_deliveries where id = ${Number(S.d11.id)}`)).toBe(photoPath)

  const ped12 = await deliver(S.ped, S.a.id, S.l[12].cedula)
  expect(ped12.status).toBe(201)
  S.d12 = ped12.data
  // Solo quien la entregó la cambia
  expect((await call('PATCH', `/activities/mine/deliveries/${S.d11.id}`, S.ped, { note: 'x' })).status).toBe(403)
  const m = mark()
  const up = await photo(S.coord1, S.a.id, S.l[11].cedula, m)
  expect(up.status).toBe(200)
  const fixed = await call('PATCH', `/activities/mine/deliveries/${S.d11.id}`, S.coord1, { photoPath: up.key, note: 'Otra foto' })
  expect(fixed.status).toBe(200)
  expect(fixed.data.note).toBe('Otra foto')
  expect(sqlCopy(`select "photoPath" from ${schema()}.activity_deliveries where id = ${Number(S.d11.id)}`)).toBe(up.key)
  // Lo que ve el coordinador en su celular
  const mine = await ok('GET', '/activities/mine', S.coord1)
  expect(mine.activities[0]).toMatchObject({ total: 3, delivered: 2, mine: 1 })
  const one = await ok('GET', `/activities/mine/${S.a.id}/leaders/${S.l[12].cedula}`, S.coord1)
  expect(one.delivery).toMatchObject({ byMe: false, byRole: 'pedagogo', note: null })
  expect(one.delivery.photoUrl).toBeTruthy()
})

test('[act-admin] El Admin ve cómo va, filtra y baja el Excel', async () => {
  const A = S.C.admin
  expect(await summary(S.a.id)).toMatchObject({
    total: 5,
    delivered: 2,
    missing: 3,
    byCoordinators: 1,
    byPedagogos: 1,
    coordinators: 1,
    pedagogos: 1,
  })
  const coords = await ok('GET', `/activities/${S.a.id}/coordinators?order=missing`, A)
  expect(coords.rows.map((c) => [c.cedula, c.delivered, c.missing])).toEqual([
    [S.c2.cedula, 0, 2],
    [S.c1.cedula, 2, 1],
  ])
  const who = await ok('GET', `/activities/${S.a.id}/deliverers`, A)
  expect(who.rows.map((d) => d.role).sort()).toEqual(['coordinator', 'pedagogo'])
  const byPed = await ok('GET', `/activities/${S.a.id}/leaders?state=delivered&byRole=pedagogo`, A)
  expect(byPed.rows.map((r) => r.leaderCedula)).toEqual([S.l[12].cedula])
  expect(byPed.rows[0].thumbUrl).toBeTruthy()
  const missing = await ok('GET', `/activities/${S.a.id}/leaders?state=missing&coordinator=${S.c2.cedula}`, A)
  expect(missing.total).toBe(2)
  const found = await ok('GET', `/activities/${S.a.id}/leaders?state=delivered&search=${encodeURIComponent('lider 6411')}`, A)
  expect(found.rows.map((r) => r.leaderCedula)).toEqual([S.l[11].cedula])
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
  expect((await ok('GET', `/activities/${S.a.id}/leaders?state=delivered&from=${today}&to=${today}`, A)).total).toBe(2)
  expect((await ok('GET', `/activities/${S.a.id}/leaders?state=delivered&to=2020-01-01`, A)).total).toBe(0)
  const xlsx = await request('GET', `/activities/${S.a.id}/export.xlsx`, { token: A.token, raw: true })
  expect(xlsx.status).toBe(200)
  expect(xlsx.res.headers.get('content-type')).toMatch(/spreadsheet/)
  await xlsx.res.arrayBuffer()
  const hist = await ok('GET', '/history?kind=descarga', A)
  expect(JSON.stringify(hist)).toContain('Actividades')
})

test('[act-ficha] La ficha del líder: sus actividades y fotos; si se elimina, quedan y vuelven', async () => {
  const A = S.C.admin
  const d13 = await deliver(S.coord1, S.a.id, S.l[13].cedula)
  expect(d13.status).toBe(201)
  const photos = await ok('GET', `/lookup/person/${S.l[13].cedula}/photos`, A)
  expect(photos.some((p) => p.kind === 'activity' && p.activityName === S.a.name)).toBe(true)
  const acts = await ok('GET', `/activities/leader/${S.l[13].cedula}`, A)
  expect(acts.find((x) => x.id === S.a.id)).toMatchObject({ delivered: true, deliveredByRole: 'coordinator' })
  // Al líder 21 le falta: también sale, como «Falta»
  expect((await ok('GET', `/activities/leader/${S.l[21].cedula}`, A)).find((x) => x.id === S.a.id)).toMatchObject({ delivered: false })

  await ok('DELETE', `/leaders/${S.l[13].cedula}`, A)
  const s1 = await summary(S.a.id)
  expect(s1).toMatchObject({ total: 4, delivered: 2, former: 1 })
  const former = await ok('GET', `/activities/${S.a.id}/leaders?state=former`, A)
  expect(former.rows[0]).toMatchObject({ leaderCedula: S.l[13].cedula, leaderName: `LIDER ${F}13 QA ${RUN}` })
  expect(former.rows[0].thumbUrl).toBeTruthy()
  expect((await ok('GET', `/lookup/person/${S.l[13].cedula}/photos`, A)).some((p) => p.kind === 'activity')).toBe(true)
  // Se vuelve a subir con la misma cédula: la entrega vuelve sola
  await makeLeader(F, 13, S.c1.cedula, { as: A })
  expect(await summary(S.a.id)).toMatchObject({ total: 5, delivered: 3, former: 0 })
})

test('[act-borrar] El Admin borra una entrega equivocada, con el motivo', async () => {
  const A = S.C.admin
  expect((await call('DELETE', `/activities/deliveries/${S.d12.id}`, A, {})).data.message).toBe('Escribe por qué la borras')
  expect((await call('DELETE', `/activities/deliveries/${S.d12.id}`, S.coord1, { reason: 'No' })).status).toBe(403)
  await ok('DELETE', `/activities/deliveries/${S.d12.id}`, A, { reason: 'Marcaron a otro líder' })
  expect(await summary(S.a.id)).toMatchObject({ delivered: 2, missing: 3 })
  const hist = await ok('GET', '/history?kind=borrado', A)
  expect(JSON.stringify(hist)).toContain('Marcaron a otro líder')
  // Vuelve a «Faltan»: se le puede entregar otra vez
  const again = await deliver(S.ped, S.a.id, S.l[12].cedula)
  expect(again.status).toBe(201)
})

test('[act-pedagogo] Qué ve la pedagoga en el celular', async () => {
  const A = S.C.admin
  const list = await ok('GET', '/activities/pedagogos', A)
  const me = list.find((p) => p.name === `PEDAGOGA ACTIVIDADES ${RUN}`)
  expect(me).toMatchObject({ view: 'both', coordinators: 1, leaders: 3 })
  await ok('PATCH', `/activities/pedagogos/${me.userId}/view`, A, { view: 'activities' })
  expect((await call('GET', '/pedagogy/my-leaders', S.ped)).status).toBe(403)
  expect((await ok('GET', '/activities/mine', S.ped)).activities).toHaveLength(1)
  await ok('PATCH', `/activities/pedagogos/${me.userId}/view`, A, { view: 'visits' })
  expect(await ok('GET', '/activities/mine', S.ped)).toEqual({ view: 'visits', activities: [] })
  expect((await call('GET', `/activities/mine/${S.a.id}/leaders`, S.ped)).status).toBe(403)
  expect((await call('GET', '/pedagogy/my-leaders', S.ped)).status).toBe(200)
  await ok('PATCH', `/activities/pedagogos/${me.userId}/view`, A, { view: 'both' })
  expect(JSON.stringify(await ok('GET', '/history?kind=cuenta', A))).toContain('Cambió lo que ve en el celular')
})

test('[act-cerrar] Cerrada no sale en los celulares ni deja entregar; queda todo', async () => {
  const A = S.C.admin
  await ok('POST', `/activities/${S.a.id}/close`, A)
  expect((await ok('GET', '/activities/mine', S.coord1)).activities).toEqual([])
  expect((await call('GET', `/activities/mine/${S.a.id}/leaders`, S.coord1)).data.message).toBe('Esta actividad ya se cerró')
  expect((await call('PATCH', `/activities/mine/deliveries/${S.d11.id}`, S.coord1, { note: 'tarde' })).data.message).toBe(
    'Esta actividad ya se cerró',
  )
  expect(await summary(S.a.id)).toMatchObject({ delivered: 3 })
  expect((await call('DELETE', `/activities/${S.a.id}`, A)).data.message).toMatch(/ciérrala en vez de borrarla/)
  await ok('POST', `/activities/${S.a.id}/open`, A)
  expect((await ok('GET', '/activities/mine', S.coord1)).activities.map((a) => a.id)).toEqual([S.a.id])
  // Una sin entregas sí se borra
  await ok('DELETE', `/activities/${S.b.id}`, A)
  expect((await ok('GET', '/activities', A)).map((a) => a.id)).toEqual([S.a.id])
})

test('[act-permisos] Una campaña Edil no tiene Actividades', async () => {
  const E = await makeCampaign('EDIL ACTIVIDADES', { type: 'edil' })
  expect((await call('GET', '/activities', E.admin)).status).toBe(403)
  expect((await call('POST', '/activities', E.admin, { name: 'No', who: 'both', scope: 'all' })).status).toBe(403)
})

test('[act-crear] [act-admin] [act-borrar] En el computador: crear, ver cómo va y borrar una entrega', async ({ page }) => {
  const w = await enterWith(page, S.C.admin.token, S.C.admin.user)
  await page.goto('/#/actividades')
  await settle(page, 800)
  await expect(page.getByRole('heading', { name: 'Actividades' })).toBeVisible()
  await expect(page.getByText(`Anchetas ${RUN}`)).toBeVisible()
  // Nueva actividad, solo para un coordinador
  await page.getByRole('button', { name: '+ Nueva actividad' }).click()
  await page.getByRole('button', { name: 'Crear y abrir' }).click()
  await expect(page.getByText('Escribe el nombre de la actividad.')).toBeVisible()
  await page.getByPlaceholder('Ej. Anchetas diciembre').fill(`Camisetas ${RUN}`)
  await page.getByText('Los coordinadores', { exact: true }).click()
  await page.getByText('Solo los de unos coordinadores').click()
  await page.getByRole('button', { name: 'Crear y abrir' }).click()
  await expect(page.getByText('Elige al menos un coordinador.')).toBeVisible()
  await page.getByLabel('Buscar coordinador').fill(`coord ${F}2`)
  // Por su nombre: el buscador también mira la cédula, y la de prueba del otro coordinador puede tener esos números
  await page.getByRole('checkbox', { name: new RegExp(`^Coord ${F}2 `, 'i') }).check()
  await page.getByRole('button', { name: 'Crear y abrir' }).click()
  await expect(page.getByRole('heading', { name: `Camisetas ${RUN}` })).toBeVisible()
  await expect(page.getByText('0 de 2')).toBeVisible()
  // La de las anchetas: cómo va, quién entregó y las fotos
  await page.getByRole('button', { name: '‹ Actividades' }).click()
  await page
    .locator('article', { hasText: `Anchetas ${RUN}` })
    .getByRole('button', { name: 'Ver cómo va' })
    .click()
  await expect(page.getByText('3 de 5')).toBeVisible()
  await expect(page.getByRole('table')).toContainText(`Coord ${F}1 Qa ${RUN}`, { ignoreCase: true })
  await page.getByRole('tab', { name: 'Por quién entregó' }).click()
  await expect(page.getByText(/2 entregas/)).toBeVisible()
  await page.getByRole('tab', { name: 'Líderes y fotos' }).click()
  await expect(page.getByRole('button', { name: /Ver grande la foto de/ })).toHaveCount(3)
  await page.getByLabel('La entregó').selectOption('pedagogo')
  await expect(page.getByRole('button', { name: /Ver grande la foto de/ })).toHaveCount(1)
  // Borrar la de la pedagoga, con el motivo
  await page.getByRole('button', { name: 'Borrar' }).first().click()
  await page.getByRole('button', { name: 'Borrar entrega' }).click()
  await expect(page.getByText('Escribe por qué la borras.')).toBeVisible()
  await page.getByPlaceholder('Ej. Marcaron a otro líder').fill('Prueba de borrar')
  await page.getByRole('button', { name: 'Borrar entrega' }).click()
  await expect(page.getByText(/vuelve a «Faltan»/)).toBeVisible()
  await page
    .getByRole('button', { name: /^(Entendido|Listo|Aceptar|Cerrar)$/ })
    .first()
    .click()
  await expect(page.getByRole('button', { name: /Ver grande la foto de/ })).toHaveCount(0)
  expect(await summary(S.a.id)).toMatchObject({ delivered: 2 })
  // Pedagogía › Asignaciones: qué ve cada pedagogo
  await page.goto('/#/pedagogia/lideres')
  await settle(page, 800)
  await expect(page.getByText('Qué ve cada pedagogo en su celular')).toBeVisible()
  await expectHealthy(page, w)
})
