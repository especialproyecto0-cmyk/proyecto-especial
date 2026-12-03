import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { RUN, accountFor, enterWith, expectHealthy, loginAs, makeCampaign, makeCoordinator, makeLeader, ok, saved, shot } from '../lib.mjs'

// «Actividades» en el celular (punto 64), en una campaña nueva solo para esta prueba: el coordinador
// entrega con la foto de la galería, sin señal queda «Por subir» y sube sola; a la pedagoga que
// comparte el líder le sale «Ya la entregó…»; con «Solo Actividades» no ve las visitas.
test.describe.configure({ mode: 'serial' })

const F = 65
const S = {}
const photoFile = join(tmpdir(), `qa-actividad-${RUN}.jpg`)
const pending = /quedó en el celular|quedaron en el celular/

test.beforeAll(async () => {
  writeFileSync(photoFile, Buffer.from(FOTOS[1], 'base64'))
  S.C = await makeCampaign('ACT CELULAR')
  const A = S.C.admin
  // Una campaña nueva no tiene grupos: todo coordinador va en uno
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
  S.c1 = await makeCoordinator(F, 1, { as: A })
  S.leaders = []
  for (const n of [11, 12, 13]) S.leaders.push(await makeLeader(F, n, S.c1.cedula, { as: A }))
  S.coord = await accountFor(A, S.c1.cedula, 'coordinator')
  const p = await ok('POST', '/users/pedagogos', A, { firstName: 'PEDAGOGA', lastName: `CELULAR ${RUN}` })
  const pLogin = await loginAs(p.username, p.password)
  S.ped = { token: pLogin.body.access_token, user: pLogin.body.user }
  await ok('POST', '/pedagogy/assignments', A, { pedagogoCedula: S.ped.user.personCedula, coordinatorCedula: S.c1.cedula })
  // Sin tocar, un pedagogo tiene «Solo Visitas» (punto 87): a esta se le prenden las Actividades
  const pedRow = (await ok('GET', '/activities/pedagogos', A)).find((x) => x.cedula === S.ped.user.personCedula)
  await ok('PATCH', '/activities/pedagogos/views', A, { userIds: [pedRow.userId], view: 'both' })
  S.a = await ok('POST', '/activities', A, { name: `Anchetas ${RUN}`, description: 'Una ancheta por líder', who: 'both', scope: 'all' })
})

