import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import { RUN, accountFor, enterWith, expectHealthy, loginAs, ok, saved, shot } from '../lib.mjs'
import { carPhoto, plannedPoint } from '../transporte.mjs'

// El encargado de un punto de transporte en el celular, el día de elecciones (ADR 0002 y 0003), en una
// campaña nueva solo para esta prueba. El punto A tiene 5 carros: 2 del coordinador uno y 3 del dos.
// - la primera vez el celular pregunta quién lo usa;
// - entregar con líder, placa (la recomendada la reconoce, con quién la recomendó) y una foto;
// - un carro que llega sin líder queda esperando y después se entrega;
// - si el coordinador ya completó, pregunta y queda «de más»;
// - sin señal se guarda en el celular y sube solo al volver;
// - «Necesito más carros», la respuesta del admin y «Ya se solucionó».
test.describe.configure({ mode: 'serial' })

const F = 50
const S = {}
const live = (pointId) => ok('GET', `/transport/plan/live/points/${pointId}`, S.C.admin)
const until = async (check, what) => {
  await expect.poll(check, { message: what, timeout: 20_000 }).toBe(true)
}

test.beforeAll(async () => {
  Object.assign(S, await plannedPoint(F, 'QA PUNTO'))
  const coord = await accountFor(S.C.admin, S.c1.cedula, 'coordinator')
  await ok('PATCH', '/transport/plan/settings', S.C.admin, { recommendMode: 'all' })
  await ok('POST', '/transport/mine/trusted', coord, { plate: 'KFM482', driverName: 'Luz Dary Rojas', driverCedula: '52987654', driverPhone: '3005550142' })
})

