import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { RUN, accountFor, enterWith, expectHealthy, ok, saved } from '../lib.mjs'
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
  await page.getByRole('button', { name: /^Entregar a Camila/ }).click()
  await Promise.all([saved(page, /\/transport\/point\/deliveries$/), page.getByRole('button', { name: 'Entregar igual' }).click()])
  await until(async () => (await live(S.A.id)).deliveries.rows.some((r) => r.plate === 'PLX338' && r.extra), 'queda como «de más»')

  // Sin señal: queda en el celular y sube solo al volver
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