test('[act-coord] [act-sinsenal] El coordinador entrega con foto, con y sin señal', async ({ page, context }) => {
  const w = await enterWith(page, S.coord.token, S.coord.user)
  await page.goto('/#/actividades')
  await settle(page, 800)
  // Sin nada más habilitado, el coordinador entra directo a Actividades (sin la fila de «Qué ver»)
  await expect(page.getByRole('tab', { name: 'Actividades' })).toHaveCount(0)
  await expect(page.getByText(`Anchetas ${RUN}`)).toBeVisible()
  await expect(page.getByText('0 de 3')).toBeVisible()

  // Sin foto no deja; con la de la galería sí
  await page.getByRole('button', { name: 'Entregar' }).first().click()
  await page.getByRole('button', { name: 'Guardar entrega' }).click()
  await expect(page.getByText('Toma o escoge la foto de la entrega.')).toBeVisible()
  await page.getByLabel(/de la galería/).setInputFiles(photoFile)
  await page.getByPlaceholder('Ej. La recibió la esposa').fill('La recibió la esposa')
  await page.getByRole('button', { name: 'Guardar entrega' }).click()
  await expect(page.getByText('1 de 3')).toBeVisible()
  await expect(page.getByText(pending)).toHaveCount(0)
  await shot(page, 'coordinador-actividades')

  // Sin señal: queda en el celular y sube sola al volver
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Entregar' }).first().click()
  await page.getByLabel(/de la galería/).setInputFiles(photoFile)
  await page.getByRole('button', { name: 'Guardar entrega' }).click()
  await expect(page.getByText(pending).first()).toBeVisible()
  await page.getByRole('button', { name: /^Entregadas/ }).click()
  await expect(page.getByText('Por subir')).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByText(pending)).toHaveCount(0, { timeout: 40_000 })
  await expect(page.getByText('✓ Entregada')).toHaveCount(2)
  const s = (await ok('GET', `/activities/${S.a.id}`, S.C.admin)).summary
  expect(s).toMatchObject({ delivered: 2, byCoordinators: 2 })

  // La suya: la foto y «Cambiar la foto o la nota»
  await page
    .getByText(/La entregaste tú/)
    .first()
    .click()
  await expect(page.getByRole('img', { name: /Foto de la entrega/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cambiar la foto o la nota' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click()
  // Sin señal, las consultas al servidor no tienen respuesta: es lo esperado
  await expectHealthy(page, w, { allowApi: [/^sin respuesta/] })
})

test('[act-una] [act-pedagogo] La pedagoga ve «Ya la entregó…»; con «Solo Actividades» no ve las visitas', async ({ page }) => {
  const w = await enterWith(page, S.ped.token, S.ped.user)
  await page.goto('/')
  await settle(page, 1000)
  await page.getByRole('tab', { name: 'Actividades' }).click()
  await expect(page.getByText('2 de 3')).toBeVisible()
  await page.getByRole('button', { name: /^Entregadas/ }).click()
  await page
    .getByText(/La entregó .*\(coordinador\)/)
    .first()
    .click()
  await expect(page.getByText(/^Ya la entregó .*\(coordinador\)/)).toBeVisible()
  await expect(page.getByText('No tienes que hacer nada con este líder.')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click()
  // Le entrega a la que falta
  await page.getByRole('button', { name: /^Faltan/ }).click()
  await page.getByRole('button', { name: 'Entregar' }).click()
  await page.getByLabel(/de la galería/).setInputFiles(photoFile)
  // La entrega se guarda en el celular y sube después (con su foto): se espera a que llegue al servidor antes de
  // cerrar la actividad, si no el cierre le gana y la entrega queda como «no entró» (pasaba de vez en cuando)
  const delivered = saved(page, /\/activities\/mine\/\d+\/deliveries$/)
  await page.getByRole('button', { name: 'Guardar entrega' }).click()
  await expect(page.getByText('3 de 3')).toBeVisible()
  await expect(page.getByText('¡Listo! Ya la tienen todos tus líderes.')).toBeVisible()
  expect((await delivered).status(), 'la entrega llegó al servidor').toBeLessThan(300)

  // «Solo Actividades»: sin Visitas; sin ninguna abierta, el aviso
  const list = await ok('GET', '/activities/pedagogos', S.C.admin)
  const me = list.find((p) => p.name === `PEDAGOGA CELULAR ${RUN}`)
  await ok('PATCH', `/activities/pedagogos/${me.userId}/view`, S.C.admin, { view: 'activities' })
  await ok('POST', `/activities/${S.a.id}/close`, S.C.admin)
  await page.reload()
  await settle(page, 1000)
  await expect(page.getByText('No hay ninguna actividad abierta')).toBeVisible()
  await expect(page.getByText('Tu cuenta es solo para actividades: no ves las visitas de Pedagogía.')).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Visitas' })).toHaveCount(0)
  await ok('PATCH', `/activities/pedagogos/${me.userId}/view`, S.C.admin, { view: 'both' })
  // Si el celular pide su lista justo cuando se cierra, el servidor dice que ya se cerró: es lo esperado
  await expectHealthy(page, w, { allowApi: [/^400 GET \/activities\/mine\/\d+\/leaders$/] })
})

test('[act-sinsenal] [act-cerrar] Si la cierran mientras la entrega espera en el celular, le avisa que no entró', async ({
  page,
  context,
}) => {
  // Otra actividad, solo para los coordinadores (la de las anchetas ya se cerró)
  const b = await ok('POST', '/activities', S.C.admin, { name: `Bonos ${RUN}`, who: 'coordinators', scope: 'all' })
  const w = await enterWith(page, S.coord.token, S.coord.user)
  await page.goto('/#/actividades')
  await settle(page, 800)
  await expect(page.getByText(`Bonos ${RUN}`)).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Entregar' }).first().click()
  await page.getByLabel(/de la galería/).setInputFiles(photoFile)
  await page.getByRole('button', { name: 'Guardar entrega' }).click()
  await expect(page.getByText(pending).first()).toBeVisible()
  // El Admin la cierra mientras tanto
  await ok('POST', `/activities/${b.id}/close`, S.C.admin)
  await context.setOffline(false)
  await expect(page.getByText(/No entró la entrega de .*: Esta actividad ya se cerró/)).toBeVisible({ timeout: 40_000 })
  await expect(page.getByText('No hay ninguna actividad abierta')).toBeVisible()
  await page.getByRole('button', { name: 'Entendido' }).click()
  await expect(page.getByText(`Bonos ${RUN}`)).toHaveCount(0)
  expect((await ok('GET', `/activities/${b.id}`, S.C.admin)).summary.deliveries).toBe(0)
  // Lo esperado: sin señal no hay respuesta, y con la actividad cerrada el servidor dice que no (400)
  await expectHealthy(page, w, { allowApi: [/^sin respuesta/, /^400 GET \/activities\/mine\/\d+\//], allowRejected: [/\/activities\/mine\//] })
})

// Si la señal se va justo mientras sube la foto de una entrega, esa subida puede quedar colgada. Al volver la señal,
// lo pendiente sube enseguida (se corta la colgada y empieza otra); antes se quedaba esperando a la colgada.
test('[act-sinsenal-foto] Si la subida de la foto queda colgada, al volver la señal sube enseguida', async ({ page }) => {
  test.skip(!process.env.S3_ENDPOINT, 'hace falta el simulador de fotos')
  const kit = await ok('POST', '/activities', S.C.admin, { name: `Kits ${RUN}`, who: 'coordinators', scope: 'all' })
  const w = await enterWith(page, S.coord.token, S.coord.user)
  await page.goto('/#/actividades')
  await settle(page, 800)
  await expect(page.getByText(`Kits ${RUN}`)).toBeVisible()

  // La subida de la foto a Amazon no responde (como una conexión que se murió sin avisar)
  const amazon = new URL(process.env.S3_ENDPOINT).host
  let stuck = true
  let held = 0
  await page.route(
    (url) => url.host === amazon,
    async (route) => {
      if (route.request().method() !== 'POST' || !stuck) return route.continue()
      held++
      await new Promise(() => {})
    },
  )
  await page.getByRole('button', { name: 'Entregar' }).first().click()
  await page.getByLabel(/de la galería/).setInputFiles(photoFile)
  await page.getByRole('button', { name: 'Guardar entrega' }).click()
  await expect.poll(() => held, { message: 'la foto empezó a subir y quedó colgada' }).toBeGreaterThan(0)

  // Vuelve la señal: corta la subida colgada y la hace otra vez enseguida, sin esperar el reintento de cada 30 s
  stuck = false
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect
    .poll(async () => (await ok('GET', `/activities/${kit.id}`, S.C.admin)).summary.deliveries, {
      message: 'la entrega llegó al servidor con su foto',
      timeout: 15_000,
    })
    .toBe(1)
  await expect(page.getByText(pending)).toHaveCount(0)
  await expectHealthy(page, w, { allowApi: [/^sin respuesta/] })
})
