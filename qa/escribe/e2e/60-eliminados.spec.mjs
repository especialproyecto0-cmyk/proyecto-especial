import { expect, test } from '@playwright/test'
import { PRIVATE, RUN, enterWith, expectHealthy, loginAs, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, sqlCopy } from '../lib.mjs'
import { request } from '../../lib/api.mjs'

// «Eliminados» (docs/contexto.md, punto 49; ADR 0013), en una campaña nueva de la copia: eliminar una cuenta de staff
// la guarda; no puede entrar; su usuario queda reservado; «Ya existió» la encuentra al crear otra igual; «Recuperar»
// la devuelve con su mismo usuario, su historial y lo que tenía asignado, con una contraseña nueva. El digitador vuelve
// con sus asignaciones y solo si hay cupo; el ayudante, con su coordinador. «Borrar TODAS las credenciales» deja las
// de staff en Eliminados (las de líderes y coordinadores, no). Crea una campaña con su código: sin capturas (PRIVATE)
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 60
const camp = {}
let A // el Admin de la campaña de la prueba
let c, l1, l2, aff

const login = (account, password = account.password) => loginAs(account.username, password)
const removedList = (who, group = 'users', query = '') => ok('GET', `/${group}/removed?limit=50${query}`, who)
const byUsername = (list, username) => list.rows.find((r) => r.username === username)
const count = (sql) => Number(sqlCopy(sql))
const schema = () => `campaign_${Number(camp.id)}`

test.beforeAll(async () => {
  Object.assign(camp, await makeCampaign('QA ELIMINADOS'))
  A = camp.admin
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
  c = await makeCoordinator(F, 1, { as: A })
  l1 = await makeLeader(F, 2, c.cedula, { as: A })
  l2 = await makeLeader(F, 3, c.cedula, { as: A })
  aff = await makeAffiliate(F, 4, l1.cedula, { as: A, phone: `310555${F}40` })
})

test('[rec-pedagogo] [rec-reservado] [rec-ya-existio] [rec-recuperar] un pedagogo eliminado vuelve con su usuario, sus coordinadores y su historial', async () => {
  const P = await ok('POST', '/users/pedagogos', A, { firstName: 'MARÍA', lastName: `ELIMINADA ${RUN}` })
  await ok('POST', '/pedagogy/assignments', A, { pedagogoCedula: P.personCedula, coordinatorCedula: c.cedula })
  expect((await login(P)).status, 'entra antes de eliminarla').toBeLessThan(300)
  const userId = Number(sqlCopy(`SELECT id FROM ${schema()}.users WHERE username = '${P.username}'`))

  // Eliminar: queda en Eliminados y ya no entra
  const del = await ok('DELETE', `/users/by-cedula/${P.personCedula}`, A)
  expect(del).toMatchObject({ deleted: true, recoverable: true })
  expect((await login(P)).status, 'eliminada no entra').toBe(401)
  const list = await removedList(A)
  const row = byUsername(list, P.username)
  expect(row, 'sale en Eliminados').toBeTruthy()
  expect(row).toMatchObject({ role: 'pedagogo', roleLabel: 'Pedagogo de Líderes', assigned: ['1 coordinador'], via: 'una' })
  expect(row.removedByName).toContain('ADMIN')
  expect((await removedList(A, 'users', '&search=maria')).rows.map((r) => r.username)).toContain(P.username)
  expect((await removedList(A, 'users', '&search=nadie-asi')).total).toBe(0)
  expect(
    count(`SELECT count(*) FROM ${schema()}.pedagogy_assignments WHERE "pedagogoCedula" = '${P.personCedula}'`),
    'sus asignaciones se quedan',
  ).toBe(1)

  // Su usuario queda reservado: otra María pedagoga recibe otro
  const other = await ok('POST', '/users/pedagogos', A, { firstName: 'MARIA', lastName: `OTRA ${RUN}` })
  expect(other.username).not.toBe(P.username)

  // «Ya existió»: el mismo nombre y rol, aunque se escriba sin tilde
  const similar = await ok(
    'GET',
    `/users/removed/similar?role=pedagogo&firstName=MARIA&lastName=${encodeURIComponent(`ELIMINADA ${RUN}`)}`,
    A,
  )
  expect(similar.map((s) => s.username)).toEqual([P.username])
  expect(
    await ok('GET', `/users/removed/similar?role=llamador&firstName=MARIA&lastName=${encodeURIComponent(`ELIMINADA ${RUN}`)}`, A),
  ).toEqual([])

  // Recuperar: qué vuelve, y vuelve con su mismo usuario e id, y una contraseña nueva
  const preview = await ok('GET', `/users/removed/${row.id}`, A)
  expect(preview).toMatchObject({ blocked: null, back: ['1 coordinador'], notBack: [] })
  const back = await ok('POST', `/users/removed/${row.id}/recover`, A, {})
  expect(back.username).toBe(P.username)
  expect(back.password).not.toBe(P.password)
  expect((await login(P)).status, 'la contraseña de antes ya no sirve').toBe(401)
  expect((await login(P, back.password)).status, 'entra con la nueva').toBeLessThan(300)
  expect(Number(sqlCopy(`SELECT id FROM ${schema()}.users WHERE username = '${P.username}'`)), 'con su mismo id').toBe(userId)
  expect(byUsername(await removedList(A), P.username), 'ya no está en Eliminados').toBeUndefined()
  const again = await request('POST', `/users/removed/${row.id}/recover`, { token: A.token, body: {} })
  expect(again.status, 'no se recupera dos veces').toBe(404)

  // Queda en el Historial: eliminarla y recuperarla
  const titles = (await ok('GET', `/history?from=2000-01-01&kind=cuenta&limit=50`, A)).entries
  const recovered = titles.find((e) => e.title.startsWith('Recuperó la cuenta de MARÍA'))
  expect(recovered?.tags).toEqual(expect.arrayContaining(['Con su mismo usuario', 'Contraseña nueva']))
  const removed = titles.find((e) => e.title.startsWith('Le quitó la cuenta a MARÍA'))
  expect(removed?.tags).toContain('Queda en Eliminados')
})

