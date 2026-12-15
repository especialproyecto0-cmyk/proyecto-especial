import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, RUN, accountFor, closeNotice, downloaded, enterAs, enterWith, expectHealthy, loginAs, ok, saved, shot, sqlCopy } from '../lib.mjs'
import { campaignWithPeople, makePoint, todayCol } from '../transporte.mjs'

// Transporte del día de elecciones (ADR 0002 a 0005), en una campaña nueva solo para esta prueba:
// - el Super Admin crea, corrige y desactiva un punto de la ciudad;
// - el admin pone el día de elecciones, escoge sus puntos, el encargado y el usuario del punto;
// - el número fijo de carros de cada coordinador (en uno o dos puntos);
// - los carros recomendados (ADR 0017): el admin escoge quién recomienda, el coordinador recomienda sin tope y con la
//   cédula del conductor, la placa va una sola vez, el admin agrega («La campaña»); con la lista cerrada, no;
// - el Excel para la empresa y el día en vivo (responder un pedido de carros).
// Pasa por pantallas del Super Admin: sin capturas, ni videos, ni trazas.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 49
const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')
const S = {}
const SOLEDAD = [10.918, -74.765]
const BOGOTA = [4.65, -74.1]

// Si lo que se ve en el mapa queda cerca de un lugar: con las baldosas visibles que pidió (z/x/y),
// aunque no carguen (la QA no baja el mapa de internet)
async function mapNear(page, [lat, lng]) {
  const tiles = await page
    .locator('.leaflet-container')
    .first()
    .evaluate((box) => {
      const r = box.getBoundingClientRect()
      return [...box.querySelectorAll('img.leaflet-tile')]
        .filter((img) => {
          const t = img.getBoundingClientRect()
          return t.right > r.left && t.left < r.right && t.bottom > r.top && t.top < r.bottom
        })
        .map((img) => img.getAttribute('src'))
    })
  const zxy = tiles.map((src) => /\/(\d+)\/(\d+)\/(\d+)\.png/.exec(src ?? '')?.slice(1).map(Number)).filter(Boolean)
  if (!zxy.length) return false
  const z = Math.max(...zxy.map((t) => t[0]))
  const top = zxy.filter((t) => t[0] === z)
  const n = 2 ** z
  const x = top.reduce((s, t) => s + t[1] + 0.5, 0) / top.length
  const y = top.reduce((s, t) => s + t[2] + 0.5, 0) / top.length
  const atLng = (x / n) * 360 - 180
  const atLat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI
  return Math.abs(atLat - lat) < 0.15 && Math.abs(atLng - lng) < 0.15
}

test.beforeAll(async () => {
  Object.assign(S, await campaignWithPeople(F, 'QA TRANSPORTE'))
  S.A = await makePoint(F, 1)
  S.B = await makePoint(F, 2)
})

test('[trp-super] Super Admin: crea un punto de la ciudad, lo corrige y lo desactiva', async ({ page }) => {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Puntos de transporte' }).or(page.getByRole('button', { name: 'Puntos de transporte' })).first().click()
  await expect(page.getByRole('heading', { name: 'Puntos de transporte' })).toBeVisible()
  const name = `Punto nuevo QA ${RUN}`
  await page.getByRole('button', { name: '+ Nuevo punto' }).click()
  // El mapa arranca en la ciudad del punto y la sigue mientras no haya punto puesto (punto 83, n.º 2)
  const cityBox = page.getByRole('textbox', { name: 'Ciudad' })
  await cityBox.fill('Soledad')
  await expect.poll(() => mapNear(page, SOLEDAD), { message: 'el mapa se va a Soledad' }).toBe(true)
  await cityBox.fill('Bogotá')
  await expect.poll(() => mapNear(page, BOGOTA), { message: 'el mapa se va a Bogotá' }).toBe(true)
  await page.getByLabel('Nombre del punto').fill(name)
  await page.getByLabel('Dirección').fill('Cra 71D con Cl 6 Sur')
  await page.getByLabel('Localidad o barrio (opcional)').fill('Kennedy')
  await Promise.all([saved(page, /\/platform\/transport-points$/), page.getByRole('button', { name: 'Crear punto' }).click()])
  await closeNotice(page)
  await page.getByLabel('Buscar punto').fill(name)
  const row = page.getByRole('row', { name: new RegExp(name) })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Editar' }).click()
  await page.getByLabel('Dirección').fill('Cra 72 con Cl 6 Sur')
  await Promise.all([saved(page, /\/platform\/transport-points\/\d+$/, 'PATCH'), page.getByRole('button', { name: 'Guardar' }).click()])
  await closeNotice(page)
  await expect(row.getByText('Cra 72 con Cl 6 Sur')).toBeVisible()
  // Repetido en la misma ciudad: no lo deja
  const repeated = await request('POST', '/platform/transport-points', { role: 'superadmin', body: { city: 'Bogotá', name, address: 'otra' } })
  expect(repeated.status, 'un punto con el mismo nombre en la ciudad').toBe(400)
  await row.getByRole('button', { name: 'Desactivar' }).click()
  await Promise.all([saved(page, /\/active$/), page.getByRole('dialog').getByRole('button', { name: 'Desactivar' }).click()])
  await expect(row).toHaveCount(0)
  await expectHealthy(page, w, { allowRejected: [] })
})

