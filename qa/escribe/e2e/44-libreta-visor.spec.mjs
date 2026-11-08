import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, downloaded, enterAs, expectHealthy, makeCoordinator, makeLeader, ok, shot } from '../lib.mjs'

// «Mi libreta» del Visor: una nota privada con recordatorio desde la ficha, una
// reunión armada con «Líderes de…» de dos coordinadores, pasar lista (también
// sin señal, con alguien de fuera de EVE), el Excel y el PDF, y en la ficha a
// cuáles reuniones fue. Nadie más ve la libreta.

const colombiaToday = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10)

test('[lib-anotar] [lib-privada] [lib-reunion] [lib-lista] [lib-sinsenal] [lib-pc] [lib-ficha] Mi libreta: notas, reunión por grupos y pasar lista sin señal', async ({
  page,
}) => {
  // Dos coordinadores con 2 y 1 líderes
  const c1 = await makeCoordinator(44, 1, { firstName: 'COORD LIBRETA UNO' })
  const c2 = await makeCoordinator(44, 2, { firstName: 'COORD LIBRETA DOS' })
  const l1 = await makeLeader(44, 11, c1.cedula, { firstName: 'LIDER LIBRETA ANA' })
  await makeLeader(44, 12, c1.cedula, { firstName: 'LIDER LIBRETA BETO' })
  await makeLeader(44, 21, c2.cedula, { firstName: 'LIDER LIBRETA CARO' })
  const w = await enterAs(page, 'viewer')
  await page.setViewportSize({ width: 390, height: 844 })

  // Anotar desde la ficha, con recordatorio para hoy
  await page.goto(`/#/libreta?ficha=${l1.cedula}`)
  await settle(page, 800)
  await page.getByRole('button', { name: /Anotar/ }).click()
  const sheet = page.getByRole('dialog', { name: /^Anotar sobre LIDER LIBRETA ANA/ })
  await sheet.getByRole('textbox').fill(`Pidió transporte para 20 personas (${RUN})`)
  await sheet.getByRole('button', { name: 'Escoger fecha' }).click()
  await sheet.locator('input[type="date"]').fill(colombiaToday())
  await expect(sheet.getByText('Te sale en «Para hoy» hoy mismo.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Guardar nota' }).click()
  await expect(sheet).toBeHidden()
  const mine = page.getByRole('region', { name: 'Mis notas y reuniones' })
  await expect(mine.getByText(`Pidió transporte para 20 personas (${RUN})`)).toBeVisible()
  await expect(mine.getByText('Recordar: hoy')).toBeVisible()
  await page.keyboard.press('Escape')

  // En «Para hoy», con «Listo»
  await page.goto('/#/libreta')
  await settle(page, 800)
  const today = page.getByRole('region', { name: 'Para hoy' })
  await expect(today.getByText(`Pidió transporte para 20 personas (${RUN})`)).toBeVisible()
  await shot(page, 'libreta-celular')

  // Privada: el Admin y el Supervisor no la ven
  for (const role of ['admin', 'supervisor']) {
    const r = await request('GET', '/notebook/notes', { role })
    if (r.status !== 401) expect(r.status, `${role} no ve la libreta`).toBe(403)
  }

  // Nueva reunión: «Líderes de…» los dos coordinadores (con ellos): 5 en la lista
  await page.getByRole('navigation', { name: 'Agregar' }).getByRole('button', { name: '+ Reunión' }).click()
  await page.getByLabel('Nombre de la reunión').fill(`Reunión QA ${RUN}`)
  await page.getByLabel('Lugar').fill('Sonalis')
  await page.getByRole('button', { name: '+ Líderes de…' }).click()
  const pick = page.getByRole('dialog', { name: 'Líderes de…' })
  for (const c of [c1, c2]) {
    await pick.getByLabel('Buscar coordinador').fill(c.cedula)
    await pick.getByRole('button', { name: new RegExp(`^${c.firstName}`) }).click()
  }
  await pick.getByRole('button', { name: 'Listo' }).click()
  await expect(page.getByText('En la lista: 5')).toBeVisible()
  await expect(page.getByText('2 coordinadores y 3 líderes')).toBeVisible()
  await page.getByRole('button', { name: 'Crear y pasar lista' }).click()

  // Pasar lista: por coordinador, Faltan/Llegaron
  await expect(page.getByRole('heading', { name: `Reunión QA ${RUN}` })).toBeVisible()
  await page.getByRole('button', { name: /^LIDER LIBRETA ANA .*toca para marcar que llegó/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'llegaron' })).toContainText('1 de 5 llegaron')
  await page.getByRole('button', { name: /^COORD LIBRETA UNO .* · 1\/3$/ }).click()
  await expect(page.getByRole('tab', { name: 'Faltan · 2' })).toBeVisible()
  await page.getByRole('button', { name: /^Todos · 1\/5$/ }).click()
  await shot(page, 'libreta-pasar-lista')

  // Sin señal: marcar y anotar a alguien de fuera de EVE; con señal se sube solo
  const id = Number(new URL(page.url()).hash.match(/reunion=(\d+)/)[1])
  // Lo de antes ya subió
  await expect(page.getByText('✓ Al día')).toBeVisible()
  await page.context().setOffline(true)
  await expect(page.getByText('📴 Sin señal')).toBeVisible()
  await page.getByRole('button', { name: /^LIDER LIBRETA CARO .*toca para marcar que llegó/ }).click()
  await page.getByRole('button', { name: '+ Llegó alguien' }).click()
  const guest = page.getByRole('dialog', { name: 'Llegó alguien que no está en EVE' })
  await guest.getByLabel('Nombre').fill(`María Fernanda QA ${RUN}`)
  await guest.getByLabel('Celular (opcional)').fill('301 444 7788')
  await guest.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('por subir').first()).toBeVisible()
  const offline = await ok('GET', `/notebook/meetings/${id}`, 'viewer')
  expect(offline.attendees.filter((a) => a.arrivedAt)).toHaveLength(1)
  await shot(page, 'libreta-sin-senal')
  await page.context().setOffline(false)
  await expect(page.getByText('✓ Al día')).toBeVisible({ timeout: 30_000 })
  const online = await ok('GET', `/notebook/meetings/${id}`, 'viewer')
  expect(online.attendees.filter((a) => a.arrivedAt).map((a) => a.name)).toEqual(
    expect.arrayContaining([`LIDER LIBRETA ANA QA ${RUN}`, `LIDER LIBRETA CARO QA ${RUN}`]),
  )
  expect(online.guests.map((g) => g.name)).toEqual([`María Fernanda QA ${RUN}`])

  // En el computador: la tabla, el detalle, el Excel y el PDF
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto('/#/libreta?ver=reuniones')
  await settle(page, 800)
  await page.getByRole('button', { name: `Reunión QA ${RUN}` }).click()
  const aside = page.getByRole('complementary', { name: 'La reunión escogida' })
  await expect(aside.getByText(`Reunión QA ${RUN}`)).toBeVisible()
  const excel = await downloaded(page, () => aside.getByRole('button', { name: '⬇ Bajar Excel' }).click())
  expect(excel.name).toMatch(/^Reunion QA .+\.xlsx$/)
  const pdf = await downloaded(page, () => aside.getByRole('button', { name: '⬇ Bajar PDF' }).click())
  expect(pdf.name).toMatch(/\.pdf$/)
  expect(pdf.bytes.subarray(0, 4).toString()).toBe('%PDF')
  await shot(page, 'libreta-computador')

  // En la ficha: a cuál reunión fue
  await page.goto(`/#/libreta?ver=reuniones&ficha=${l1.cedula}`)
  await settle(page, 800)
  await expect(page.getByRole('region', { name: 'Mis notas y reuniones' }).getByText('Reuniones · asistió a 1')).toBeVisible()
  await expectHealthy(page, w)

  // Dejarlo como estaba
  await ok('DELETE', `/notebook/meetings/${id}`, 'viewer')
  for (const n of (await ok('GET', `/notebook/notes?search=${RUN}`, 'viewer')).rows) await ok('DELETE', `/notebook/notes/${n.id}`, 'viewer')
})
