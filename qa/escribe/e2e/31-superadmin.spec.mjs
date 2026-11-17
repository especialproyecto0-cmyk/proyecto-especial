import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import { PRIVATE, RUN, enterAs, expectHealthy, getOk, loginAs, saved } from '../lib.mjs'

// Super Admin › Campañas: crear una Concejal y una Edil, suspender y reactivar, editar (nombre, tipo y
// contraseña del responsable), cambiar el código de seguridad y eliminar. Todo con campañas que crea
// la prueba en la copia. Esta pantalla muestra los códigos de las campañas: sin capturas ni trazas
// (PRIVATE), y los códigos nunca van dentro de un expect (si falla, no salen en el reporte).

test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const created = {} // concejal y edil: { name, username, password, id }

async function openPlatform(page) {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  await expect(page.getByRole('heading', { name: 'Campañas', level: 1 })).toBeVisible()
  return w
}
// La tarjeta de una campaña, por su nombre
const campaignCard = (page, name) =>
  page.locator('div.bg-white.rounded-lg.shadow').filter({ has: page.locator('p.font-medium', { hasText: new RegExp(`^${name}$`) }) })
const campaignByName = async (name) => (await getOk('/platform/campaigns', 'superadmin')).find((c) => c.name === name)
// Lo que dice una caja verde de credenciales («Usuario: …», «Contraseña: …»)
const shown = async (box, label) => (await box.locator('p', { hasText: label }).locator('span').innerText()).trim()

test('[sup-crear] Crea una campaña Concejal y otra Edil: la contraseña del responsable sale una sola vez', async ({ page }) => {
  const w = await openPlatform(page)
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Crear campaña' }) })
  for (const [type, label] of [
    ['concejal', 'Concejal'],
    ['edil', 'Edil'],
  ]) {
    const name = `QA SA ${label.toUpperCase()} ${RUN}`
    await form.getByPlaceholder('Ej. Edil Carlos Ruiz').fill(name)
    await form.locator('select').selectOption(type)
    await form.locator('input[type=text]').nth(1).fill('RESPONSABLE')
    await form.locator('input[type=text]').nth(2).fill(`${label.toUpperCase()} ${RUN}`)
    // La verificación en dos pasos del Admin sale prendida (punto 48); aquí se apaga para que el
    // responsable entre solo con la contraseña (la prueba de esa verificación es 59-dos-pasos-admin)
    const twoStep = form.getByRole('switch', { name: 'Verificación en dos pasos del Admin', exact: true })
    await expect(twoStep, 'prendida al crear').toHaveAttribute('aria-checked', 'true')
    await twoStep.click()
    await expect(twoStep).toHaveAttribute('aria-checked', 'false')
    const done = saved(page, /\/platform\/campaigns$/)
    await form.getByRole('button', { name: 'Crear campaña' }).click()
    expect((await done).status()).toBeLessThan(300)

    // Las credenciales del responsable, una vez; con ellas entra como Admin de su campaña
    const box = page.locator('div.bg-green-50').filter({ hasText: `Campaña «${name}» creada` })
    await expect(box).toBeVisible()
    await expect(box.getByText('Cópialas ahora: la contraseña no se vuelve a mostrar.', { exact: false })).toBeVisible()
    const username = await shown(box, 'Usuario:')
    const password = await shown(box, 'Contraseña:')
    const login = await loginAs(username, password)
    expect(login.status, `el responsable de ${name} entra`).toBeLessThan(300)
    expect(login.body.user.role).toBe('admin')
    const settings = await request('GET', '/system/settings', { token: login.body.access_token })
    expect(settings.data.campaignType, 'el tipo de su campaña').toBe(type)

    // Su tarjeta: tipo, responsable y activa
    const card = campaignCard(page, name)
    await expect(card.getByText(label, { exact: true })).toBeVisible()
    await expect(card.getByText(new RegExp(`Responsable: .* · usuario ${username}`))).toBeVisible()
    await expect(card.getByText('Suspendida')).toHaveCount(0)
    created[type] = { name, username, password, id: (await campaignByName(name)).id }
  }

  // Al volver a la pantalla, la contraseña ya no sale
  await page.reload()
  await settle(page, 800)
  await expect(page.getByText(/Credenciales del responsable/)).toHaveCount(0)
  for (const c of Object.values(created)) await expect(campaignCard(page, c.name)).toBeVisible()
  await expectHealthy(page, w)
})

