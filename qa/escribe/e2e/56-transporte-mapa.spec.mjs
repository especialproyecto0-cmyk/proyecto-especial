import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, enterWith, expectHealthy, ok, saved } from '../lib.mjs'
import { campaignWithPeople, makePoint, todayCol } from '../transporte.mjs'

// Transporte › Puntos (docs/contexto.md, punto 46), en una campaña nueva solo para esta prueba:
// la dirección del punto con «Cómo llegar», y «Ver en el mapa» con los puntos de la campaña (uno sin
// ubicación sale aparte) y los de la ciudad que no usa, de donde se puede usar uno.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 56
const S = {}

test.beforeAll(async () => {
  Object.assign(S, await campaignWithPeople(F, 'QA MAPA PUNTOS'))
  S.A = await makePoint(F, 1, { lat: 4.6189, lng: -74.1353 })
  S.B = await makePoint(F, 2, { lat: 4.6151, lng: -74.1984 })
  S.free = await makePoint(F, 3, { lat: 4.7411, lng: -74.0838 })
  S.noMap = await makePoint(F, 4)
  await ok('PATCH', '/transport/plan/settings', S.C.admin, { electionDay: todayCol() })
  for (const p of [S.A, S.B, S.noMap]) await ok('POST', `/transport/plan/points/${p.id}`, S.C.admin)
  await ok('PATCH', `/transport/plan/points/${S.A.id}`, S.C.admin, {
    deadline: '06:30',
    managerName: 'Sofía Cárdenas',
    managerPhone: '3105550198',
  })
})

test('[trp-mapa] Puntos: la dirección, «Cómo llegar» y «Ver en el mapa», y usar un punto desde el mapa', async ({ page }) => {
  const { C } = S
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/#/transporte/puntos')
  await settle(page, 800)
  // La dirección a la vista, con «Cómo llegar» a Google Maps
  await expect(page.getByText(S.A.address).filter({ visible: true }).first()).toBeVisible()
  const link = page.getByRole('link', { name: 'Cómo llegar ↗' }).first()
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/)

  // El mapa: los dos ubicados; el que no tiene ubicación sale aparte
  await page.getByRole('button', { name: 'Ver en el mapa' }).click()
  const sheet = page.getByRole('dialog').filter({ hasText: 'Puntos en el mapa' })
  const dots = sheet.locator('.leaflet-container path.leaflet-interactive')
  await expect(dots).toHaveCount(2)
  await expect(sheet.getByText(`Sin ubicación en el mapa: ${S.noMap.name}`)).toBeVisible()

  // Los de la ciudad que no usa: uno se usa desde el mapa
  await sheet.getByLabel('Ver también los puntos de la ciudad que no uso').check()
  await expect.poll(() => dots.count()).toBeGreaterThan(2)
  let found = false
  for (let i = 0, n = await dots.count(); i < n && !found; i++) {
    await dots.nth(i).click({ force: true })
    found = (await sheet.getByText(S.free.name, { exact: true }).count()) > 0
  }
  expect(found, 'el punto libre está en el mapa').toBe(true)
  await expect(sheet.getByText('La campaña no usa este punto.')).toBeVisible()
  await Promise.all([
    saved(page, new RegExp(`/transport/plan/points/${S.free.id}$`)),
    sheet.getByRole('button', { name: 'Usar este punto' }).click(),
  ])
  await expect(sheet.getByRole('button', { name: 'Abrir el punto' })).toBeVisible()
  const overview = await ok('GET', '/transport/plan/overview', C.admin)
  expect(
    overview.points.map((p) => p.pointId),
    'la campaña ya lo usa',
  ).toContain(S.free.id)

  // Abrir el punto: su ficha con la dirección
  await sheet.getByRole('button', { name: 'Abrir el punto' }).click()
  const point = page.getByRole('dialog', { name: S.free.name })
  await expect(point.getByText('Dirección', { exact: true })).toBeVisible()
  await expect(point.getByText(S.free.address).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expectHealthy(page, w)
})

test('[trp-mapa] El día: la dirección de cada punto debajo del nombre', async ({ page }) => {
  const { C } = S
  const w = await enterWith(page, C.admin.token, C.admin.user)
  await page.goto('/#/transporte/el-dia')
  await settle(page, 800)
  await expect(page.getByText('Cómo va cada punto')).toBeVisible()
  await expect(page.getByText(S.A.address).filter({ visible: true }).first()).toBeVisible()
  await expectHealthy(page, w)
})
