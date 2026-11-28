import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, RUN, closeNotice, enterAs, enterWith, expectHealthy, makeAffiliate, ok, saved, sqlCopy } from '../lib.mjs'
import { campaignWithPeople } from '../transporte.mjs'

// Distancia a pie al puesto (docs/contexto.md, punto 44), en una campaña nueva solo para esta prueba.
// Nada de esto llama a Google (no gasta): la casa que Google dejó en el barrio se pone a mano en el
// mapa, un puesto sin ubicar se pone en el mapa, y el Super Admin apaga Google para la campaña y
// cambia entre «Solo lo gratis» y «Con un tope». Pasa por pantallas del Super Admin: sin capturas.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 55
const S = {}
const GOOD = `X|QA${RUN}|PUESTO BIEN`
const MISSING = `X|QA${RUN}|PUESTO SIN`
const GOOD_ADDRESS = `CALLE 45 # 12-30 QA ${RUN}`
// «Buscarlo en Google Maps ↗» (no gasta: abre la búsqueda de Google Maps)
const SEARCH = /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/
const summary = () => ok('GET', `/transport/walk/summary?coordinators=${S.c1.cedula}&threshold=1000`, S.C.admin)

test.beforeAll(async () => {
  Object.assign(S, await campaignWithPeople(F, 'QA DISTANCIA'))
  S.barrio = await makeAffiliate(F, 31, S.leaders1[0].cedula, { as: S.C.admin })
  S.exact = await makeAffiliate(F, 32, S.leaders1[1].cedula, { as: S.C.admin })
  const schema = `campaign_${S.C.id}`
  // Dos puestos: uno ubicado exacto y otro sin ubicar
  sqlCopy(`INSERT INTO public.voting_places (key, name, municipality, address, lat, lng, precision) VALUES
    ('${GOOD}', 'PUESTO BIEN QA ${RUN}', 'BARRANQUILLA', '${GOOD_ADDRESS}', 10.963, -74.796, 'exacto'),
    ('${MISSING}', 'PUESTO SIN UBICAR QA ${RUN}', 'BARRANQUILLA', NULL, NULL, NULL, NULL)`)
  sqlCopy(`UPDATE ${schema}.affiliates SET "votingPlaceKey" = '${GOOD}' WHERE "personCedula" = '${S.barrio.cedula}'`)
  sqlCopy(`UPDATE ${schema}.affiliates SET "votingPlaceKey" = '${MISSING}' WHERE "personCedula" = '${S.exact.cedula}'`)
  // Como lo deja Google: una casa solo en el barrio y otra exacta
  sqlCopy(`UPDATE ${schema}.persons SET address = 'MZ 4 LT 7 BARRIO QA', lat = 10.951, lng = -74.791, "geoPrecision" = 'barrio',
    "geocodedAt" = now(), "geocodedAddress" = 'MZ 4 LT 7 BARRIO QA' WHERE cedula = '${S.barrio.cedula}'`)
  sqlCopy(`UPDATE ${schema}.persons SET address = 'CALLE 10 #20-30', lat = 10.972, lng = -74.783, "geoPrecision" = 'exact',
    "geocodedAt" = now(), "geocodedAddress" = 'CALLE 10 #20-30' WHERE cedula = '${S.exact.cedula}'`)
})