test('[sup-suspender] Suspende y reactiva: suspendida no deja entrar (ni sigue el que ya estaba adentro)', async ({ page }) => {
  test.skip(!created.concejal, 'necesita la campaña de [sup-crear]')
  const c = created.concejal
  const inside = await loginAs(c.username, c.password)
  const w = await openPlatform(page)
  const card = campaignCard(page, c.name)

  await card.getByRole('button', { name: 'Suspender', exact: true }).click()
  const ask = page.getByRole('dialog', { name: `¿Suspender «${c.name}»?` })
  await expect(ask.getByText(/Nadie de esa campaña podrá entrar/)).toBeVisible()
  await ask.getByRole('button', { name: 'Suspender', exact: true }).click()
  await expect(card.getByText('Suspendida', { exact: true })).toBeVisible()
  expect((await loginAs(c.username, c.password)).status, 'suspendida: no entra').toBeGreaterThanOrEqual(400)
  const next = await request('GET', '/groups', { token: inside.body.access_token })
  expect(next.status, 'el que ya estaba adentro sale en su próxima acción').toBe(401)

  await card.getByRole('button', { name: 'Reactivar', exact: true }).click()
  await page
    .getByRole('dialog', { name: `¿Reactivar «${c.name}»?` })
    .getByRole('button', { name: 'Reactivar', exact: true })
    .click()
  await expect(card.getByText('Suspendida', { exact: true })).toHaveCount(0)
  expect((await loginAs(c.username, c.password)).status, 'reactivada: entra otra vez').toBeLessThan(300)
  await expectHealthy(page, w)
})

test('[sup-editar] Edita el nombre y el tipo, y da contraseña nueva al responsable: entra con la nueva', async ({ page }) => {
  test.skip(!created.concejal, 'necesita la campaña de [sup-crear]')
  const c = created.concejal
  const w = await openPlatform(page)
  let card = campaignCard(page, c.name)

  // Nombre y tipo (pasar a Edil pregunta antes; luego vuelve a Concejal)
  const renamed = `${c.name} EDITADA`
  await card.getByRole('button', { name: 'Editar', exact: true }).click()
  await page.getByLabel('Nombre de la campaña', { exact: true }).fill(renamed)
  await page.getByLabel('Tipo', { exact: true }).selectOption('edil')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  const ask = page.getByRole('dialog', { name: `¿Pasar «${c.name}» a Edil?` })
  await expect(ask.getByText(/Dejará de ver fotos, credenciales, pedagogía/)).toBeVisible()
  await ask.getByRole('button', { name: 'Cambiar', exact: true }).click()
  c.name = renamed
  card = campaignCard(page, c.name)
  await expect(card.getByText('Edil', { exact: true })).toBeVisible()
  expect((await campaignByName(renamed))?.type, 'quedó Edil').toBe('edil')
  await card.getByRole('button', { name: 'Editar', exact: true }).click()
  await page.getByLabel('Tipo', { exact: true }).selectOption('concejal')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await page
    .getByRole('dialog', { name: `¿Pasar «${c.name}» a Concejal?` })
    .getByRole('button', { name: 'Cambiar', exact: true })
    .click()
  await expect(card.getByText('Concejal', { exact: true })).toBeVisible()

  // Contraseña nueva del responsable: sale una vez; la de antes deja de servir
  await card.getByRole('button', { name: 'Nueva contraseña', exact: true }).click()
  await page
    .getByRole('dialog', { name: `¿Contraseña nueva para el responsable de «${c.name}»?` })
    .getByRole('button', { name: 'Generar', exact: true })
    .click()
  const box = card.locator('div.bg-green-50').filter({ hasText: 'Contraseña nueva del responsable:' })
  await expect(box).toBeVisible()
  const password = await shown(box, 'Contraseña:')
  expect(await shown(box, 'Usuario:')).toBe(c.username)
  expect((await loginAs(c.username, c.password)).status, 'la contraseña de antes ya no sirve').toBe(401)
  expect((await loginAs(c.username, password)).status, 'entra con la nueva').toBeLessThan(300)
  c.password = password
  await expectHealthy(page, w)
})

