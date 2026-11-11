import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import { enterAs, expectHealthy, getOk, ok, saved } from '../lib.mjs'

// «Los Pedagogos ven el historial de visitas» (Configuración, punto 40 del contexto), con el Pedagogo y el Admin de
// qa/.env.qa: apagado si nunca se tocó, el pedagogo no ve las visitas anteriores (tampoco por el servidor) y solo ve
// cuántas veces lo visitó él; el Admin lo prende y el pedagogo las ve. Al final queda apagado, como estaba.
test.describe.configure({ mode: 'serial' })

const openLeader = async (page, cedula) => {
  await page.goto('/')
  await settle(page, 800)
  await page.getByPlaceholder('Buscar líder...').fill(cedula)
  await page
    .getByRole('button', { name: new RegExp(cedula) })
    .first()
    .click()
  await settle(page, 600)
}

test('[con-ped-historial] [pdg-sin-historial] Apagado, el pedagogo no ve las visitas anteriores; el Admin lo prende en Configuración', async ({
  page,
  browser,
}) => {
  const mine = await getOk('/pedagogy/my-leaders', 'pedagogo')
  const leader = (Array.isArray(mine) ? mine : (mine?.leaders ?? []))[0]
  test.skip(!leader, 'el pedagogo no tiene líderes asignados')
  const cedula = leader.personCedula ?? leader.cedula

  // Apagado si nunca se tocó: el servidor no le da las notas; sus visitas, sí (sin lo anotado)
  expect((await getOk('/system/settings', 'admin')).pedagogosSeeHistory).toBe(false)
  expect((await request('GET', `/pedagogy/leaders/${cedula}/notes`, { role: 'pedagogo' })).status).toBe(403)
  const visits = await getOk(`/pedagogy/leaders/${cedula}/my-visits`, 'pedagogo')
  expect(visits).toMatchObject({ historyOpen: false, count: expect.any(Number) })
  expect(Object.keys(visits).sort()).toEqual(['count', 'historyOpen', 'lastAt'])
  // El Admin sigue viendo todo
  expect((await request('GET', `/pedagogy/leaders/${cedula}/notes`, { role: 'admin' })).status).toBe(200)

  const w = await enterAs(page, 'pedagogo')
  await openLeader(page, cedula)
  await expect(page.getByTestId('mis-visitas')).toBeVisible()
  await expect(page.getByTestId('mis-visitas').getByText('Lo que se anotó en las visitas anteriores lo ve el admin.')).toBeVisible()
  await expect(page.getByText('Historial de visitas', { exact: true })).toHaveCount(0)
  await expectHealthy(page, w)

  // El Admin lo prende en Configuración
  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: page.url().split('/#')[0] })
  const ap = await admin.newPage()
  const aw = await enterAs(ap, 'admin')
  await ap.goto('/#/configuracion')
  await settle(ap, 1000)
  const toggle = ap.getByRole('switch', { name: 'Los Pedagogos ven el historial de visitas' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  const done = saved(ap, /\/system\/settings$/, 'PATCH')
  await toggle.click()
  expect((await done).status()).toBeLessThan(300)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(ap.getByText('Prendido: cada pedagogo ve, en la ficha del líder, las visitas anteriores.')).toBeVisible()
  await expectHealthy(ap, aw)

  // Ahora el pedagogo ve el historial
  expect((await request('GET', `/pedagogy/leaders/${cedula}/notes`, { role: 'pedagogo' })).status).toBe(200)
  await openLeader(page, cedula)
  await expect(page.getByText('Historial de visitas', { exact: true })).toBeVisible()
  await expect(page.getByTestId('mis-visitas')).toHaveCount(0)
  await expectHealthy(page, w)

  // Queda apagado, como estaba
  await ok('PATCH', '/system/settings', 'admin', { pedagogosSeeHistory: false })
  expect((await request('GET', `/pedagogy/leaders/${cedula}/notes`, { role: 'pedagogo' })).status).toBe(403)
  await admin.close()
})
