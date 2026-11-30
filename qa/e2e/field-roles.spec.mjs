import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES, credentialFor } from '../lib/env.mjs'
import { enterAs, settle, expectHealthy, resetWatch, watch } from './lib.mjs'

// Los paneles de cada rol de campo y el del Super Admin: abren, muestran lo
// suyo, no tienen errores, no intentan guardar nada solo con mirarlos y no se
// salen de la pantalla.

const PANELS = [
  // Lo que ve depende de lo que le habilitó el Admin: Mis Líderes, Digitar, Lo que no entró (con algo o sin nada
  // rechazado), o nada todavía (con «Foto obligatoria para digitar», primero le pide su foto)
  {
    role: 'coordinator',
    tag: 'coo-lideres',
    text: /Líderes a tu cargo|Tus líderes|Todavía no tienes nada habilitado|registros? no entr|Todo lo que has enviado ha entrado|Antes de digitar, pon tu foto/,
  },
  { role: 'leader', tag: 'lid-lista', text: /Fotos subidas|afiliados/i },
  { role: 'reviewer', tag: 'rev-lista', text: /Revisión de Fotos|Revisar fotos/ },
  { role: 'pedagogo', tag: 'pdg-lista', text: /Pedagogía|Líderes/ },
  { role: 'pedagogo_afiliados', tag: 'pda-rondas', text: /Pedagogía de Afiliados|Afiliados/ },
  { role: 'llamador', tag: 'llm-lista', text: /Llamadas/ },
]

for (const p of PANELS) {
  test(`[${p.tag}] panel de ${p.role}`, async ({ page }) => {
    test.skip(!CONFIGURED_ROLES.includes(p.role), `sin usuario ${p.role}`)
    const w = await enterAs(page, p.role)
    await page.goto('/')
    await settle(page, 1000)
    await expect(page.getByText(p.text).first()).toBeVisible()
    await expectHealthy(page, w)
  })
}

test('[coo-afil] el coordinador abre un líder y ve sus afiliados', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('coordinator'), 'sin usuario Coordinador')
  const w = await enterAs(page, 'coordinator')
  await page.goto('/')
  await settle(page, 800)
  // La primera tarjeta de líder que se pueda abrir
  const card = page
    .locator('button, [role="button"]')
    .filter({ hasText: /afiliados/i })
    .first()
  if (await card.count()) {
    await card.click()
    await settle(page, 800)
  }
  await expectHealthy(page, w)
})

test('[coo-foto] [coo-plazo] Digitar: un solo plazo y, si falta, primero la foto', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('coordinator'), 'sin usuario Coordinador')
  const w = await enterAs(page, 'coordinator')
  await page.goto('/#/digitar')
  await settle(page, 1000)
  // El aviso de la cuenta de arriba no se repite junto al de digitar
  await expect(page.getByText(/^Tu acceso (es|vence)/)).toHaveCount(0)
  const gate = page.getByText('Antes de digitar, pon tu foto')
  if (await gate.count()) {
    await expect(page.getByText('Cámara').first()).toBeVisible()
    await expect(page.getByText('Galería').first()).toBeVisible()
  }
  await expectHealthy(page, w)
})

test('[sup-campanas] panel del Super Admin y sus pestañas', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('superadmin'), 'sin usuario Super Admin')
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await expect(page.getByText('Campañas').first()).toBeVisible()
  for (const tab of ['Cruzar', 'Integrar', 'Censo nacional', 'Respaldos', 'Seguridad', 'Campañas']) {
    resetWatch(w)
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click()
    await settle(page, 800)
    if (tab === 'Seguridad') {
      await expect(page.getByText('Verificación en dos pasos')).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Dónde tienes tu sesión abierta' })).toBeVisible()
    }
    await test.step(tab, () => expectHealthy(page, w))
  }
})

// Sin escribir el código (un código no vale dos veces): solo que lo pida
test('[sup-2fa] la contraseña del Super Admin no deja entrar: pide el código de su app', async ({ page }) => {
  test.skip(!CONFIGURED_ROLES.includes('superadmin'), 'sin usuario Super Admin')
  const w = watch(page)
  const cred = credentialFor('superadmin')
  await page.goto('/')
  await page.locator('#login-user').fill(cred.username)
  await page.locator('#login-pass').fill(cred.password)
  await page.locator('button[type=submit]').click()
  await expect(page.getByRole('heading', { name: /Verificación en dos pasos|Protege tu cuenta/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Entrar con otro usuario' }).first().click()
  await expect(page.locator('#login-pass')).toBeVisible()
  await settle(page)
  await expectHealthy(page, w)
})