test('[rec-llamador] un llamador eliminado sigue con sus llamadas, y su coordinador no se pierde', async () => {
  const L = await ok('POST', '/users/llamadores', A, { firstName: 'JORGE', lastName: `LLAMADOR ${RUN}` })
  await ok('POST', '/calls/assignments', A, { callerCedula: L.personCedula, coordinatorCedulas: [c.cedula] })
  const s = await login(L)
  await ok('POST', '/calls', { token: s.body.access_token }, { personCedula: aff.cedula, result: 'confirmado', note: 'QA eliminados' })
  await ok('DELETE', `/users/by-cedula/${L.personCedula}`, A)
  const row = byUsername(await removedList(A), L.username)
  expect(row).toMatchObject({ did: ['1 llamada'], assigned: ['1 coordinador'] })
  const back = await ok('POST', `/users/removed/${row.id}/recover`, A, {})
  const s2 = await login(L, back.password)
  const page = await ok('GET', '/calls/affiliates/page?limit=5', { token: s2.body.access_token })
  expect(page.total, 'vuelve con su coordinador asignado').toBeGreaterThan(0)
})

test('[rec-digitador] [rec-cupo] un digitador vuelve con sus asignaciones, solo si hay cupo', async () => {
  await ok('PATCH', `/platform/campaigns/${camp.id}/digitizer-quota`, 'superadmin', { quota: 1 })
  const D = await ok('POST', '/digitizers', A, { firstName: 'ANA', lastName: `DIGITA ${RUN}`, scope: { affiliates: true } })
  await ok('POST', `/digitizers/${D.personCedula}/assignments`, A, { coordinatorCedulas: [], leaderCedulas: [l1.cedula, l2.cedula] })
  await ok('DELETE', `/digitizers/${D.personCedula}`, A, { specialCode: camp.code })
  expect(
    count(`SELECT count(*) FROM ${schema()}.digitizer_assignments WHERE "digitizerCedula" = '${D.personCedula}'`),
    'se le quitan',
  ).toBe(0)
  const row = byUsername(await removedList(A, 'digitizers'), D.username)
  expect(row).toMatchObject({ role: 'digitador', assigned: ['2 líderes'] })
  expect(byUsername(await removedList(A), D.username), 'no sale en Credenciales').toBeUndefined()

  // Con el cupo ocupado por otro, no; al liberarlo, sí
  const D2 = await ok('POST', '/digitizers', A, { firstName: 'OTRO', lastName: `DIGITA ${RUN}`, scope: { affiliates: true } })
  const blocked = await ok('GET', `/digitizers/removed/${row.id}`, A)
  expect(blocked.blocked).toContain('Ya tienes el digitador del cupo')
  expect((await request('POST', `/digitizers/removed/${row.id}/recover`, { token: A.token, body: {} })).status).toBe(400)
  await ok('DELETE', `/digitizers/${D2.personCedula}`, A, { specialCode: camp.code })
  expect((await ok('GET', `/digitizers/removed/${row.id}`, A)).back).toEqual(['2 líderes'])
  const back = await ok('POST', `/digitizers/removed/${row.id}/recover`, A, {})
  expect(back.username).toBe(D.username)
  expect(
    count(`SELECT count(*) FROM ${schema()}.digitizer_assignments WHERE "digitizerCedula" = '${D.personCedula}'`),
    'vuelven sus líderes',
  ).toBe(2)
  expect((await login(D, back.password)).status).toBeLessThan(300)
})

