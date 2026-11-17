import { expect, test } from '@playwright/test'
import { API_URL } from '../../lib/env.mjs'
import { request, session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, enterAs, expectHealthy, ok, saved } from '../lib.mjs'

// Modo discreto (ADR 0011, punto 41 del contexto), en la campaña de la QA (la copia):
// - el Super Admin pone la dirección neutra y prende el modo en la campaña, con un nombre propio;
// - los de fuera (coordinador, líder, revisor, pedagogos, llamador, Supervisor y Visor) no ven «EVE» en ninguna
//   parte de su pantalla, y la pestaña y el ícono son los neutros; al salir, la entrada recuerda el nombre;
// - el Admin sigue viendo EVE y en Configuración le sale el aviso;
// - sin sesión: la entrada pregunta si es la dirección neutra, y el manifiesto con nombre propio.
// Al final queda como estaba. Abre el panel del Super Admin (sus tarjetas muestran los códigos de seguridad): sin
// capturas, ni videos, ni trazas.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const NAME = 'Agenda QA'
const HOST = 'registro-qa.test'
const OUTSIDE = ['coordinator', 'leader', 'reviewer', 'pedagogo', 'pedagogo_afiliados', 'llamador', 'supervisor', 'viewer']
const c = {}

test.beforeAll(async () => {
  const admin = await session('admin')
  c.id = admin.user.campaign.id
  c.name = admin.user.campaign.name
  const list = (await request('GET', '/platform/campaigns', { role: 'superadmin' })).data
  c.before = list.find((x) => x.id === c.id)
  c.beforeHost = (await request('GET', '/platform/neutral-address', { role: 'superadmin' })).data.neutralHost
})

test.afterAll(async () => {
  await ok('PATCH', `/platform/campaigns/${c.id}`, 'superadmin', { discreet: c.before.discreet === true, discreetName: c.before.discreetName })
  await ok('PATCH', '/platform/neutral-address', 'superadmin', { neutralHost: c.beforeHost })
})

// Lo que dice la pantalla, sin el nombre de la campaña (puede traer EVE: es el nombre que le puso el cliente)
const screenText = async (page) => (await page.locator('body').innerText()).split(c.name).join('')

test('[sup-discreto] El Super Admin pone la dirección neutra y prende el modo discreto en la campaña', async ({ page }) => {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  const address = page.getByRole('heading', { name: 'Dirección neutra' }).locator('xpath=..')
  await expect(address).toBeVisible()
  await expect(page.locator('#direccion-neutra')).toBeEnabled()
  await page.locator('#direccion-neutra').fill(`https://${HOST}/`)
  const putHost = saved(page, /\/platform\/neutral-address$/, 'PATCH')
  await address.getByRole('button', { name: 'Guardar la dirección' }).click()
  expect((await putHost).status()).toBe(200)
  await expect(page.locator('#direccion-neutra')).toHaveValue(HOST)

  // En la tarjeta de la campaña: «Modo discreto ▾», prender y poner el nombre
  const card = page.locator('div.bg-white.rounded-lg.shadow').filter({ has: page.getByText(c.name, { exact: true }) }).first()
  await card.getByRole('button', { name: /^Modo discreto ▾$/ }).click()
  const toggle = card.getByRole('switch', { name: `Modo discreto de ${c.name}` })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  const on = saved(page, new RegExp(`/platform/campaigns/${c.id}$`), 'PATCH')
  await toggle.click()
  expect((await on).status()).toBe(200)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(card.getByText('Discreta', { exact: true })).toBeVisible()

  await card.locator(`#discreta-nombre-${c.id}`).fill('EVE Sur')
  const bad = saved(page, new RegExp(`/platform/campaigns/${c.id}$`), 'PATCH')
  await card.getByRole('button', { name: 'Guardar' }).click()
  expect((await bad).status()).toBe(400)
  await expect(card.getByText('El nombre que ve la gente no puede decir EVE')).toBeVisible()

  await card.locator(`#discreta-nombre-${c.id}`).fill(NAME)
  const named = saved(page, new RegExp(`/platform/campaigns/${c.id}$`), 'PATCH')
  await card.getByRole('button', { name: 'Guardar' }).click()
  expect((await named).status()).toBe(200)
  await expect(card.getByText(`La gente de fuera ve «${NAME}». El Admin sí ve EVE.`)).toBeVisible()
  // El nombre con EVE: el servidor lo rechaza a propósito
  await expectHealthy(page, w, { allowRejected: [/^400 PATCH \/platform\/campaigns\/\d+$/] })
})

