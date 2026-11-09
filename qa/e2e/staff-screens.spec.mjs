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
