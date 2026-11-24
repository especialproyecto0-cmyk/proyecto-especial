import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, RUN, enterWith, expectHealthy, ok, sqlCopy } from '../lib.mjs'
import { campaignWithPeople } from '../transporte.mjs'

// Costos y abuso (hallazgos n.º 22, 23 y 25; docs/contexto.md, punto 72), en una campaña nueva solo para esta prueba.
// La copia corre sin clave de Google: nada de esto le pregunta a Google ni gasta. Sin capturas (PRIVATE).
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 72
const S = {}
const status = () => ok('GET', `/pedagogy/geocode-status?coordinatorCedulas=${S.c1.cedula}`, S.C.admin)

test.beforeAll(async () => {
  Object.assign(S, await campaignWithPeople(F, 'QA COSTOS'))
  S.schema = `campaign_${Number(S.C.id)}`
})

test('[ped-google-apagado] Con Google apagado para la campaña, Pedagogía › ubicar líderes no arranca y lo dice', async ({ page }) => {
  await ok('PATCH', `/platform/google/campaigns/${S.C.id}`, 'superadmin', { enabled: false })
  try {
    const refused = await request('POST', '/pedagogy/geocode-leaders', { token: S.C.admin.token, body: { coordinatorCedulas: [S.c1.cedula] } })
    expect(refused.status, 'apagado no arranca').toBe(403)
    expect(refused.data?.message).toBe('El Super Admin tiene apagado Google Maps para esta campaña.')
    expect((await status()).googleOff, 'el estado lo dice').toBe(true)

    // La pantalla: el aviso y el botón quieto
    const w = await enterWith(page, S.C.admin.token, S.C.admin.user)
    await page.goto('/#/pedagogia/lideres?vista=mapa')
    await settle(page, 800)
    await expect(page.getByRole('status').filter({ hasText: 'El Super Admin tiene apagado Google Maps para esta campaña' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Geocodificar direcciones nuevas' })).toBeDisabled()
    await expectHealthy(page, w)
  } finally {
    await ok('PATCH', `/platform/google/campaigns/${S.C.id}`, 'superadmin', { enabled: true })
  }
  expect((await status()).googleOff, 'prendido otra vez').toBe(false)
})

test('[ped-reintentar] «Reintentar» solo vuelve a pedir las de hace más de un día y menos de 3 veces', async () => {
  const [recent, old, tired] = S.leaders1
  const failed = (who, ago, misses) =>
    sqlCopy(`UPDATE ${S.schema}.persons SET address = 'CALLE ${F} #${misses}-${RUN.slice(-2)}', lat = NULL, lng = NULL,
      "geocodedAddress" = 'CALLE ${F} #${misses}-${RUN.slice(-2)}', "geocodedAt" = now() - interval '${ago}', "geocodeMisses" = ${misses}
      WHERE cedula = '${who.cedula}'`)
  failed(recent, '1 hour', 1)
  failed(old, '2 days', 2)
  failed(tired, '2 days', 3)
  expect(await status()).toMatchObject({ failed: 3, needFix: 1, retryLater: 1 })

  const r = await ok('POST', '/pedagogy/geocode-retry-failed', S.C.admin, { coordinatorCedulas: [S.c1.cedula] })
  expect(r.reset, 'solo la de hace 2 días con menos de 3 intentos').toBe(1)
  const attempted = (who) => sqlCopy(`SELECT "geocodedAt" IS NOT NULL FROM ${S.schema}.persons WHERE cedula = '${who.cedula}'`)
  expect(attempted(old), 'esa vuelve a pendiente').toBe('f')
  expect(attempted(recent), 'la de hace una hora espera').toBe('t')
  expect(attempted(tired), 'la de 3 intentos hay que corregirla').toBe('t')
  expect(await status()).toMatchObject({ failed: 2, needFix: 1, retryLater: 1, pending: 1 })
})

test('[trp-avisos-destino] Los avisos al celular solo se activan con un servicio de avisos de los navegadores', async () => {
  const keys = { p256dh: 'BPx'.padEnd(87, 'A'), auth: 'a'.repeat(22) }
  const foreign = `https://127.0.0.1:4600/qa-${RUN}`
  const r = await request('POST', '/transport/push/subscribe', { token: S.C.admin.token, body: { endpoint: foreign, keys } })
  expect(r.status).toBe(400)
  expect(r.data?.message).toBe('Este navegador no puede recibir los avisos de EVE. Usa Chrome, Edge, Firefox o Safari.')
  expect(sqlCopy(`SELECT count(*) FROM ${S.schema}.push_subscriptions WHERE endpoint = '${foreign}'`), 'no se guardó').toBe('0')
})