test('[rec-ayudante] un ayudante vuelve con su coordinador y su usuario', async () => {
  const list = await ok('POST', '/coordinator-helpers', A, { coordinator: c.cedula, name: 'ANA AYUDA' })
  const helper = list.helpers.find((h) => h.name.includes('ANA'))
  await ok('DELETE', `/coordinator-helpers/${helper.id}`, A)
  const row = byUsername(await removedList(A, 'digitizers'), helper.username)
  expect(row).toMatchObject({ role: 'ayudante', coordinatorName: `COORD ${F}1 QA ${RUN}` })
  const similar = await ok('GET', `/digitizers/removed/similar?role=ayudante&firstName=ANA%20AYUDA&helperOf=${c.cedula}`, A)
  expect(similar.map((s) => s.username)).toEqual([helper.username])
  expect((await ok('GET', `/digitizers/removed/${row.id}`, A)).back[0]).toMatch(/^Ayudante de /)
  const back = await ok('POST', `/digitizers/removed/${row.id}/recover`, A, {})
  expect(back.username).toBe(helper.username)
  const after = await ok('GET', `/coordinator-helpers/of/${c.cedula}`, A)
  const again = after.helpers.find((h) => h.username === helper.username)
  expect(again?.password, 'su coordinador ve la contraseña nueva').toBe(back.password)
})

test('[rec-pantalla] [rec-ya-existio-pantalla] en Credenciales › Eliminados: recuperar con su contraseña nueva, y «Ya existió» al crear', async ({
  page,
}) => {
  const Sup = await ok('POST', '/users/supervisores', A, { firstName: 'SOFIA', lastName: `PANTALLA ${RUN}` })
  await ok('DELETE', `/users/by-cedula/${Sup.personCedula}`, A)
  const Tom = await ok('POST', '/users/supervisores', A, { firstName: 'TOMAS', lastName: `PANTALLA ${RUN}` })
  await ok('DELETE', `/users/by-cedula/${Tom.personCedula}`, A)

  const w = await enterWith(page, A.token, A.user)
  await page.goto('/#/credenciales')
  await page.locator('main').getByRole('button', { name: /^Eliminados/ }).click()
  const row = page.getByRole('row', { name: new RegExp(`SOFIA PANTALLA`, 'i') })
  await expect(row).toContainText(Sup.username)
  await row.getByRole('button', { name: 'Recuperar' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Su mismo usuario:')).toBeVisible()
  await expect(dialog).toContainText(Sup.username)
  await dialog.getByRole('button', { name: 'Recuperar y darle contraseña' }).click()
  await expect(dialog.getByText(/ya puede entrar/)).toBeVisible()
  const password = (await dialog.locator('dd').nth(1).innerText()).trim()
  await dialog.getByRole('button', { name: 'Listo', exact: true }).click()
  await expect(page.getByRole('row', { name: new RegExp(`SOFIA PANTALLA`, 'i') }), 'sale de Eliminados').toHaveCount(0)
  expect((await loginAs(Sup.username, password)).status, 'entra con la contraseña nueva').toBeLessThan(300)

  // «Ya existió»: al crear otro supervisor con el mismo nombre, pregunta; «Es otra persona» crea una cuenta nueva
  await page.locator('#staff-role').selectOption('supervisor')
  await page.locator('#staff-first').fill('Tomás')
  await page.locator('#staff-last').fill(`Pantalla ${RUN}`)
  await page.getByRole('button', { name: /^Crear Supervisor/ }).click()
  await expect(page.getByRole('dialog').getByText(`Ya existió TOMAS PANTALLA ${RUN} como Supervisor`)).toBeVisible()
  await page.getByRole('button', { name: 'Es otra persona: crear una cuenta nueva' }).click()
  await expect(page.getByText(`TOMAS PANTALLA ${RUN}`).first()).toBeVisible()
  const list = await removedList(A)
  expect(byUsername(list, Tom.username), 'la de antes sigue en Eliminados').toBeTruthy()
  await expectHealthy(page, w)
})

test('[rec-borrar-todas] «Borrar TODAS las credenciales» deja las de staff en Eliminados; las de líderes, no', async () => {
  const [lider] = await ok('POST', '/users/bulk-generate', A, { candidates: [{ personCedula: l1.cedula, role: 'leader' }] })
  const V = await ok('POST', '/users/visores', A, { firstName: 'VERA', lastName: `VISORA ${RUN}` })
  const before = (await removedList(A)).total
  const r = await ok('POST', '/users/delete-all-access', A, { specialCode: camp.code })
  expect(r.recoverable, 'las de staff').toBeGreaterThanOrEqual(4)
  expect(r.deleted).toBeGreaterThan(r.recoverable)
  const after = await removedList(A)
  expect(after.total).toBeGreaterThan(before)
  expect(byUsername(after, V.username)).toMatchObject({ via: 'todas', did: ['Solo consultaba'] })
  expect(byUsername(after, lider.username), 'el líder no').toBeUndefined()
  expect((await login(V)).status).toBe(401)
  // El digitador recuperado vuelve a Eliminados con sus líderes guardados
  const team = await removedList(A, 'digitizers')
  expect(team.rows.find((x) => x.role === 'digitador' && x.via === 'todas')).toMatchObject({ assigned: ['2 líderes'] })
})
