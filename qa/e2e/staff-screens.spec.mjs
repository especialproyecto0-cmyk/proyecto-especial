import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES, EDIL_ADMIN } from '../lib/env.mjs'
import { menuFor } from '../../frontend-eve/src/utils/navigation.js'
import { ITEM_SLUGS, SUB_SLUGS } from '../../frontend-eve/src/utils/hashRoute.js'
import { enterAs, settle, expectHealthy, resetWatch } from './lib.mjs'

// Admin, Supervisor y Visor (y el admin de una Edil): cada opción de SU menú
// — la misma lista que pinta la app, importada de navigation.js — abre sin
// errores, sin que el servidor rechace nada, sin intentar guardar y sin
// salirse de la pantalla. Las pantallas con pestañas se recorren todas.

// Ids del checklist por pantalla
const TAGS = {
  home: 'ini-cifras',
  notebook: 'lib-abre',
  visorNotebook: 'lib-admin-reuniones',
  organization: 'org-coord',
  search: 'bus-buscar',
  uploads: 'car-export',
  review: 'fot-lista',
  census: 'cen-estado',
  externalCross: 'ext-subir',
  reports: 'inf-catalogo',
  graphs: 'gra-filtros',
  pedagogy: 'ped-lideres',
  calls: 'lla-lista',
  transport: 'tra-coord',
  map: 'map-puestos',
  credentials: 'cre-filtros',
  settings: 'con-ubic',
}

const roles = [
  ...['admin', 'supervisor', 'viewer'].filter((r) => CONFIGURED_ROLES.includes(r)).map((r) => ({ role: r, campaignType: 'concejal' })),
  ...(EDIL_ADMIN ? [{ role: 'edil_admin', menuRole: 'admin', campaignType: 'edil' }] : []),
]

for (const { role, menuRole = role, campaignType } of roles) {
  const items = menuFor(menuRole, { campaignType })
  test.describe(`Pantallas de ${role}`, () => {
    for (const item of items) {
      const subs = SUB_SLUGS[item.id] ? Object.values(SUB_SLUGS[item.id]) : [null]
      test(`[ent-menu] [cel-anchos] [${TAGS[item.id] ?? item.id}] ${role} · ${item.label}`, async ({ page }) => {
        const w = await enterAs(page, role)
        for (const sub of subs) {
          resetWatch(w)
          await page.goto(`/#/${ITEM_SLUGS[item.id]}${sub ? `/${sub}` : ''}`)
          await settle(page, item.id === 'map' ? 1500 : 600)
          await test.step(sub ? `${item.label} › ${sub}` : item.label, () => expectHealthy(page, w))
        }
      })
    }
  })
}

// Cargas: los coordinadores que digitan (en línea, lo de hoy, la foto
// obligatoria) y las fotos de personas. Solo se mira: nada se guarda.
test('[car-enlinea] [car-fotoobl] [car-fotos] [car-fotoscoord] Admin: coordinadores en línea y fotos de personas', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const w = await enterAs(page, 'admin')
  await page.goto('/#/digitadores')
  await settle(page, 800)
  const tab = page.getByRole('tab', { name: 'Coordinadores', exact: true })
  if (await tab.count()) {
    await tab.click()
    await settle(page, 800)
    await expect(page.getByText(/en línea ahora/).first()).toBeVisible()
    await expect(page.getByRole('switch', { name: 'Foto obligatoria para digitar' })).toBeVisible()
    await test.step('Coordinadores', () => expectHealthy(page, w))
  }
  resetWatch(w)
  await page.goto('/#/cargas/fotos')
  await settle(page, 800)
  await expect(page.getByText('Arrastra aquí las fotos o un .zip')).toBeVisible()
  await page.getByRole('tab', { name: 'Puestas por coordinadores' }).click()
  await settle(page, 800)
  await test.step('Fotos de personas', () => expectHealthy(page, w))
})

