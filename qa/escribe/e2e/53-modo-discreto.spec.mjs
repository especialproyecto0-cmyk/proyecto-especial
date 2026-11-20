import { expect, test } from '@playwright/test'
import { API_URL } from '../../lib/env.mjs'
import { request, session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, enterAs, expectHealthy, ok, saved } from '../lib.mjs'

// Modo discreto de toda la app (ADR 0015, punto 61 del contexto; antes por campaña, ADR 0011), en la copia de la QA:
// - el Super Admin lo prende una sola vez para toda la app, con un nombre propio, y pone la dirección neutra; las
//   campañas ya no tienen interruptor propio; el «Listo» sale un rato y se va;
// - nadie (tampoco el Admin) ve «EVE»: pestaña, ícono y pantalla neutros; al salir, la entrada dice el nombre;
// - el link de siempre en un equipo nuevo, o en uno que ya había visto EVE, sale neutro sin asomar EVE;
// - apagarlo pide confirmar y la gente vuelve a ver EVE; /look y el manifiesto, sin sesión.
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
  c.name = admin.user.campaign.name
  c.before = (await request('GET', '/platform/discreet-mode', { role: 'superadmin' })).data
})

test.afterAll(async () => {
  await ok('PATCH', '/platform/discreet-mode', 'superadmin', { discreet: c.before.discreet === true, discreetName: c.before.discreetName })
  await ok('PATCH', '/platform/neutral-address', 'superadmin', { neutralHost: c.before.neutralHost })
})

// Lo que dice la pantalla, sin el nombre de la campaña (puede traer EVE: es el nombre que le puso el cliente)
const screenText = async (page) => (await page.locator('body').innerText()).split(c.name).join('')

// Anota cada título que tuvo la pestaña desde que abre, para ver que EVE nunca se asomó
const recordTitles = (page) =>
  page.addInitScript(() => {
    window.__titles = []
    const note = () => window.__titles.push(document.title)
    document.addEventListener('DOMContentLoaded', () => {
      note()
      new MutationObserver(note).observe(document.querySelector('title'), { childList: true, characterData: true, subtree: true })
    })
  })

test('[sup-discreto] El Super Admin lo prende una vez para toda la app, con el nombre y la dirección neutra', async ({ page }) => {
  await ok('PATCH', '/platform/discreet-mode', 'superadmin', { discreet: false, discreetName: null })
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  const card = page.getByRole('region', { name: 'Modo discreto en toda la app' })
  await expect(card).toBeVisible()
  // Las campañas ya no tienen su propio interruptor
  await expect(page.getByRole('button', { name: /^Modo discreto ▾$/ })).toHaveCount(0)

  // La dirección neutra
  const address = page.getByRole('heading', { name: 'Dirección neutra' }).locator('xpath=..')
  await expect(page.locator('#direccion-neutra')).toBeEnabled()
  await page.locator('#direccion-neutra').fill(`https://${HOST}/`)
  const putHost = saved(page, /\/platform\/neutral-address$/, 'PATCH')
  await address.getByRole('button', { name: 'Guardar la dirección' }).click()
  expect((await putHost).status()).toBe(200)
  await expect(page.locator('#direccion-neutra')).toHaveValue(HOST)

  // El nombre: con EVE no; el propio sí
  await page.locator('#discreto-nombre').fill('EVE Sur')
  const bad = saved(page, /\/platform\/discreet-mode$/, 'PATCH')
  await card.getByRole('button', { name: 'Guardar el nombre' }).click()
  expect((await bad).status()).toBe(400)
  await expect(card.getByText('El nombre que ve la gente no puede decir EVE')).toBeVisible()
  await page.locator('#discreto-nombre').fill(NAME)
  const named = saved(page, /\/platform\/discreet-mode$/, 'PATCH')
  await card.getByRole('button', { name: 'Guardar el nombre' }).click()
  expect((await named).status()).toBe(200)

  // Prenderlo pide confirmar; el «Listo» sale y se va solo
  const toggle = card.getByRole('switch', { name: 'Modo discreto en toda la app' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('¿Prender el modo discreto en toda la app?')
  await expect(dialog).toContainText(`«${NAME}»`)
  const on = saved(page, /\/platform\/discreet-mode$/, 'PATCH')
  await dialog.getByRole('button', { name: 'Prender en toda la app' }).click()
  expect((await on).status()).toBe(200)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(card.getByText('Prendido', { exact: true })).toBeVisible()
  const done = card.getByRole('status')
  await expect(done).toHaveText('✓ Listo: quedó prendido en toda la app.')
  await expect(done).toBeHidden({ timeout: 12_000 })
  // El Super Admin sigue viendo EVE en su panel
  await expect(page).toHaveTitle('EVE')
  // El nombre con EVE: el servidor lo rechaza a propósito
  await expectHealthy(page, w, { allowRejected: [/^400 PATCH \/platform\/discreet-mode$/] })
})

test('[sup-discreto-gente] Nadie de la campaña ve «EVE»: pestaña, ícono y pantalla neutros; al salir, la entrada dice el nombre', async ({
  browser,
  baseURL,
}) => {
  for (const role of OUTSIDE) {
    if (!(await session(role))) continue
    const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    const w = await enterAs(page, role)
    await page.goto('/')
    // Su sesión es de antes de prenderlo: lo sabe al abrir, sin volver a entrar
    await expect(page, role).toHaveTitle(NAME, { timeout: 20_000 })
    await expect(page.locator('#look-icon'), role).toHaveAttribute('href', '/neutral/favicon.svg')
    await expect(page.locator('#look-app-title'), role).toHaveAttribute('content', NAME)
    await settle(page, 1200)
    expect(await screenText(page), `${role} ve «EVE»`).not.toMatch(/\bEVE\b/)
    expect(w.pageErrors, role).toEqual([])
    await ctx.close()
  }

  // El coordinador sale: la entrada dice el nombre, no EVE
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await enterAs(page, 'coordinator')
  await page.goto('/')
  await expect(page).toHaveTitle(NAME, { timeout: 20_000 })
  // Un solo toque, aunque la pantalla recién abierta se esté armando (punto 54: antes se perdía)
  await page.getByRole('button', { name: /^Salir$/ }).first().click()
  const confirmOut = page.getByRole('dialog').getByRole('button', { name: /Salir|Cerrar sesión/ }).first()
  await expect(confirmOut).toBeVisible()
  await confirmOut.click()
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible()
  await expect(page).toHaveTitle(NAME)
  expect(await screenText(page)).not.toMatch(/\bEVE\b/)
  await ctx.close()
})

test('[sup-discreto-admin] El Admin también lo ve neutro y en Configuración le sale el aviso', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/configuracion')
  const notice = page.getByRole('region', { name: 'Modo discreto' })
  await expect(notice).toBeVisible({ timeout: 20_000 })
  await expect(notice).toContainText('Toda la app está en modo discreto')
  await expect(notice).toContainText(`ven «${NAME}»`)
  await expect(notice).toContainText(HOST)
  await expect(page).toHaveTitle(NAME)
  await expect(page.locator('#look-icon')).toHaveAttribute('href', '/neutral/favicon.svg')
  for (const path of ['/#/configuracion', '/']) {
    await page.goto(path)
    await settle(page, 1200)
    expect(await screenText(page), `el Admin ve «EVE» en ${path}`).not.toMatch(/\bEVE\b/)
  }
  await expectHealthy(page, w)
})

test('[sup-discreto-link] El link de siempre: neutro desde el primer instante, en un equipo nuevo y en uno que ya había visto EVE', async ({
  browser,
  baseURL,
}) => {
  // Un equipo donde nunca ha entrado nadie
  const fresh = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  const page = await fresh.newPage()
  await recordTitles(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible({ timeout: 20_000 })
  await expect(page).toHaveTitle(NAME)
  expect(await screenText(page)).not.toMatch(/\bEVE\b/)
  expect(await page.evaluate(() => window.__titles)).not.toContain('EVE')
  await fresh.close()

  // Un equipo que ya había visto EVE (antes de prenderlo): tampoco se asoma
  const seen = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } })
  await seen.addInitScript(() => {
    if (sessionStorage.getItem('qa-seen')) return
    sessionStorage.setItem('qa-seen', '1')
    localStorage.setItem('look.global', JSON.stringify({ discreet: false, name: null }))
    localStorage.setItem('look.host', JSON.stringify({ host: location.hostname, neutral: false }))
    localStorage.setItem(
      'look.painted',
      JSON.stringify({ title: 'EVE', icon: '/favicon.svg', touch: '/apple-touch-icon.png', manifest: '/manifest.webmanifest', appTitle: 'EVE' }),
    )
  })
  const again = await seen.newPage()
  await recordTitles(again)
  await again.goto('/')
  await expect(again.getByRole('heading', { name: NAME })).toBeVisible({ timeout: 20_000 })
  await expect(again).toHaveTitle(NAME)
  expect(await again.evaluate(() => window.__titles)).not.toContain('EVE')
  await expect(again.getByRole('heading', { name: 'EVE' })).toHaveCount(0)
  await seen.close()
})