test('[tra-casa] Revisa la dirección: la casa que Google dejó en el barrio se pone a mano en el mapa', async ({ page }) => {
  const before = await summary()
  expect(before.counts, 'una por revisar y una con el puesto sin ubicar').toMatchObject({ check: 1, no_place: 1 })
  const w = await enterWith(page, S.C.admin.token, S.C.admin.user)
  await page.goto('/#/transporte/distancia')
  await settle(page)
  await page.getByRole('group', { name: 'De quién' }).getByRole('button', { name: 'Unos coordinadores' }).click()
  await page.getByLabel('Agregar coordinador').fill('coord uno')
  await page.locator('main ul li button').filter({ hasText: /^Coord Uno/i }).first().click()
  await settle(page, 1000)
  await page
    .getByRole('group', { name: 'Cuáles ver' })
    .getByRole('button', { name: /^Revisa la dirección 1$/ })
    .click()
  await settle(page, 600)
  await expect(page.getByText('Solo el barrio').first()).toBeVisible()
  // La dirección del puesto, debajo de su nombre
  await expect(page.getByText(GOOD_ADDRESS).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Poner en el mapa' }).first().click()
  const sheet = page.getByRole('dialog').filter({ hasText: 'Poner la casa en el mapa' })
  await expect(sheet.locator('.leaflet-container')).toBeVisible()
  // Su dirección y «Buscarlo en Google Maps ↗», para mirar dónde queda
  await expect(sheet.getByText('Dirección', { exact: true })).toBeVisible()
  const search = sheet.getByRole('link', { name: 'Buscarlo en Google Maps ↗' })
  await expect(search).toHaveAttribute('href', SEARCH)
  expect(decodeURIComponent((await search.getAttribute('href')) ?? ''), 'busca la dirección de la casa').toContain('MZ 4 LT 7 BARRIO QA')
  await sheet.locator('.leaflet-container').click({ position: { x: 320, y: 90 } })
  await Promise.all([saved(page, /\/transport\/walk\/home\//, 'PATCH'), sheet.getByRole('button', { name: 'Guardar el punto' }).click()])
  expect(await closeNotice(page)).toContain('Queda puesta en el mapa')
  expect(sqlCopy(`SELECT "geoPrecision" FROM campaign_${S.C.id}.persons WHERE cedula = '${S.barrio.cedula}'`), 'quedó puesta a mano').toBe(
    'manual',
  )
  const after = await summary()
  expect(after.counts, 'ya no hay que revisarla: falta medirla').toMatchObject({ check: 0, pending: 1, no_place: 1 })
  await expectHealthy(page, w)
})

test('[tra-puesto] Puestos de votación: el puesto sin ubicar se pone en el mapa', async ({ page }) => {
  const w = await enterWith(page, S.C.admin.token, S.C.admin.user)
  await page.goto('/#/transporte/puestos')
  await settle(page)
  await expect(page.getByText('Falta 1 puesto por ubicar exacto')).toBeVisible()
  const row = page.locator('main li').filter({ hasText: new RegExp(`puesto sin ubicar qa ${RUN}`, 'i') })
  await expect(row.getByText('Sin ubicar', { exact: true })).toBeVisible()
  await row.getByRole('button', { name: 'Poner en el mapa' }).click()
  const sheet = page.getByRole('dialog').filter({ hasText: 'Poner el puesto en el mapa' })
  await expect(sheet.getByText('Al guardarlo se vuelve a medir el camino de su afiliado')).toBeVisible()
  // Sin dirección (los creados al cruzar con el censo): lo dice y se busca por el nombre
  await expect(sheet.getByText('Sin dirección: solo se sabe el nombre y el municipio (Barranquilla). Búscalo por el nombre.')).toBeVisible()
  const search = sheet.getByRole('link', { name: 'Buscarlo en Google Maps ↗' })
  await expect(search).toHaveAttribute('href', SEARCH)
  expect(decodeURIComponent((await search.getAttribute('href')) ?? ''), 'busca el puesto por su nombre').toContain(`PUESTO SIN UBICAR QA ${RUN}`)
  // «Preguntarle a Google» (punto 80): dice lo que cuesta y no guarda nada solo; sin la clave de Google (la QA no la
  // tiene) dice por qué no pudo, y el puesto sigue sin ubicar
  await expect(sheet.getByText('«Preguntarle a Google» usa 1 o 2 de las búsquedas gratis del mes y no guarda nada solo.')).toBeVisible()
  await Promise.all([saved(page, /\/transport\/walk\/places\/.+\/locate$/), sheet.getByRole('button', { name: 'Preguntarle a Google' }).click()])
  await expect(sheet.getByText(/Google no dejó buscar los puestos/)).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Guardar el puesto' })).toBeDisabled()
  expect(sqlCopy(`SELECT count(*) FROM campaign_${S.C.id}.voting_place_marks WHERE "placeKey" = '${MISSING}'`), 'preguntar no guarda nada').toBe('0')
  await sheet.locator('.leaflet-container').click({ position: { x: 300, y: 120 } })
  await Promise.all([saved(page, /\/transport\/walk\/places\//, 'PATCH'), sheet.getByRole('button', { name: 'Guardar el puesto' }).click()])
  expect(await closeNotice(page)).toContain('El puesto quedó en ese punto')
  await expect(page.getByText('Todos los puestos de la campaña están ubicados.')).toBeVisible()
  // Queda en la campaña, no en la tabla de puestos de todas (hallazgo n.º 9): las demás lo siguen viendo donde estaba
  const [lat, by] = sqlCopy(`SELECT (lat IS NOT NULL) || '|' || "placedBy" FROM campaign_${S.C.id}.voting_place_marks WHERE "placeKey" = '${MISSING}'`).split('|')
  expect(lat, 'el puesto quedó puesto a mano en la campaña').toBe('true')
  expect(by, 'dice quién lo puso').toMatch(/\(Admin\)$/)
  expect(sqlCopy(`SELECT coalesce(precision, 'sin') FROM public.voting_places WHERE key = '${MISSING}'`), 'la tabla de puestos de todas no cambió').toBe('sin')
  expect((await summary()).counts, 'los dos afiliados ya se pueden medir').toMatchObject({ check: 0, no_place: 0, pending: 2 })
  await expectHealthy(page, w)
})

test('[tra-google] Super Admin › Google Maps: apaga la campaña y cambia entre lo gratis y un tope', async ({ page }) => {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await page
    .getByRole('tab', { name: 'Google Maps' })
    .or(page.getByRole('button', { name: 'Google Maps' }))
    .first()
    .click()
  await expect(page.getByText('Cómo se gasta')).toBeVisible()

  // Apagada: la campaña no puede calcular (y no gasta)
  const toggle = page.getByRole('switch', { name: `Google Maps para ${S.C.name}` })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await Promise.all([saved(page, /\/platform\/google\/campaigns\//, 'PATCH'), toggle.click()])
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect((await summary()).google.enabled, 'el admin la ve apagada').toBe(false)
  const refused = await request('POST', '/transport/walk/calculate', { token: S.C.admin.token, body: { coordinators: [S.c1.cedula] } })
  expect(refused.status, 'apagada no deja calcular').toBe(403)
  await Promise.all([saved(page, /\/platform\/google\/campaigns\//, 'PATCH'), toggle.click()])
  await expect(toggle).toHaveAttribute('aria-checked', 'true')

  // Con un tope: pregunta antes; después, de vuelta a solo lo gratis
  const start = await ok('GET', '/platform/google', 'superadmin')
  await page.getByText('Con un tope en dólares').click()
  await page.getByLabel('Tope del mes, en dólares').fill('50')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByText('Permitir gastar hasta US$50 al mes')).toBeVisible()
  await Promise.all([saved(page, /\/platform\/google$/, 'PATCH'), page.getByRole('button', { name: 'Sí, con tope' }).click()])
  expect(await closeNotice(page)).toContain('con tope de US$50')
  expect(await ok('GET', '/platform/google', 'superadmin')).toMatchObject({ mode: 'budget', budgetUsd: 50 })
  await page.getByText('Solo lo gratis', { exact: true }).click()
  await Promise.all([saved(page, /\/platform\/google$/, 'PATCH'), page.getByRole('button', { name: 'Guardar', exact: true }).click()])
  expect(await closeNotice(page)).toContain('solo lo gratis')
  expect((await ok('GET', '/platform/google', 'superadmin')).mode, 'de vuelta a solo lo gratis').toBe('free')
  // Como estaba antes de la prueba
  if (start.mode !== 'free') await ok('PATCH', '/platform/google', 'superadmin', { mode: start.mode, budgetUsd: start.budgetUsd })
  await expectHealthy(page, w)
})