test('[trp-dia] [trp-puntos] [trp-usuario] Admin: día de elecciones, sus puntos, el encargado y el usuario del punto', async ({ page }) => {
  const { C } = S
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/#/transporte/puntos')
  await settle(page, 800)
  await expect(page.getByText('Falta poner el día de elecciones')).toBeVisible()
  await page.getByRole('button', { name: 'Ponerlo' }).click()
  await page.locator('#transport-day').fill(todayCol())
  await Promise.all([saved(page, /\/transport\/plan\/settings$/, 'PATCH'), page.getByRole('button', { name: 'Guardar', exact: true }).click()])
  await expect(page.getByText('Es hoy')).toBeVisible()

  for (const point of [S.A, S.B]) {
    await page.getByRole('button', { name: '+ Usar otro punto' }).click()
    await page.getByPlaceholder('Buscar por nombre, dirección o localidad').fill(point.name)
    const item = page.getByRole('listitem').filter({ hasText: point.name })
    await Promise.all([saved(page, new RegExp(`/transport/plan/points/${point.id}$`)), item.getByRole('button', { name: 'Usar' }).click()])
    await expect(item.getByText('Ya lo usa')).toBeVisible()
    await page.keyboard.press('Escape')
  }
  await expect(page.getByText(`${S.A.name} no tiene encargado.`)).toBeVisible()

  await page.getByRole('button', { name: S.A.name }).first().click()
  const sheet = page.getByRole('dialog', { name: S.A.name })
  // La hora límite dice qué es y que no cierra nada (punto 83, n.º 3)
  const deadlineBox = sheet.getByLabel('Hora límite de llegada')
  await expect(deadlineBox).toHaveAccessibleName('Hora límite de llegada')
  await expect(deadlineBox).toHaveAccessibleDescription(/Hasta qué hora pueden llegar los líderes a buscar carro.*encargado del punto.*no cierra nada/)
  await sheet.getByLabel('Hora límite de llegada').fill('06:30')
  await sheet.getByLabel('Encargado del punto').fill('Sofía Cárdenas')
  await sheet.getByLabel('Su celular').fill('310 555 0198')
  await Promise.all([saved(page, new RegExp(`/transport/plan/points/${S.A.id}$`), 'PATCH'), sheet.getByRole('button', { name: 'Guardar' }).click()])
  await closeNotice(page)
  await Promise.all([saved(page, /\/user$/), sheet.getByRole('button', { name: 'Crear usuario del punto' }).click()])
  await expect(sheet.getByText('Contraseña', { exact: true })).toBeVisible()
  await expect(sheet.getByText(/la medianoche del/)).toBeVisible()
  const account = await ok('GET', `/transport/plan/points/${S.A.id}/user`, C.admin)
  expect(account.exists && account.username.startsWith('punto.'), 'el usuario del punto existe').toBe(true)
  const login = await loginAs(account.username, account.password)
  expect(login.body?.user?.role, 'entra como encargado de punto').toBe('encargado_punto')
  S.point = { token: login.body.access_token, user: login.body.user, username: account.username, password: account.password }
  await page.keyboard.press('Escape')
  await expect(page.getByText(`${S.A.name} no tiene encargado.`)).toHaveCount(0)
  await expectHealthy(page, w)
})