test('[sup-discreto-apagar] Apagarlo pide confirmar y la gente vuelve a ver EVE; /look y el manifiesto, sin sesión', async ({
  page,
  browser,
  baseURL,
}) => {
  // Sin sesión, con el modo prendido: neutra desde cualquier dirección, con el nombre
  expect((await request('GET', '/look?host=localhost')).data).toEqual({ neutral: true, discreet: true, name: NAME })

  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  const card = page.getByRole('region', { name: 'Modo discreto en toda la app' })
  const toggle = card.getByRole('switch', { name: 'Modo discreto en toda la app' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('¿Apagar el modo discreto?')
  const off = saved(page, /\/platform\/discreet-mode$/, 'PATCH')
  await dialog.getByRole('button', { name: 'Apagar', exact: true }).click()
  expect((await off).status()).toBe(200)
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(card.getByRole('status')).toHaveText('✓ Listo: quedó apagado. La gente vuelve a ver EVE.')
  await expectHealthy(page, w)

  // Apagado: la entrada en la dirección de siempre dice EVE; la neutra sigue neutra, sin nombre
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  const entry = await ctx.newPage()
  await entry.goto('/')
  await expect(entry.getByRole('heading', { name: 'EVE' })).toBeVisible({ timeout: 20_000 })
  await expect(entry).toHaveTitle('EVE')
  await ctx.close()
  expect((await request('GET', `/look?host=${HOST}`)).data).toEqual({ neutral: true, discreet: false, name: null })
  expect((await request('GET', `/look?host=www.${HOST}`)).data).toEqual({ neutral: true, discreet: false, name: null })
  expect((await request('GET', '/look?host=localhost')).data).toEqual({ neutral: false, discreet: false, name: null })

  const res = await fetch(`${API_URL}/look/manifest.webmanifest?name=${encodeURIComponent(NAME)}`, { headers: { Origin: `https://${HOST}` } })
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toMatch(/application\/manifest\+json/)
  expect(res.headers.get('access-control-allow-origin')).toBe(`https://${HOST}`)
  const manifest = await res.json()
  expect(manifest).toMatchObject({ name: NAME, short_name: NAME, start_url: `https://${HOST}/`, scope: `https://${HOST}/` })
  expect(JSON.stringify(manifest)).not.toMatch(/EVE/)
})
