import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import {
  RUN,
  cedulaOf,
  enterAs,
  enterWith,
  expectHealthy,
  getOk,
  loginAs,
  makeCoordinator,
  makeLeader,
  ok,
  saved,
  ensureDigitizerQuota,
} from '../lib.mjs'

const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')

// Verificar lo que digitan los coordinadores, como un digitador con «Verificar»: ✓, ⚠ y ✗ (con
// motivo), Deshacer, saltar uno, la Tabla y abrir uno desde ella.

test.describe.configure({ mode: 'serial' })
const shared = {} // lo que car-verificar deja para car-plancoord

test('[car-verificar] Un digitador con «Verificar» decide ✓, ⚠ y ✗, deshace, salta y usa la Tabla', async ({ page }) => {
  // Lo que va a verificar: 5 afiliados que digitó un coordinador nuevo (solo suyo, para que el
  // verificador no vea lo que digitaron las otras pruebas) para su líder
  const c = await makeCoordinator(16, 1)
  const [account] = await ok('POST', '/users/bulk-generate', 'admin', { candidates: [{ personCedula: c.cedula, role: 'coordinator' }] })
  const cLogin = await loginAs(account.username, account.password)
  await ok('PATCH', '/coordinator-access/settings', 'admin', { photoRequired: false })
  const until = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
  await ensureDigitizerQuota()
  const d = await ok('POST', '/digitizers', 'admin', { firstName: 'VERIFICADORA', lastName: `QA ${RUN}`, scope: { verify: true } })
  await ok('PATCH', '/coordinator-access', 'admin', {
    cedulas: [c.cedula],
    set: { digitEnabled: true, digitUntil: until, verifier: d.username, showRejected: true },
  })
  const leader = await makeLeader(16, 2, c.cedula)
  const people = [1, 2, 3, 4, 5].map((n) => ({ cedula: cedulaOf(16, 10 + n), firstName: `PARA VERIFICAR ${n}`, lastName: `QA ${RUN}` }))
  const asCoordinator = (method, path, body) => request(method, path, { token: cLogin.body.access_token, body })
  for (const p of people) {
    const r = await asCoordinator('POST', '/coordinator-digit/affiliates', { leaderCedula: leader.cedula, ...p })
    expect(r.status, JSON.stringify(r.data)?.slice(0, 200)).toBeLessThan(300)
  }

  const login = await loginAs(d.username, d.password)
  expect(login.status).toBeLessThan(300)
  const w = await enterWith(page, login.body.access_token, login.body.user)
  await page.goto('/')
  await settle(page, 800)
  await expect(page.getByText(/Vas en \d+ de \d+/).first()).toBeVisible()
  const record = page.getByRole('article', { name: /^Registro de / })
  const current = async () => (await record.getAttribute('aria-label')).replace('Registro de ', '')
  const decided = []

  // ✓ Correcto
  decided.push(await current())
  await record.getByRole('button', { name: '✓ Correcto' }).click()
  await expect(record).not.toHaveAttribute('aria-label', `Registro de ${decided[0]}`)
  // ⚠ No aparece en ningún sistema
  decided.push(await current())
  await record.getByRole('button', { name: '⚠ No aparece en ningún sistema' }).click()
  await expect(record).not.toHaveAttribute('aria-label', `Registro de ${decided[1]}`)
  // ✗ No entra: pide el motivo (entre ellos, fallecido)
  decided.push(await current())
  await record.getByRole('button', { name: '✗ No entra' }).first().click()
  const reasons = record.getByRole('radiogroup', { name: 'Motivo' })
  for (const r of [
    'Fallecido',
    'Cédula cancelada o suspendida: no puede votar',
    'Policía o militar activo: no vota',
    'Menor de edad',
    'Datos repetidos o inventados',
  ])
    await expect(reasons.getByText(r)).toBeVisible()
  await record.getByRole('button', { name: 'No entra', exact: true }).click()
  await expect(record.getByText('Escoge el motivo')).toBeVisible()
  await reasons.getByText('Fallecido').click()
  await record.getByRole('button', { name: 'No entra', exact: true }).click()
  await expect(record).not.toHaveAttribute('aria-label', `Registro de ${decided[2]}`)
  // Deshacer: el último vuelve a estar por verificar
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(record).toHaveAttribute('aria-label', `Registro de ${decided[2]}`)
  await record.getByRole('button', { name: '✗ No entra' }).first().click()
  await reasons.getByText('Menor de edad').click()
  await record.getByRole('button', { name: 'No entra', exact: true }).click()
  await expect(record).not.toHaveAttribute('aria-label', `Registro de ${decided[2]}`)

  // Saltar uno: queda contado
  const skipped = await current()
  await page.getByRole('button', { name: 'Saltar este ›' }).click()
  await expect(record).not.toHaveAttribute('aria-label', `Registro de ${skipped}`)
  await expect(page.getByText(/1 saltado/).first()).toBeVisible()

  // La Tabla: los filtros y abrir el que se saltó desde ella
  await page.getByRole('tab', { name: 'Tabla' }).click()
  const table = page.getByRole('region', { name: 'Por verificar, en tabla' })
  await expect(table).toBeVisible()
  // Los filtros salen cuando hay algo que filtrar: aquí, el saltado (alertas no hay en estos datos)
  await expect(table.getByRole('button', { name: /^Saltados/ }).first()).toBeVisible()
  await table.getByPlaceholder('Buscar por nombre, cédula o celular').fill(skipped)
  await expect(table.getByText(skipped).first()).toBeVisible()
  await table.getByPlaceholder('Buscar por nombre, cédula o celular').fill('')
  await table
    .getByRole('button', { name: /^Saltados/ })
    .first()
    .click()
  await table.getByText(skipped).first().click()
  await expect(record).toHaveAttribute('aria-label', `Registro de ${skipped}`)
  await record.getByRole('button', { name: '✓ Correcto' }).click()
  await expect(table).toBeVisible()

  // Lo que quedó en el servidor: de los 5, 1 no entra (menor de edad), 1 sigue por verificar y 3 se decidieron
  const drafts = (await asCoordinator('GET', `/coordinator-digit/leaders/${leader.cedula}/drafts`)).data
  const list = drafts.drafts ?? drafts
  const count = (state) => list.filter((x) => (x.state ?? x.status) === state).length
  expect(list.length).toBe(5)
  expect(count('not-in'), 'uno no entra').toBe(1)
  expect(count('to-verify'), 'uno sigue por verificar').toBe(1)
  Object.assign(shared, { leader, people, list })
  await expectHealthy(page, w)
})