test('[trp-coord] [trp-recomendados] Carros por coordinador y los carros recomendados (quién recomienda, sin tope, placa una vez)', async ({
  page,
  browser,
}) => {
  const { C, c1, c2 } = S
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/#/transporte/por-coordinador')
  await settle(page, 800)
  // Coordinador uno: 2 carros en el punto A
  await page.getByRole('button', { name: /Cambiar los carros de Coord Uno/ }).click()
  let sheet = page.getByRole('dialog').last()
  await sheet.getByRole('combobox').first().selectOption({ label: S.A.name })
  await sheet.getByLabel('Carros').first().fill('2')
  await Promise.all([saved(page, new RegExp(`/transport/plan/coordinators/${c1.cedula}$`), 'PUT'), sheet.getByRole('button', { name: 'Guardar' }).click()])
  await closeNotice(page)
  // Coordinador dos: 3 en A y 1 en B
  await page.getByRole('button', { name: /Cambiar los carros de Coord Dos/ }).click()
  sheet = page.getByRole('dialog').last()
  await sheet.getByRole('combobox').first().selectOption({ label: S.A.name })
  await sheet.getByLabel('Carros').first().fill('3')
  await sheet.getByRole('button', { name: '+ Otro punto' }).click()
  await sheet.getByRole('combobox').nth(1).selectOption({ label: S.B.name })
  await sheet.getByLabel('Carros').nth(1).fill('1')
  await expect(sheet.getByText('En total: 4 carros')).toBeVisible()
  await Promise.all([saved(page, new RegExp(`/transport/plan/coordinators/${c2.cedula}$`), 'PUT'), sheet.getByRole('button', { name: 'Guardar' }).click()])
  await closeNotice(page)
  const list = await ok('GET', '/transport/plan/coordinators', C.admin)
  const two = list.coordinators.find((c) => c.cedula === c2.cedula)
  expect(two.cars, 'el coordinador dos quedó con 4').toBe(4)
  expect(two.splits.map((s) => s.cars).sort(), 'repartidos 3 y 1').toEqual([1, 3])
  await expect(page.getByRole('columnheader', { name: 'La empresa pone' }), 'los recomendados ya no se restan').toHaveCount(0)

  // El admin escoge quién puede recomendar: solo Coord Uno
  await page.goto('/#/transporte/recomendados')
  await settle(page, 800)
  await expect(page.getByText('¿Quién puede recomendar carros?')).toBeVisible()
  await expect(page.getByRole('radio', { name: /Solo los que escojas/ })).toBeChecked()
  await page.getByRole('button', { name: 'Escoger…' }).click()
  const choose = page.getByRole('dialog', { name: '¿Quién puede recomendar carros?' })
  await choose.getByRole('checkbox', { name: /Coord Uno/ }).check()
  await expect(choose.getByText('1 escogido')).toBeVisible()
  await Promise.all([saved(page, /\/transport\/plan\/recommenders$/, 'PUT'), choose.getByRole('button', { name: 'Guardar' }).click()])
  await closeNotice(page)
  await expect(page.getByText(/Solo los que escojas · 1 escogido/)).toBeVisible()

  // Coord Uno recomienda 3 carros en su panel (más que sus 2: no tienen tope), con la cédula del conductor
  const coordAccount = await accountFor(C.admin, c1.cedula, 'coordinator')
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-CO', timezoneId: 'America/Bogota' })
  const cp = await ctx.newPage()
  const cw = await enterWith(cp, coordAccount.token, coordAccount.user)
  await cp.goto('/#/transporte')
  await settle(cp, 800)
  await expect(cp.getByText('2 carros')).toBeVisible()
  await expect(cp.getByText('Puedes recomendar carros')).toBeVisible()
  for (const [plate, driver, cedula, phone] of [
    ['kfm-482', 'Luz Dary Rojas', '52.987.654', '300 555 0142'],
    ['HTX309', 'Andrés Pérez', '79123456', '310 555 0181'],
    ['MNB 330', 'Óscar Vélez', '1019876543', '320 777 1212'],
  ]) {
    await cp.getByRole('button', { name: '+ Recomendar un carro' }).click()
    await cp.getByPlaceholder('ABC 123').fill(plate)
    await cp.getByLabel('Conductor', { exact: true }).fill(driver)
    await cp.getByLabel('Cédula del conductor').fill(cedula)
    await cp.getByLabel('Celular del conductor').fill(phone)
    await Promise.all([saved(cp, /\/transport\/mine\/trusted$/), cp.getByRole('button', { name: 'Guardar carro' }).click()])
  }
  await expect(cp.getByText('Tus carros recomendados · 3')).toBeVisible()
  await expect(cp.getByText('C.C. 52.987.654')).toBeVisible()
  await shot(cp, 'coordinador-transporte')
  await expect(cp.getByRole('button', { name: '+ Recomendar un carro' }), 'sin tope: puede seguir').toBeVisible()
  // Sin la cédula no se guarda
  const noId = await request('POST', '/transport/mine/trusted', { token: coordAccount.token, body: { plate: 'ZZZ111', driverName: 'Sin Cédula', driverPhone: '3125550166' } })
  expect(noId.status, 'pide la cédula del conductor').toBe(400)
  await expectHealthy(cp, cw)

  // Coord Dos no está escogido: no puede; con «Todos los coordinadores», sí. La placa va una sola vez en la campaña.
  // La cuenta de Coord Dos se usa también en [trp-permisos] (crearla otra vez cambia la contraseña)
  const coord2 = (S.coord2 = await accountFor(C.admin, c2.cedula, 'coordinator'))
  const car = { plate: 'KFM 482', driverName: 'Otro', driverCedula: '80456789', driverPhone: '3125550166' }
  expect((await request('POST', '/transport/mine/trusted', { token: coord2.token, body: car })).status, 'sin escoger no recomienda').toBe(403)
  await Promise.all([saved(page, /\/transport\/plan\/settings$/, 'PATCH'), page.getByRole('radio', { name: /Todos los coordinadores/ }).check()])
  await closeNotice(page)
  const repeated = await request('POST', '/transport/mine/trusted', { token: coord2.token, body: car })
  expect(repeated.status, 'la placa ya está').toBe(400)
  expect(repeated.data?.message, 'dice quién la recomendó').toMatch(/^Esa placa ya la recomendó Coord Uno/)
  await ok('POST', '/transport/mine/trusted', coord2, { ...car, plate: 'ZQR845' })

  // El admin agrega uno: queda como «La campaña»
  await page.getByRole('button', { name: '+ Agregar carro' }).click()
  sheet = page.getByRole('dialog', { name: 'Agregar un carro recomendado' })
  await sheet.getByPlaceholder('ABC 123').fill('WQE641')
  await sheet.getByLabel('Conductor', { exact: true }).fill('Hernán Pardo')
  await sheet.getByLabel('Cédula del conductor').fill('19234876')
  await sheet.getByLabel('Celular del conductor').fill('311 909 3030')
  await Promise.all([saved(page, /\/transport\/plan\/trusted$/), sheet.getByRole('button', { name: 'Guardar carro' }).click()])
  await closeNotice(page)
  await expect(page.getByRole('row', { name: /WQE 641/ }).getByText('La campaña')).toBeVisible()
  await expect(page.getByText('5 carros recomendados')).toBeVisible()

  // Bajarle el número a Coord Uno ya no pregunta: sus recomendados no cuentan ahí
  await ok('PUT', `/transport/plan/coordinators/${c1.cedula}`, C.admin, { splits: [{ pointId: S.A.id, cars: 1 }] })
  await ok('PUT', `/transport/plan/coordinators/${c1.cedula}`, C.admin, { splits: [{ pointId: S.A.id, cars: 2 }] })

  // Con la lista cerrada, el coordinador solo la ve
  await ok('PATCH', '/transport/plan/settings', C.admin, { trustedClosesAt: new Date(Date.now() - 60_000).toISOString() })
  await cp.reload()
  await settle(cp, 800)
  await expect(cp.getByText('La lista ya se cerró.')).toBeVisible()
  await expect(cp.getByRole('button', { name: /Editar el carro/ })).toHaveCount(0)
  const mine = await ok('GET', '/transport/mine', coordAccount)
  const closed = await request('DELETE', `/transport/mine/trusted/${mine.list[0].id}`, { token: coordAccount.token })
  expect(closed.status, 'con la lista cerrada no se quita nada').toBe(403)
  await ctx.close()
  await expectHealthy(page, w)
})

