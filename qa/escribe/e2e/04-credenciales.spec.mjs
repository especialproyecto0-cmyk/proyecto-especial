import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { request, session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, enterAs, expectHealthy, fullName, getOk, loginAs, makeCoordinator, makeLeader, ok, ensureDigitizerQuota } from '../lib.mjs'

// Credenciales: generar las de coordinadores y líderes, crear cuentas de staff (y que cada una entre
// con su rol) y la carga masiva de staff por Excel. Las contraseñas que salen en pantalla se usan
// solo aquí, para entrar; nunca se escriben en el reporte.

const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')

// La tabla amarilla de «Guarda esto ahora»: [{ name, role, username, password }]
async function generatedRows(page) {
  const rows = page.locator('div.bg-yellow-50 table tbody tr')
  await expect(rows.first()).toBeVisible({ timeout: 30_000 })
  return rows.evaluateAll((trs) =>
    trs.map((tr) => {
      const [name, role, username, password] = [...tr.querySelectorAll('td')].map((td) => td.textContent.trim())
      return { name, role, username, password }
    }),
  )
}

// La tarjeta de «Coordinadores sin credenciales» o «Líderes sin credenciales» (cada una con su buscador)
const candidates = (page, title) => page.locator('div.bg-white', { has: page.getByText(title) }).last()

// Entra con la cuenta nueva y revisa su rol; un rol que no es Admin no puede crear grupos
async function expectAccount(row, role) {
  expect(row.username, `${row.name}: usuario`).not.toBe('—')
  const r = await loginAs(row.username, row.password)
  expect(r.status, `${row.name} entra`).toBeLessThan(300)
  expect(r.body.user.role, `${row.name}: rol`).toBe(role)
  if (role !== 'admin') {
    const denied = await request('POST', '/groups', { token: r.body.access_token, body: { code: 'NO', name: 'NO' } })
    expect(denied.status, `${row.name} no puede lo del Admin`).toBe(403)
  }
}

test('[cre-generar] Genera credenciales de coordinadores y líderes', async ({ page }) => {
  const coordinator = await makeCoordinator(14, 1)
  const leader = await makeLeader(14, 2, coordinator.cedula)
  const w = await enterAs(page, 'admin')
  await page.goto('/#/credenciales')
  await settle(page)
  await page.getByLabel(new RegExp(`${fullName(coordinator)}.*CC ${coordinator.cedula}`, 'i')).check()
  await candidates(page, 'Líderes sin credenciales').getByPlaceholder('Buscar por nombre o cédula...').fill(leader.cedula)
  await page.getByLabel(new RegExp(`${fullName(leader)}.*CC ${leader.cedula}`, 'i')).check()
  await page.getByRole('button', { name: 'Generar credenciales (2 seleccionados)' }).click()
  const rows = await generatedRows(page)
  expect(rows.map((r) => r.name).sort()).toEqual([fullName(coordinator), fullName(leader)].sort())
  await expectAccount(
    rows.find((r) => r.name === fullName(coordinator)),
    'coordinator',
  )
  await expectAccount(
    rows.find((r) => r.name === fullName(leader)),
    'leader',
  )
  // Ya no salen entre los que no tienen credenciales
  await expect(page.getByLabel(new RegExp(`CC ${coordinator.cedula}`))).toBeHidden()
  await expectHealthy(page, w)
})

test('[cre-buscar-coord] [ent-palabras] «Coordinadores sin credenciales» busca palabra por palabra y genera a todos los marcados', async ({
  page,
}) => {
  // Un coordinador con dos nombres y tildes: se busca con el apellido y el primer nombre, al revés y sin tildes
  const coordinator = await makeCoordinator(14, 3, { firstName: 'ÁNGELA PATRICIA', lastName: `RÓBLES ${RUN}` })
  const w = await enterAs(page, 'admin')
  await page.goto('/#/credenciales')
  await settle(page)
  const card = candidates(page, 'Coordinadores sin credenciales')
  const search = card.getByPlaceholder('Buscar por nombre o cédula...')
  await search.fill(`robles ${RUN} angela`)
  await expect(card.getByLabel(new RegExp(`CC ${coordinator.cedula}`))).toBeVisible()
  await expect(card.getByText(/^Coordinadores sin credenciales \(1\)/)).toBeVisible()
  await card.getByLabel(new RegExp(`CC ${coordinator.cedula}`)).check()
  // Con otra búsqueda ya no se ve, pero sigue marcado y se genera igual
  await search.fill('zzqxw')
  await expect(card.getByText('Nadie con «zzqxw»')).toBeVisible()
  await page.getByRole('button', { name: 'Generar credenciales (1 seleccionados)' }).click()
  const rows = await generatedRows(page)
  expect(rows.map((r) => r.name)).toEqual([fullName(coordinator)])
  await expectAccount(rows[0], 'coordinator')
  await expectHealthy(page, w)
})