test('[car-admin-verifica] Admin: verifica él mismo lo de los coordinadores (Digitadores › Verificar)', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const w = await enterAs(page, 'admin')
  // La dirección de antes (Cargas › Digitadores) sigue llevando a Digitadores, que ahora es su propia opción
  await page.goto('/#/cargas/digitadores')
  await settle(page, 800)
  await expect(page.getByRole('navigation').first().getByRole('button', { name: /^Digitadores/ })).toHaveAttribute('aria-current', 'page')
  const tab = page.getByRole('tab', { name: /^Verificar/ })
  test.skip(!(await tab.count()), 'la campaña no tiene coordinadores que digitan')
  await tab.click()
  await settle(page, 1000)
  // O no hay nada, o la lista con «Uno por uno» (sin decidir nada: la QA solo mira)
  await expect(page.getByText(/No hay nada por verificar|^Por verificar ·/i).first()).toBeVisible()
  await test.step('Verificar', () => expectHealthy(page, w))
})

// Hallazgo n.º 27: con varias pestañas del mismo navegador, si en una se entra con otra cuenta, las demás se
// recargan con esa (y lo dicen); si en una se sale, las demás van a la entrada. Ninguna mezcla dos cuentas.
test('[ent-pestanas] Dos pestañas: si en otra se entra con otra cuenta, esta se actualiza; si se sale, va a la entrada', async ({
  page,
}) => {
  test.skip(!CONFIGURED_ROLES.includes('admin') || !CONFIGURED_ROLES.includes('coordinator'), 'sin Admin o Coordinador')
  await enterAs(page, 'coordinator')
  await page.goto('/')
  await settle(page, 800)
  const other = await page.context().newPage()
  await enterAs(other, 'admin')
  await other.goto('/')
  await settle(other, 800)
  await expect(page.getByText('Entraste con otra cuenta en otra pestaña')).toBeVisible({ timeout: 15000 })
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('user')).role), 'la pestaña ahora es la del Admin').toBe('admin')
  await other.evaluate(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
  })
  await expect(page.getByText('Saliste de EVE en otra pestaña.')).toBeVisible({ timeout: 15000 })
  await other.close()
})

// Hallazgo n.º 19: lo que se sube tiene tope (500 MB las cargas; 10 MB el Excel de «Digitar sin internet»).
// Más del tope: la pantalla avisa antes de mandarlo, sin esperar al servidor. Solo mira: no se manda nada.
test('[car-pesado] Admin: un Excel de más de 10 MB en «Digitar sin internet» avisa antes de subir', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const w = await enterAs(page, 'admin')
  await page.goto('/#/digitadores')
  await settle(page, 800)
  const tab = page.getByRole('tab', { name: /^Sin internet/ })
  test.skip(!(await tab.count()), 'la campaña no tiene digitadores de afiliados')
  await tab.click()
  await settle(page, 600)
  let sent = 0
  page.on('request', (r) => {
    if (/\/excel\/check/.test(r.url())) sent++
  })
  await page.getByLabel('Escoger el Excel').setInputFiles({
    name: 'pesado.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.alloc(11 * 1024 * 1024, 0x41),
  })
  await expect(page.getByRole('alert').filter({ hasText: 'El archivo pesa más de 10 MB. Pártelo en varios y súbelos por separado.' })).toBeVisible()
  expect(sent, 'no se manda al servidor').toBe(0)
  await test.step('Sin internet', () => expectHealthy(page, w))
})

// Dónde tiene abierta su sesión: abajo en el menú (en el celular, dentro de ☰). Solo mira la lista.
for (const role of ['admin', 'supervisor', 'viewer']) {
  test(`[ent-sesiones] ${role}: dónde tiene abierta la sesión (abajo en el menú)`, async ({ page }) => {
    test.skip(!CONFIGURED_ROLES.includes(role), `sin usuario ${role}`)
    const w = await enterAs(page, role)
    await page.goto('/')
    await settle(page, 800)
    const menu = page.getByRole('button', { name: 'Abrir menú' })
    if (await menu.isVisible()) await menu.click()
    await page.getByRole('button', { name: /^Abierta (en \d+ equipos|solo en este equipo)/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Dónde tienes tu sesión abierta' })
    await expect(dialog.getByText('Este equipo', { exact: true })).toBeVisible()
    await expect(dialog.getByText('¿No reconoces alguno?')).toBeVisible()
    await dialog.getByRole('button', { name: 'Listo' }).click()
    await expect(dialog).toBeHidden()
    await test.step('Verificar', () => expectHealthy(page, w))
  })
}