test('[trp-excel] [trp-vivo] Excel para la empresa y el día en vivo: el admin responde un pedido de carros', async ({ page }) => {
  const { C, leaders1 } = S
  const w = await enterWith(page, C.admin.token, C.admin.user)
  // El link viejo («confianza») sigue llevando a la pestaña
  await page.goto('/#/transporte/confianza')
  await settle(page, 800)
  await expect(page.getByText('La lista se cierra el')).toBeVisible()
  await expect(page.getByText('¿Quién puede recomendar carros?')).toBeVisible()
  const file = await downloaded(page, () => page.getByRole('button', { name: 'Descargar para la empresa (Excel)' }).click())
  expect(file.name).toBe('transporte-para-la-empresa.xlsx')
  const book = XLSX.read(file.bytes)
  expect(book.SheetNames, 'las tres hojas').toEqual(['Puntos', 'Por coordinador', 'Carros recomendados'])
  const recommended = XLSX.utils.sheet_to_json(book.Sheets['Carros recomendados'])
  expect(recommended.map((r) => r.Placa).sort(), 'los carros recomendados').toEqual(['HTX 309', 'KFM 482', 'MNB 330', 'WQE 641', 'ZQR 845'])
  const kfm = recommended.find((r) => r.Placa === 'KFM 482')
  expect(String(kfm['Cédula del conductor']), 'con la cédula del conductor').toBe('52987654')
  expect(kfm['Recomendado por'], 'y quién lo recomendó').toMatch(/^COORD UNO/)
  expect(recommended.find((r) => r.Placa === 'WQE 641')['Recomendado por']).toBe('LA CAMPAÑA')
  expect(Object.keys(XLSX.utils.sheet_to_json(book.Sheets.Puntos)[0]), 'los puntos ya no restan los recomendados').not.toContain('La empresa pone')
  const points = XLSX.utils.sheet_to_json(book.Sheets.Puntos)
  expect(points.find((r) => r.Punto === S.A.name)?.Carros, 'el total del punto A es la suma de sus coordinadores').toBe(5)
  await expect(page.getByText(/Descargada el/)).toBeVisible()

  // El punto entrega un carro recomendado y pide carros (por la API, como su celular)
  const P = { token: S.point.token }
  await ok('POST', '/transport/point/deliveries', P, { clientId: `qa49${RUN}a`, plate: 'KFM482', leaderCedula: leaders1[0].cedula, by: 'Sofía Cárdenas' })
  const req = await ok('POST', '/transport/point/requests', P, { clientId: `qa49${RUN}b`, howMany: 2, note: 'Hay 2 líderes esperando', by: 'Daniel Rincón' })
  await page.goto('/#/transporte/el-dia')
  await settle(page, 800)
  const alert = page.locator('div').filter({ hasText: new RegExp(`${S.A.name} pide 2 carros`) }).last()
  await expect(alert).toBeVisible()
  await alert.getByRole('button', { name: 'Responder' }).click()
  const reply = page.getByRole('dialog', { name: `Responder a ${S.A.name}` })
  await reply.getByRole('button', { name: 'Van en camino' }).click()
  await Promise.all([saved(page, /\/reply$/), reply.getByRole('button', { name: 'Enviar al punto' }).click()])
  await closeNotice(page)
  const state = await ok('GET', '/transport/point/state', P)
  expect(state.request?.reply, 'el punto ve la respuesta').toBe('Van 2 en camino')
  expect(state.request.id).toBe(req.request.id)
  // El detalle del punto: por coordinador y la entrega
  await page.getByRole('button', { name: S.A.name }).first().click()
  const detail = page.getByRole('dialog', { name: S.A.name })
  await expect(detail.getByText('KFM 482')).toBeVisible()
  await expect(detail.getByText(/recomendado/)).toBeVisible()
  // [trp-deshacer] Pasados los 30 minutos del punto, el Admin deshace la entrega con el motivo: vuelve a «Esperando líder»
  await detail.getByRole('button', { name: /^Deshacer la entrega de KFM 482 a / }).click()
  const undo = page.getByRole('dialog', { name: 'Deshacer la entrega' })
  await expect(undo.getByText(/El carro vuelve a «Esperando líder»/)).toBeVisible()
  await expect(undo.getByRole('button', { name: 'Deshacer la entrega' })).toBeDisabled()
  await undo.getByRole('button', { name: 'Se entregó al líder equivocado' }).click()
  await shot(page, 'p82-deshacer-computador')
  await Promise.all([saved(page, /\/deliveries\/\d+\/undo$/), undo.getByRole('button', { name: 'Deshacer la entrega' }).click()])
  expect(await closeNotice(page)).toContain(`La placa KFM 482 volvió a «Esperando líder» en ${S.A.name}`)
  await expect(detail.getByText('Esperando líder · 1')).toBeVisible()
  expect((await ok('GET', '/transport/point/state', P)).waiting.map((d) => d.plate)).toContain('KFM482')
  await expectHealthy(page, w)
})