test('[trp-quien] [trp-entregar] [trp-esperando] [trp-demas] [trp-sinsenal] [trp-pedir] El encargado entrega carros en segundos, con señal y sin señal', async ({
  page,
  context,
}) => {
  const w = await enterWith(page, S.point.token, S.point.user)
  await page.goto('/')
  await settle(page, 800)

  // ¿Quién usa este celular?
  await expect(page.getByRole('heading', { name: '¿Quién usa este celular?' })).toBeVisible()
  await expect(page.getByText('Sofía Cárdenas')).toBeVisible()
  await page.getByText('Soy otra persona').click()
  await page.getByLabel('Tu nombre').fill('Daniel Rincón')
  await page.getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByText('0 de 5')).toBeVisible()
  await expect(page.getByText('Estás como')).toContainText('Daniel Rincón')
  // La hora límite que puso el admin (06:30), como se lee
  await expect(page.getByText('Los líderes pueden llegar hasta las 6:30 a. m.')).toBeVisible()

  // Entregar un carro recomendado: líder, placa y foto
  await page.getByRole('button', { name: 'Entregar carro' }).click()
  await page.getByLabel('Buscar líder por nombre o cédula').fill('ana')
  await page.getByRole('button', { name: /Ana Qa/ }).click()
  await page.locator('#deliver-plate').fill('kfm482')
  await expect(page.getByText(/^Recomendado por Coord Uno/)).toBeVisible()
  // [trp-conductor] El conductor y su celular, a la vista y llenos con los de la lista de recomendados
  const driver = page.getByRole('region', { name: '4. Conductor' })
  await expect(driver.getByLabel('Nombre')).toHaveValue('Luz Dary Rojas')
  await expect(driver.getByLabel('Celular')).toHaveValue('3005550142')
  await expect(driver.getByText('De la lista de recomendados. Si cambió, corrígelo.')).toBeVisible()
  await driver.scrollIntoViewIfNeeded()
  await shot(page, 'p82-conductor-celular')
  await expect(page.getByRole('button', { name: /^Entregar a / })).toBeDisabled()
  await page.locator('input[type=file]').setInputFiles(carPhoto())
  await expect(page.getByAltText('Foto del carro')).toBeVisible()
  await Promise.all([saved(page, /\/transport\/point\/deliveries$/), page.getByRole('button', { name: /^Entregar a Ana/ }).click()])
  await expect(page.getByText(/^Listo: KFM 482/)).toBeVisible()
  await until(async () => {
    const d = (await live(S.A.id)).deliveries.rows.find((r) => r.plate === 'KFM482')
    return !!d && d.trusted && d.hasPhoto && d.deliveredBy === 'Daniel Rincón'
  }, 'la entrega llega al admin con la foto, recomendado y con quién la entregó')

  // Un carro sin líder queda esperando; se entrega cuando llega su líder
  await page.getByRole('button', { name: 'Llegó un carro, todavía sin líder' }).click()
  await page.getByPlaceholder('ABC 123').fill('gzx715')
  await Promise.all([saved(page, /\/transport\/point\/deliveries$/), page.getByRole('button', { name: /Anotar: queda esperando/ }).click()])
  const waiting = page.getByRole('region', { name: 'Esperando líder' })
  await expect(waiting.getByText('GZX 715')).toBeVisible()
  await waiting.getByRole('button', { name: 'Entregar', exact: true }).click()
  await page.getByLabel('Buscar líder por nombre o cédula').fill('beto')
  await page.getByRole('button', { name: /Beto Qa/ }).click()
  await expect(page.getByText(/Es el que esperaba desde/)).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(carPhoto())
  await expect(page.getByAltText('Foto del carro')).toBeVisible()
  // Llegó sin conductor: para entregarlo hay que escribirlo
  await expect(page.getByRole('button', { name: /^Entregar a Beto/ })).toBeDisabled()
  await expect(page.getByText('Escribe el nombre del conductor y su celular (10 números).')).toBeVisible()
  await driver.getByLabel('Nombre').fill('Pedro Gómez')
  await driver.getByLabel('Celular').fill('300 123 4567')
  await Promise.all([saved(page, /\/transport\/point\/deliveries$/), page.getByRole('button', { name: /^Entregar a Beto/ }).click()])
  await until(async () => {
    const d = await live(S.A.id)
    return d.waiting.length === 0 && d.deliveries.total === 2
  }, 'el que esperaba quedó entregado')

  // El coordinador uno ya completó sus 2: pregunta y queda «de más»
  await page.getByRole('button', { name: 'Entregar carro' }).click()
  await page.getByLabel('Buscar líder por nombre o cédula').fill('camila')
  await page.getByRole('button', { name: /Camila Qa/ }).click()
  await expect(page.getByText(/ya tiene sus 2/)).toBeVisible()
  await page.locator('#deliver-plate').fill('PLX338')
  await page.locator('input[type=file]').setInputFiles(carPhoto())
  await expect(page.getByAltText('Foto del carro')).toBeVisible()
  await driver.getByLabel('Nombre').fill('Marta Ruiz')
  await driver.getByLabel('Celular').fill('3017778899')
  await page.getByRole('button', { name: /^Entregar a Camila/ }).click()
  await Promise.all([saved(page, /\/transport\/point\/deliveries$/), page.getByRole('button', { name: 'Entregar igual' }).click()])
  await until(async () => (await live(S.A.id)).deliveries.rows.some((r) => r.plate === 'PLX338' && r.extra), 'queda como «de más»')

  // Sin señal: queda en el celular y sube solo al volver. Antes, que haya terminado de subir la foto de la
  // entrega anterior: aquí se prueba una llegada sin señal (la foto que queda colgada, en [trp-sinsenal-foto])
  await expect(page.getByText('Todo guardado')).toBeVisible({ timeout: 30_000 })
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Llegó un carro, todavía sin líder' }).click()
  await page.getByPlaceholder('ABC 123').fill('MNB204')
  await page.getByRole('button', { name: /Anotar: queda esperando/ }).click()
  await expect(page.getByText(/Sin señal: 1 por subir/)).toBeVisible()
  await expect(waiting.getByText('MNB 204')).toBeVisible()
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText('Todo guardado')).toBeVisible({ timeout: 20_000 })
  await until(async () => (await live(S.A.id)).waiting.some((d) => d.plate === 'MNB204'), 'lo de sin señal llegó al servidor')

  // Necesito más carros → el admin responde → Ya se solucionó
  await page.getByRole('button', { name: 'Necesito más carros' }).click()
  await page.getByRole('button', { name: 'Uno más' }).click()
  await page.getByRole('button', { name: 'Uno más' }).click()
  await page.getByRole('button', { name: /^Coord Dos/ }).click()
  await Promise.all([saved(page, /\/transport\/point\/requests$/), page.getByRole('button', { name: 'Avisar: necesito 2 carros' }).click()])
  await expect(page.getByText('Pediste 2 carros')).toBeVisible()
  const day = await ok('GET', '/transport/plan/live', S.C.admin)
  const row = day.points.find((p) => p.pointId === S.A.id)
  expect(row.state, 'el admin ve que el punto pidió carros').toBe('request')
  expect(row.request.coordinatorName).toMatch(/COORD DOS/)
  await ok('POST', `/transport/plan/live/requests/${row.request.id}/reply`, S.C.admin, { text: `Van 2 en camino ${RUN}` })
  await expect(page.getByText(`«Van 2 en camino ${RUN}»`)).toBeVisible({ timeout: 20_000 })
  await Promise.all([saved(page, /\/resolve$/), page.getByRole('button', { name: 'Ya se solucionó' }).click()])
  await expect(page.getByText('Pediste 2 carros')).toHaveCount(0)
  await until(async () => (await ok('GET', '/transport/plan/live', S.C.admin)).points.find((p) => p.pointId === S.A.id).state !== 'request', 'el admin ve que ya se solucionó')

  await expect(page.getByText('3 de 5')).toBeVisible()
  // Lo de sin señal deja consultas que no llegaron mientras no había red
  await expectHealthy(page, w, { allowApi: [/sin respuesta/] })
})