test('[sup-codigo] Cambia el código de seguridad: los borrados de esa campaña piden el nuevo', async ({ page }) => {
  test.skip(!created.concejal, 'necesita la campaña de [sup-crear]')
  const c = created.concejal
  const before = (await campaignByName(c.name)).securityCode
  const fresh = `QA${String(Date.now()).slice(-6)}`
  const w = await openPlatform(page)
  const card = campaignCard(page, c.name)
  await card.getByRole('button', { name: 'Cambiar', exact: true }).click()
  const input = card.getByLabel('Código de seguridad nuevo')
  await input.fill('ab1')
  await expect(card.getByRole('button', { name: 'Guardar', exact: true }), 'con menos de 4 no deja guardar').toBeDisabled()
  await input.fill(fresh)
  const done = saved(page, new RegExp(`/platform/campaigns/${c.id}$`), 'PATCH')
  await card.getByRole('button', { name: 'Guardar', exact: true }).click()
  expect((await done).status()).toBeLessThan(300)
  await expect(input).toBeHidden()
  expect((await campaignByName(c.name)).securityCode === fresh, 'quedó el código nuevo').toBe(true)

  // El Admin de esa campaña: con el de antes no borra; con el nuevo sí
  const admin = (await loginAs(c.username, c.password)).body.access_token
  const wipe = (specialCode) => request('DELETE', '/system/wipe-all', { token: admin, body: { specialCode } })
  expect((await wipe(before)).status, 'con el código de antes no borra').toBe(400)
  expect((await wipe(fresh)).status, 'con el nuevo sí').toBeLessThan(300)
  await expectHealthy(page, w)
})

test('[sup-eliminar] Elimina una campaña: activa no se puede; suspendida, escribiendo su nombre, y queda un respaldo', async ({ page }) => {
  test.skip(!created.edil, 'necesita la campaña Edil de [sup-crear]')
  const c = created.edil
  // El servidor tampoco deja eliminar una activa
  const r = await request('DELETE', `/platform/campaigns/${c.id}`, { role: 'superadmin', body: { confirmName: c.name } })
  expect(r.status, 'activa: no se elimina').toBe(400)

  const w = await openPlatform(page)
  const card = campaignCard(page, c.name)
  await card.getByRole('button', { name: 'Eliminar', exact: true }).click()
  await expect(card.getByText(/Primero suspéndela \(botón «Suspender»\)/)).toBeVisible()
  await card.getByRole('button', { name: 'Suspender', exact: true }).click()
  await page
    .getByRole('dialog', { name: `¿Suspender «${c.name}»?` })
    .getByRole('button', { name: 'Suspender', exact: true })
    .click()

  // Suspendida: pide escribir su nombre
  const danger = card.locator('div.bg-red-50')
  await expect(danger.getByText(`Eliminar «${c.name}»`)).toBeVisible()
  const confirmName = danger.getByLabel('Nombre de la campaña para confirmar')
  const remove = danger.getByRole('button', { name: 'Eliminar', exact: true })
  await confirmName.fill(c.name.slice(0, -1))
  await expect(remove, 'con el nombre incompleto no deja').toBeDisabled()
  await confirmName.fill(c.name)
  const done = saved(page, new RegExp(`/platform/campaigns/${c.id}$`), 'DELETE')
  await remove.click()
  expect((await done).status()).toBeLessThan(300)
  await expect(campaignCard(page, c.name)).toHaveCount(0)

  // Ya no existe, su responsable no entra y hay un respaldo de antes de eliminarla
  expect(await campaignByName(c.name), 'ya no está en la lista').toBeUndefined()
  expect((await loginAs(c.username, c.password)).status, 'su responsable ya no entra').toBeGreaterThanOrEqual(400)
  const { backups } = await getOk('/platform/backups', 'superadmin')
  expect(
    backups.some((b) => b.reason === `Eliminar la campaña "${c.name}"`),
    'el respaldo de antes de eliminarla',
  ).toBe(true)
  await expectHealthy(page, w)
})