test('[trp-permisos] El usuario del punto solo trabaja su punto; el coordinador no ve la planeación', async () => {
  const P = { token: S.point.token }
  for (const path of ['/transport/plan/overview', '/affiliates/page', '/lookup/search?q=a', '/transport/plan/live'])
    expect((await request('GET', path, P)).status, `el punto no entra a ${path}`).toBe(403)
  expect((await request('GET', '/transport/point/state', P)).status).toBe(200)
  const coord = S.coord2 ?? (await accountFor(S.C.admin, S.c2.cedula, 'coordinator'))
  expect((await request('GET', '/transport/plan/overview', { token: coord.token })).status, 'el coordinador no ve la planeación').toBe(403)
  expect((await request('GET', '/transport/mine', { token: coord.token })).status).toBe(200)
})

// Hallazgo n.º 20: cada aviso al celular queda atado a la versión de la cuenta y a la sesión con que se activó
// (ver LIVE_SUBSCRIPTIONS en transport-push.service.ts):
// - el usuario del punto: «Contraseña nueva» sube la versión de la cuenta y sus celulares dejan de recibir;
// - el Admin (su sesión queda en «Dónde tienes tu sesión abierta»): al salir, esa sesión se cierra y tampoco.
test('[trp-avisos] Los avisos al celular dejan de llegar con la contraseña nueva del punto y al salir el Admin', async () => {
  const keys = { p256dh: 'BPx'.padEnd(87, 'A'), auth: 'a'.repeat(22) }
  const schema = `campaign_${Number(S.C.id)}`
  const live = (endpoint) =>
    sqlCopy(`SELECT count(*) FROM ${schema}.push_subscriptions s JOIN ${schema}.users u ON u.id = s."userId"
      WHERE s.endpoint = '${endpoint}' AND s."sessionVersion" = COALESCE(u."sessionVersion", 0)
        AND NOT EXISTS (SELECT 1 FROM public.login_sessions ls WHERE ls.id::text = s."sessionId" AND ls."closedAt" IS NOT NULL)`)

  // El punto: activa y le cambian la contraseña
  const point = await loginAs(S.point.username, S.point.password)
  const pointEndpoint = `https://fcm.googleapis.com/fcm/send/qa-punto-${RUN}`
  const sub = (token, endpoint) => request('POST', '/transport/push/subscribe', { token, body: { endpoint, keys } })
  expect((await sub(point.body.access_token, pointEndpoint)).status).toBe(201)
  expect(live(pointEndpoint), 'activados, le llegan').toBe('1')
  await ok('POST', `/transport/plan/points/${S.A.id}/user/new-password`, S.C.admin)
  expect(live(pointEndpoint), 'con la contraseña nueva, a ese celular ya no').toBe('0')

  // El Admin: activa y sale
  const adminEndpoint = `https://fcm.googleapis.com/fcm/send/qa-admin-${RUN}`
  expect((await sub(S.C.admin.token, adminEndpoint)).status).toBe(201)
  expect(sqlCopy(`SELECT "sessionId" FROM ${schema}.push_subscriptions WHERE endpoint = '${adminEndpoint}'`)).toMatch(/^[0-9a-f-]{36}$/)
  expect(live(adminEndpoint), 'activados, le llegan').toBe('1')
  expect((await request('POST', '/auth/logout', { token: S.C.admin.token })).status).toBe(201)
  expect(live(adminEndpoint), 'al salir, a ese equipo ya no').toBe('0')
})
