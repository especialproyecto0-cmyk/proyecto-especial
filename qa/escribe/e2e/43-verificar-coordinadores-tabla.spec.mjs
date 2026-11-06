import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { RUN, cedulaOf, enterWith, expectHealthy, loginAs, makeCoordinator, makeLeader, ok, ensureDigitizerQuota, shot } from '../lib.mjs'

// Verificar lo que digitan los coordinadores › «Tabla», la misma de verificar otra campaña: en el celular, tarjetas con
// ✓ ⚠ ✗ ↩; en el computador, aprobar de a varios solo a los que no tienen alerta y «Ver los N» para decidir o devolver
// de una vez a los del mismo celular o con cédulas seguidas. Sin reparto en paquetes: cada coordinador tiene su verificador.

test('[car-verificar-tabla] La Tabla de Verificar (coordinadores): tarjetas en el celular, ✓ de a varios sin los de alerta y «Ver los N»', async ({
  page,
}) => {
  // Un coordinador nuevo, solo de este verificador: 4 con el mismo celular, 3 con cédulas seguidas y 3 sin alerta
  const c = await makeCoordinator(43, 1)
  const [account] = await ok('POST', '/users/bulk-generate', 'admin', { candidates: [{ personCedula: c.cedula, role: 'coordinator' }] })
  const cLogin = await loginAs(account.username, account.password)
  await ok('PATCH', '/coordinator-access/settings', 'admin', { photoRequired: false })
  const until = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
  await ensureDigitizerQuota()
  const d = await ok('POST', '/digitizers', 'admin', { firstName: 'VERIFICA TABLA', lastName: `QA ${RUN}`, scope: { verify: true } })
  await ok('PATCH', '/coordinator-access', 'admin', {
    cedulas: [c.cedula],
    set: { digitEnabled: true, digitUntil: until, verifier: d.username, showRejected: true },
  })
  const leader = await makeLeader(43, 2, c.cedula)
  const person = (n, phone, name) => ({
    cedula: cedulaOf(43, n),
    firstName: `${name} ${n}`,
    lastName: `QA ${RUN}`,
    phone,
    address: `CALLE ${n} #${n}-10`,
  })
  const people = [
    ...[20, 22, 24, 26].map((n) => person(n, '3007770001', 'REPETIDO')),
    ...[40, 41, 42].map((n) => person(n, `30112300${n}`, 'SEGUIDA')),
    ...[30, 32, 34].map((n) => person(n, `30112300${n}`, 'LIMPIO')),
  ]
  const asCoordinator = (method, path, body) => request(method, path, { token: cLogin.body.access_token, body })
  const ids = {}
  for (const p of people) {
    const r = await asCoordinator('POST', '/coordinator-digit/affiliates', { leaderCedula: leader.cedula, ...p })
    expect(r.status, JSON.stringify(r.data)?.slice(0, 200)).toBeLessThan(300)
    ids[p.firstName] = r.data.id
  }
  // Una con foto de registro (como la sube el coordinador): en la tabla sale su miniatura
  const ticket = await asCoordinator('GET', `/coordinator-digit/drafts/${ids['LIMPIO 34']}/photo-ticket`)
  expect(ticket.status).toBeLessThan(300)
  for (const part of [ticket.data.photo, ticket.data.thumb]) {
    const form = new FormData()
    for (const [k, v] of Object.entries(part.fields)) form.append(k, v)
    form.append('file', new Blob([Buffer.from(FOTOS[1], 'base64')], { type: 'image/jpeg' }), 'foto.jpg')
    const res = await fetch(part.url, { method: 'POST', body: form })
    expect(res.ok, `el simulador de fotos respondió ${res.status}`).toBe(true)
  }
  expect(
    (await asCoordinator('POST', `/coordinator-digit/drafts/${ids['LIMPIO 34']}/photo`, { photoPath: ticket.data.key })).status,
  ).toBeLessThan(300)

  const login = await loginAs(d.username, d.password)
  expect(login.status).toBeLessThan(300)
  const w = await enterWith(page, login.body.access_token, login.body.user)

  // En el celular: tarjetas con los mismos botones
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('tab', { name: 'Tabla' }).click()
  const table = page.getByRole('region', { name: 'Lo que falta verificar' })
  // Por la cédula (el nombre lleva el número de la corrida, que puede traer los mismos dígitos)
  await table.getByPlaceholder('Buscar por nombre, cédula o celular').fill(cedulaOf(43, 34))
  await expect(table.getByRole('list', { name: 'Personas por verificar' }).getByRole('listitem')).toHaveCount(1)
  // La foto se pide solo para las filas que se ven, y se abre grande al tocarla
  await table.getByRole('button', { name: /^Ver la foto de Limpio 34 / }).click()
  await expect(page.getByRole('dialog', { name: /^Foto de Limpio 34 / }).getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  await shot(page, 'car-verificar-tabla-celular')
  await table.getByRole('button', { name: /^Correcto: Limpio 34 / }).click()
  await expect(table.getByText(/^✓ Limpio 34 .+: correcto\.$/)).toBeVisible()
  await table.getByPlaceholder('Buscar por nombre, cédula o celular').fill('')

  // En el computador: la tabla con todas las columnas
  await page.setViewportSize({ width: 1366, height: 900 })
  await settle(page, 600)
  await expect(table.getByRole('table', { name: 'Personas por verificar' })).toBeVisible()
  await expect(table.getByRole('button', { name: 'Sin aviso · 2' })).toBeVisible()
  await expect(table.getByRole('button', { name: 'Con aviso · 7' })).toBeVisible()
  await shot(page, 'car-verificar-tabla')

  // Aprobar de a varios: solo los sin alerta
  await table.getByRole('checkbox', { name: /^Marcar a Repetido 20 / }).check()
  await table.getByRole('button', { name: '✓ Correctos (0)' }).click()
  await expect(table.getByText('Los que marcaste tienen avisos: míralos uno por uno o con «Ver los N».')).toBeVisible()
  await table.getByRole('button', { name: 'Quitar marcas' }).click()
  await table.getByRole('checkbox', { name: 'Marcar los sin aviso de esta página' }).check()
  await table.getByRole('button', { name: '✓ Correctos (2)' }).click()
  await expect(table.getByText('✓ 2 quedaron como correctos.')).toBeVisible()

  // «Ver los 4» del mismo celular: no entran los 4 de una vez
  await table
    .getByRole('button', { name: /^Celular ×4/ })
    .first()
    .click()
  const sheet = page.getByRole('dialog', { name: 'El mismo celular: 3007770001' })
  await expect(sheet.getByRole('checkbox', { name: /^Marcar a / })).toHaveCount(4)
  await shot(page, 'car-verificar-tabla-ver-los-n')
  await sheet.getByRole('button', { name: '✗ No entra…' }).click()
  await sheet.getByText('Datos repetidos o inventados').click()
  await sheet.getByRole('button', { name: '✗ No entran (4)' }).click()
  await expect(sheet.getByText('✗ 4 quedaron por fuera.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Cerrar' }).click()

  // «Ver los 3» de las cédulas seguidas: se devuelven los 3 al coordinador
  await table
    .getByRole('button', { name: /^Cédulas seguidas ×3/ })
    .first()
    .click()
  const seq = page.getByRole('dialog', { name: /^Cédulas seguidas: / })
  await expect(seq.getByRole('checkbox', { name: /^Marcar a / })).toHaveCount(3)
  await seq.getByRole('button', { name: '↩ Devolver…' }).click()
  await seq.getByRole('checkbox', { name: /^El celular/ }).check()
  await seq.getByRole('button', { name: '↩ Devolver 3' }).click()
  await expect(seq.getByText('↩ Devolviste 3 para corregir: le llegan al coordinador con lo que marcaste.')).toBeVisible()
  await seq.getByRole('button', { name: 'Cerrar' }).click()
  await expect(page.getByText(/No hay nada por verificar/).first()).toBeVisible()

  // Lo que quedó en el servidor: 3 correctos (por integrar), 4 no entran y 3 devueltos
  const drafts = (await asCoordinator('GET', `/coordinator-digit/leaders/${leader.cedula}/drafts`)).data
  const list = drafts.drafts ?? drafts
  const count = (state) => list.filter((x) => (x.state ?? x.status) === state).length
  expect(list.length).toBe(10)
  expect(count('verified'), 'correctos, por integrar').toBe(3)
  expect(count('not-in'), 'no entran').toBe(4)
  expect(count('returned'), 'devueltos').toBe(3)
  await expectHealthy(page, w)
})