test('[car-plancoord] Planillas › De coordinadores: integra lo verificado, baja «No entraron» y revisa «Por verificar después»', async ({
  page,
}) => {
  test.skip(!shared.leader, 'necesita lo que verificó [car-verificar]')
  const { leader, list } = shared
  const stateOf = (state) => list.filter((x) => (x.state ?? x.status) === state)
  const w = await enterAs(page, 'admin')
  await page.goto('/#/cargas/digitadores')
  await settle(page, 800)
  await page.getByRole('tab', { name: /^Planillas/ }).click()
  await page.getByRole('tab', { name: 'De coordinadores' }).click()
  await settle(page)

  // «⬇ No entraron»: el Excel trae al que no entró, con su motivo
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '⬇ No entraron (Excel con el motivo)' }).click(),
  ])
  const stream = await file.createReadStream()
  const bytes = await new Promise((done) => {
    const parts = []
    stream.on('data', (d) => parts.push(d))
    stream.on('end', () => done(Buffer.concat(parts)))
  })
  const book = XLSX.read(bytes)
  const rows = JSON.stringify(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 }))
  const rejected = stateOf('not-in')[0]
  expect(rows).toContain(rejected.cedula)
  expect(rows).toContain('Menor de edad')

  // Integrar lo verificado de la planilla de ese líder
  await page
    .getByRole('checkbox', { name: new RegExp(`^Marcar la planilla de ${leader.firstName}`, 'i') })
    .first()
    .check()
  await page.getByRole('button', { name: /^Integrar \d+$/ }).click()
  const dialog = page.getByRole('dialog', { name: /^Integrar lo verificado/ })
  await expect(dialog).toBeVisible()
  const done = saved(page, /\/digitizers\/sheets\/\d+\/integrate$/)
  await dialog.getByRole('button', { name: /^Integrar \d+$/ }).click()
  expect((await done).status()).toBeLessThan(300)

  // Entra solo lo ✓ y ⚠; lo que no entró y lo sin verificar no
  const affiliates = (await getOk(`/affiliates/by-leader/${leader.cedula}`, 'admin')).map((a) => a.personCedula)
  for (const d of list) {
    const state = d.state ?? d.status
    const inBase = affiliates.includes(d.cedula)
    if (state === 'not-in' || state === 'to-verify') expect(inBase, `${d.cedula} (${state}) no entra`).toBe(false)
    else expect(inBase, `${d.cedula} (${state}) entra`).toBe(true)
  }

  // «Por verificar después»: el ⚠ quedó ahí
  const later = page.getByRole('region', { name: 'Por verificar después' })
  await page.reload()
  await settle(page, 800)
  await page.getByRole('tab', { name: /^Planillas/ }).click()
  await page.getByRole('tab', { name: 'De coordinadores' }).click()
  await expect(later).toBeVisible()
  await later.getByRole('button', { name: 'Ver la lista' }).click()
  await expect(later.getByText(/CC \d+ · líder/).first()).toBeVisible()
  await expectHealthy(page, w)
})