test('[sup-discreto-gente] Los de fuera no ven «EVE»: pestaña, ícono y pantalla neutros; al salir, la entrada recuerda el nombre', async ({
  browser,
  baseURL,
}) => {
  for (const role of OUTSIDE) {
    if (!(await session(role))) continue
    const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    const w = await enterAs(page, role)
    await page.goto('/')
    // Su sesión es de antes de prenderlo: el «sigo aquí» lo trae sin volver a entrar
    await expect(page, role).toHaveTitle(NAME, { timeout: 20_000 })
    await expect(page.locator('#look-icon'), role).toHaveAttribute('href', '/neutral/favicon.svg')
    await expect(page.locator('#look-app-title'), role).toHaveAttribute('content', NAME)
    await settle(page, 1200)
    expect(await screenText(page), `${role} ve «EVE»`).not.toMatch(/\bEVE\b/)
    expect(w.pageErrors, role).toEqual([])
    await ctx.close()
  }

  // El coordinador sale: la entrada dice el nombre de su campaña, no EVE
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await enterAs(page, 'coordinator')
  await page.goto('/')
  await expect(page).toHaveTitle(NAME, { timeout: 20_000 })
  // Recién abierta, la pantalla se vuelve a armar y un toque en «Salir» se puede perder: se toca hasta
  // que salga la ventana «¿Cerrar sesión?», y ahí se confirma
  const confirmOut = page.getByRole('dialog').getByRole('button', { name: /Salir|Cerrar sesión/ }).first()
  await expect(async () => {
    await page.getByRole('button', { name: /^Salir$/ }).first().click()
    await expect(confirmOut).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
  await confirmOut.click()
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible()
  await expect(page).toHaveTitle(NAME)
  expect(await screenText(page)).not.toMatch(/\bEVE\b/)
  await ctx.close()
})

test('[sup-discreto-admin] El Admin sigue viendo EVE y en Configuración le sale el aviso', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/configuracion')
  const notice = page.getByRole('region', { name: 'Modo discreto' })
  await expect(notice).toBeVisible({ timeout: 20_000 })
  await expect(notice).toContainText(`ven «${NAME}»`)
  await expect(notice).toContainText(HOST)
  await expect(page).toHaveTitle('EVE')
  await expect(page.locator('#look-icon')).toHaveAttribute('href', '/favicon.svg')
  await expectHealthy(page, w)
})

test('[sup-discreto-entrada] Sin sesión: la entrada pregunta si es la dirección neutra, y el manifiesto con nombre propio', async () => {
  expect((await request('GET', `/look?host=${HOST}`)).data).toEqual({ neutral: true })
  expect((await request('GET', `/look?host=www.${HOST}`)).data).toEqual({ neutral: true })
  expect((await request('GET', '/look?host=localhost')).data).toEqual({ neutral: false })

  const res = await fetch(`${API_URL}/look/manifest.webmanifest?name=${encodeURIComponent(NAME)}`, { headers: { Origin: `https://${HOST}` } })
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toMatch(/application\/manifest\+json/)
  expect(res.headers.get('access-control-allow-origin')).toBe(`https://${HOST}`)
  const manifest = await res.json()
  expect(manifest).toMatchObject({ name: NAME, short_name: NAME, start_url: `https://${HOST}/`, scope: `https://${HOST}/` })
  expect(JSON.stringify(manifest)).not.toMatch(/EVE/)
})
