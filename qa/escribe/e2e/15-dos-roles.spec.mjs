import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { enterAs, enterWith, expectHealthy, loginAs, makeCoordinator, ok } from '../lib.mjs'

// Un coordinador que también es líder (está como líder de sí mismo), que la campaña de prueba no tiene:
// pasa al panel de líder y vuelve, su ficha deja editar los dos roles y Fichas para imprimir ofrece
// las partes de su otro rol.

test.describe.configure({ mode: 'serial' })
let person
let creds // la sesión del coordinador que también es líder

test('[coo-rol] Si el coordinador también es líder, pasa al panel de líder y vuelve', async ({ page }) => {
  person = await makeCoordinator(25, 1)
  await ok('POST', '/leaders', 'admin', {
    cedula: person.cedula,
    firstName: person.firstName,
    lastName: person.lastName,
    coordinatorCedula: person.cedula,
  })
  const [generated] = await ok('POST', '/users/bulk-generate', 'admin', {
    candidates: [{ personCedula: person.cedula, role: 'coordinator' }],
  })
  // Lo que el Admin le habilita (sin nada, su panel queda vacío)
  const until = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
  await ok('PATCH', '/coordinator-access', 'admin', {
    cedulas: [person.cedula],
    set: { showLeaders: true, digitEnabled: true, digitUntil: until },
  })
  const login = await loginAs(generated.username, generated.password)
  expect(login.body.user.otherRole, 'el pase sabe que también es líder').toBeTruthy()
  creds = { token: login.body.access_token, user: login.body.user }
  const w = await enterWith(page, creds.token, creds.user)
  await page.goto('/')
  await settle(page, 800)
  // Desde «Mis Líderes» pasa al panel de líder y vuelve
  await page.getByRole('tab', { name: 'Mis Líderes' }).click()
  await settle(page, 800)
  await page
    .getByRole('button', { name: /Cambiar a|Ver como|Pasar a|^Líder$/ })
    .first()
    .click()
  await settle(page, 800)
  await expect(page.getByRole('heading', { name: 'Mis Afiliados' })).toBeVisible()
  await page
    .getByRole('button', { name: /Cambiar a|Ver como|Pasar a|^Coordinador$/ })
    .first()
    .click()
  await settle(page, 800)
  await expect(page.getByRole('tablist', { name: 'Qué ver' })).toBeVisible()
  await expectHealthy(page, w)
})

// Su panel de líder es el de los volantes: sale solo cuando el Admin le prende «Mis Líderes» (lo
// pidió el usuario el 6 nov 2026). Con solo «Digitar» ve solo eso; con «Mis Líderes», «Ver como»
// sale también en «Digitar».
test('[coo-rol] Con solo «Digitar» no pasa a líder; con «Mis Líderes» sí, también desde «Digitar»', async ({ page }) => {
  const verComo = page.getByRole('group', { name: 'Ver como' })
  await ok('PATCH', '/coordinator-access', 'admin', { cedulas: [person.cedula], set: { showLeaders: false } })
  let w = await enterWith(page, creds.token, creds.user)
  await page.goto('/')
  await settle(page, 800)
  await expect(page.getByText('Digitar', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Mis Líderes' }), 'sin «Mis Líderes»').toHaveCount(0)
  await expect(verComo, 'con solo «Digitar» no sale «Ver como»').toHaveCount(0)
  await expectHealthy(page, w)

  await ok('PATCH', '/coordinator-access', 'admin', { cedulas: [person.cedula], set: { showLeaders: true } })
  w = await enterWith(page, creds.token, creds.user)
  await page.goto('/')
  await settle(page, 800)
  await expect(page.getByRole('tab', { name: 'Digitar', selected: true })).toBeVisible()
  await verComo.getByRole('button', { name: /Líder/ }).click()
  await expect(page.getByRole('heading', { name: 'Mis Afiliados' })).toBeVisible()
  await expectHealthy(page, w)
})

test('[fic-editar] [inf-fichas-roles] Su ficha edita los dos roles y Fichas para imprimir ofrece las partes de líder', async ({ page }) => {
  test.skip(!person, 'necesita el coordinador de [coo-rol]')
  const w = await enterAs(page, 'admin')
  await page.goto(`/#/organizacion/coordinadores?ficha=${person.cedula}`)
  await settle(page, 800)
  await expect(page.getByRole('button', { name: 'Editar como Coordinador' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Editar como Líder' })).toBeVisible()
  await page.goto('/#/informes?informe=fichas')
  await settle(page, 800)
  await page.getByRole('button', { name: 'Los coordinadores', exact: true }).click()
  await expect(page.getByText(/^1 de los [\d.]+ también es líder\. En su ficha sale además:$/)).toBeVisible()
  await expect(page.getByLabel('Como líder', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Sus afiliados (la lista)', { exact: true })).toBeVisible()
  await expectHealthy(page, w)
})