// Punto 82: una placa, un solo líder en el día, en todos los puntos; el conductor siempre al entregar; el encargado
// antes del usuario del punto; y el Admin deshace una entrega a cualquier hora, con el motivo, en el Historial.
test('[trp-conductor] [trp-placa-dia] [trp-encargado] [trp-deshacer] Una placa un líder, conductor obligatorio, encargado antes del usuario y el Admin deshace', async ({
  page,
}) => {
  const A = { token: S.point.token, user: S.point.user }
  const post = (who, body) => request('POST', '/transport/point/deliveries', { token: who.token, body: { by: 'QA', ...body } })
  const id = () => `qa-${RUN}-${Math.random().toString(36).slice(2, 10)}`
  const leadersOf = async (who) => (await ok('GET', '/transport/point/offline-data', who)).leaders
  const [ana, , camila] = await leadersOf(A).then((ls) => ['ANA', 'BETO', 'CAMILA'].map((n) => ls.find((l) => l[1].startsWith(n))))

  // [trp-encargado] El punto B no tiene encargado: no se le crea usuario hasta escribirlo
  const noManager = await request('POST', `/transport/plan/points/${S.B.id}/user`, { token: S.C.admin.token })
  expect(noManager.status).toBe(400)
  expect(noManager.data.message).toBe('Escribe primero el nombre del encargado del punto: el usuario es para él.')
  await ok('PATCH', `/transport/plan/points/${S.B.id}`, S.C.admin, { managerName: 'Pedro Pérez', managerPhone: '3115550111' })
  const accountB = await ok('POST', `/transport/plan/points/${S.B.id}/user`, S.C.admin)
  const loginB = await loginAs(accountB.username, accountB.password)
  const B = { token: loginB.body.access_token, user: loginB.body.user }
  // Con usuario, el encargado no puede quedar vacío
  const emptied = await request('PATCH', `/transport/plan/points/${S.B.id}`, { token: S.C.admin.token, body: { managerName: '' } })
  expect(emptied.status).toBe(400)
  expect(emptied.data.message).toMatch(/^Este punto ya tiene usuario: el encargado no puede quedar vacío/)

  // [trp-conductor] Entregar sin conductor no se guarda (tampoco por la API); llegar sin líder, sí
  const noDriver = await post(A, { clientId: id(), plate: 'RTY321', leaderCedula: camila[0], confirm: true })
  expect(noDriver.status).toBe(400)
  expect(noDriver.data.message).toBe('Escribe el nombre del conductor para entregar el carro')
  const noPhone = await post(A, { clientId: id(), plate: 'RTY321', leaderCedula: camila[0], confirm: true, driverName: 'Sara Díaz' })
  expect(noPhone.data.message).toBe('Escribe el celular del conductor para entregar el carro')

  // [trp-placa-dia] El mismo carro llega a A y a B; se entrega en B y sale solo de «Esperando líder» de A
  const [diego] = await leadersOf(B)
  expect((await post(A, { clientId: id(), plate: 'XYZ987' })).status).toBeLessThan(300)
  expect((await post(B, { clientId: id(), plate: 'XYZ987', driverName: 'Sara Díaz', driverPhone: '3204445566' })).status).toBeLessThan(300)
  expect((await ok('GET', '/transport/point/state', A)).waiting.map((w) => w.plate)).toContain('XYZ987')
  const inB = await post(B, { clientId: id(), plate: 'XYZ987', leaderCedula: diego[0], confirm: true })
  expect(inB.status, 'en B se entrega con el conductor que se anotó al llegar').toBeLessThan(300)
  expect(inB.data.delivery.driverName).toBe('SARA DÍAZ')
  expect((await ok('GET', '/transport/point/state', A)).waiting.map((w) => w.plate), 'sale de «Esperando líder» de A').not.toContain('XYZ987')
  expect((await ok('GET', `/transport/plan/live/points/${S.A.id}`, S.C.admin)).waiting.map((w) => w.plate)).not.toContain('XYZ987')
  // En A ya no se puede entregar a otro líder: dice a quién, a qué hora y en qué punto
  const again = await post(A, { clientId: id(), plate: 'XYZ987', leaderCedula: camila[0], confirm: true, driverName: 'Sara Díaz', driverPhone: '3204445566' })
  expect(again.status).toBe(400)
  expect(again.data.message).toMatch(/^La placa XYZ 987 ya se entregó hoy a DIEGO .+ a las \d{1,2}:\d{2} [ap]\. m\. en .+\. Una placa es para un solo líder en el día; si fue un error, pídele al admin que la deshaga\.$/)
  // La de esta mañana (KFM 482, a Ana) tampoco se vuelve a entregar, ni en el mismo punto
  const kfm = await post(A, { clientId: id(), plate: 'KFM482', leaderCedula: ana[0], confirm: true })
  expect(kfm.data.message).toMatch(/^La placa KFM 482 ya se entregó hoy a ANA .+ en este punto\./)

  // En el celular, la placa ya entregada se ve en rojo y no deja entregar
  const w = await enterWith(page, A.token, A.user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByText('Soy otra persona').click()
  await page.getByLabel('Tu nombre').fill('Daniel Rincón')
  await page.getByRole('button', { name: 'Empezar' }).click()
  await page.getByRole('button', { name: 'Entregar carro' }).click()
  await page.getByLabel('Buscar líder por nombre o cédula').fill('camila')
  await page.getByRole('button', { name: /Camila Qa/ }).click()
  await page.locator('#deliver-plate').fill('xyz987')
  await expect(page.getByRole('alert')).toContainText(/Esta placa ya se entregó hoy a Diego .+ Si fue un error, pídele al admin que la deshaga\./)
  await expect(page.getByRole('button', { name: /^Entregar a Camila/ })).toBeDisabled()
  await shot(page, 'p82-placa-ya-entregada-celular')
  await expectHealthy(page, w)

  // [trp-deshacer] El Admin deshace la de B con el motivo: vuelve a esperar en B (y en A), y la placa queda libre
  const row = (await ok('GET', `/transport/plan/live/points/${S.B.id}`, S.C.admin)).deliveries.rows.find((r) => r.plate === 'XYZ987')
  const noReason = await request('POST', `/transport/plan/live/deliveries/${row.id}/undo`, { token: S.C.admin.token, body: { reason: '' } })
  expect(noReason.status).toBe(400)
  expect(noReason.data.message).toBe('Escribe por qué se deshace la entrega')
  await ok('POST', `/transport/plan/live/deliveries/${row.id}/undo`, S.C.admin, { reason: 'Se entregó al líder equivocado' })
  const liveB = await ok('GET', `/transport/plan/live/points/${S.B.id}`, S.C.admin)
  expect(liveB.deliveries.rows.map((r) => r.plate)).not.toContain('XYZ987')
  expect(liveB.waiting.find((r) => r.plate === 'XYZ987')?.driverName, 'vuelve a esperar con su conductor').toBe('SARA DÍAZ')
  expect((await ok('GET', '/transport/point/state', A)).waiting.map((r) => r.plate), 'y vuelve a salir en A').toContain('XYZ987')
  const history = JSON.stringify(await ok('GET', '/history', S.C.admin))
  expect(history).toContain('Deshizo la entrega de la placa XYZ 987 a DIEGO')
  expect(history).toContain('Se entregó al líder equivocado')
  // Ahora sí se le entrega al líder que era
  const right = await post(A, { clientId: id(), plate: 'XYZ987', leaderCedula: camila[0], confirm: true, driverName: 'Sara Díaz', driverPhone: '3204445566' })
  expect(right.status, 'la placa quedó libre').toBeLessThan(300)
})

// Si la señal se va justo mientras sube la foto de una entrega, esa subida puede quedar colgada. Al volver la señal, lo
// pendiente sube enseguida (se corta la colgada y empieza otra); antes se quedaba esperando a la colgada.
test('[trp-sinsenal-foto] Si la subida de la foto queda colgada, al volver la señal sube enseguida', async ({ page }) => {
  test.skip(!process.env.S3_ENDPOINT, 'hace falta el simulador de fotos')
  const w = await enterWith(page, S.point.token, S.point.user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByText('Soy otra persona').click()
  await page.getByLabel('Tu nombre').fill('Daniel Rincón')
  await page.getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByText('Todo guardado')).toBeVisible({ timeout: 30_000 })

  // La subida de la foto a Amazon no responde (como cuando la señal se va en medio)
  const amazon = new URL(process.env.S3_ENDPOINT).host
  let stuck = true
  let held = 0
  await page.route(
    (url) => url.host === amazon,
    async (route) => {
      if (route.request().method() !== 'POST' || !stuck) return route.continue()
      held++
      // Nunca responde: como una conexión que se murió sin avisar (la que quedó así, queda así)
      await new Promise(() => {})
    },
  )
  await page.getByRole('button', { name: 'Entregar carro' }).click()
  await page.getByLabel('Buscar líder por nombre o cédula').fill('elena')
  await page.getByRole('button', { name: /Elena Qa/ }).click()
  await page.locator('#deliver-plate').fill('SDF456')
  await page.locator('input[type=file]').setInputFiles(carPhoto())
  await expect(page.getByAltText('Foto del carro')).toBeVisible()
  const driver = page.getByRole('region', { name: '4. Conductor' })
  await driver.getByLabel('Nombre').fill('Rosa Peña')
  await driver.getByLabel('Celular').fill('3012223344')
  await page.getByRole('button', { name: /^Entregar a Elena/ }).click()
  await expect.poll(() => held, { message: 'la foto empezó a subir y quedó colgada' }).toBeGreaterThan(0)
  await expect(page.getByText(/1 por subir|Subiendo 1/)).toBeVisible()

  // La conexión quedó pegada (con señal débil el celular no siempre se entera de que se fue) y vuelve: al avisar que
  // volvió, corta la subida colgada y la hace otra vez enseguida, sin esperar el reintento de cada 30 s
  stuck = false
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByText('Todo guardado')).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(async () => (await live(S.A.id)).deliveries.rows.find((r) => r.plate === 'SDF456')?.hasPhoto, {
      message: 'la entrega llegó con su foto',
      timeout: 10_000,
    })
    .toBe(true)
  await expectHealthy(page, w, { allowApi: [/sin respuesta/] })
})