test('[cre-staff] Crea un Supervisor, un Revisor, un Pedagogo de líderes, uno de afiliados y un Llamador', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/credenciales')
  await settle(page)
  for (const role of ['supervisor', 'reviewer', 'pedagogo', 'pedagogo_afiliados', 'llamador']) {
    await page.locator('#staff-role').selectOption(role)
    await page.locator('#staff-first').fill(`STAFF ${role.toUpperCase().replace('_', ' ')}`)
    await page.locator('#staff-last').fill(`QA ${RUN}`)
    await page.locator('button[type=submit]', { hasText: /^Crear .+ y generar credenciales$/ }).click()
    await expect(page.locator('div.bg-yellow-50 table tbody tr td').first()).toHaveText(
      `STAFF ${role.toUpperCase().replace('_', ' ')} QA ${RUN}`,
    )
    const [row] = await generatedRows(page)
    await expectAccount(row, role)
  }
  await expectHealthy(page, w)
})

test('[cre-masiva] Carga masiva de staff por Excel (NOMBRES, APELLIDOS)', async ({ page }) => {
  const w = await enterAs(page, 'admin')
  await page.goto('/#/credenciales')
  await settle(page)
  const people = [1, 2, 3].map((n) => ({ NOMBRES: `LLAMADOR MASIVO ${n}`, APELLIDOS: `QA ${RUN}` }))
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(people), 'Hoja1')
  const c = page.locator('div.bg-white.rounded-lg.shadow').filter({ has: page.getByText('Carga masiva de staff', { exact: true }) })
  await c.locator('label:text-is("Rol") + select').selectOption('llamador')
  await c.locator('input[type=file]').setInputFiles({
    name: 'staff.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }),
  })
  await expect(c.getByText('✓ staff.xlsx — 3 personas detectadas')).toBeVisible()
  await c.getByRole('button', { name: 'Crear 3 cuentas y generar credenciales' }).click()
  const rows = await generatedRows(page)
  expect(rows.map((r) => r.name).sort()).toEqual(people.map((p) => `${p.NOMBRES} ${p.APELLIDOS}`).sort())
  for (const row of rows) await expectAccount(row, 'llamador')
  await expectHealthy(page, w)
})

test('[cre-filtros] Filtra por rol (también ayudantes y digitadores) y por coordinador', async ({ page }) => {
  const coordinator = (await session('coordinator')).user.personCedula
  await ok('POST', '/coordinator-helpers', 'admin', { coordinator, name: 'Filtro Prueba' })
  await ensureDigitizerQuota()
  await ok('POST', '/digitizers', 'admin', { firstName: 'DIGITADOR', lastName: `FILTRO ${RUN}`, scope: { affiliates: true } })
  const users = await getOk('/users', 'admin')
  const all = users.users ?? users
  const coordName = (await getOk(`/lookup/person/${coordinator}`, 'admin')).person
  const w = await enterAs(page, 'admin')
  await page.goto('/#/credenciales')
  await settle(page, 800)
  const role = page.locator('select').filter({ has: page.locator('option', { hasText: 'Todos los roles' }) })
  const shown = async () => Number((await page.getByText(/^Mostrando [\d.]+ de [\d.]+/).innerText()).match(/\d[\d.]*/)[0].replace(/\./g, ''))
  const tableRows = page.locator('table').last().locator('tbody tr')

  // Ayudantes: cada uno dice de qué coordinador es
  await role.selectOption('ayudante')
  await expect.poll(shown).toBe(all.filter((u) => u.role === 'ayudante').length)
  for (const row of await tableRows.all()) await expect(row.getByText(/^de /)).toBeVisible()
  await expect(page.getByText(`de ${coordName.firstName} ${coordName.lastName}`, { exact: false }).first()).toBeVisible()

  // Digitadores
  await role.selectOption('digitador')
  await expect.poll(shown).toBe(all.filter((u) => u.role === 'digitador').length)
  await expect(tableRows.filter({ hasText: `FILTRO ${RUN}` })).toHaveCount(1)

  // Líderes de un coordinador
  await role.selectOption('leader')
  const byCoordinator = page
    .locator('select')
    .filter({ has: page.locator('option', { hasText: 'Todos los coordinadores' }) })
    .first()
  await byCoordinator.selectOption(coordinator)
  const leadersOf = new Set((await getOk(`/leaders/by-coordinator/${coordinator}`, 'admin')).map((l) => l.personCedula))
  await expect.poll(shown).toBe(all.filter((u) => u.role === 'leader' && leadersOf.has(u.personCedula)).length)
  await expectHealthy(page, w)
})

// Dos que generan credenciales al mismo tiempo, para dos personas con el mismo nombre: antes los dos elegían el mismo
// usuario y uno recibía un error; ahora el usuario se elige justo antes de guardar y, si choca, otra vez.
test('[cre-a-la-vez] Dos «Generar credenciales» a la vez, para dos líderes con el mismo nombre: salen los dos', async () => {
  const coordinator = await makeCoordinator(14, 90)
  const same = { firstName: 'GEMELO', lastName: `IGUAL ${RUN}` }
  const leaders = [await makeLeader(14, 91, coordinator.cedula, same), await makeLeader(14, 92, coordinator.cedula, same)]
  const admin = (await session('admin')).token
  const generate = (leader) =>
    request('POST', '/users/bulk-generate', { token: admin, body: { candidates: [{ personCedula: leader.cedula, role: 'leader' }] } })
  const results = await Promise.all(leaders.map(generate))
  for (const r of results) {
    expect(r.status, 'cada uno guarda sin error').toBeLessThan(300)
    expect(r.data[0]).toMatchObject({ success: true })
  }
  expect(results[0].data[0].username, 'cada uno con su usuario').not.toBe(results[1].data[0].username)
})
