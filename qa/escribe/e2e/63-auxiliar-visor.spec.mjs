import { expect, test } from '@playwright/test'
import { request, session } from '../../lib/api.mjs'
import { credentialFor } from '../../lib/env.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, enterAs, enterWith, expectHealthy, loginAs, ok, sqlCopy } from '../lib.mjs'

// El Auxiliar del Visor (docs/contexto.md, punto 60; ADR 0014): el Admin lo crea en Credenciales, trabaja
// en la libreta de su Visor (con su nombre), ve solo sus notas, no borra lo del Visor ni ve nada más de la
// campaña; el Visor lo ve todo y lo puede borrar; el Admin lo quita. La contraseña se usa solo para entrar.

const AUX_NAME = 'Ana Auxiliar Prueba'

test('[aux-crear] [aux-libreta] [aux-limites] [aux-visor] [aux-plazo] El Auxiliar del Visor', async ({ browser }) => {
  // ---- El Admin lo crea en Credenciales ----
  const visorUser = credentialFor('viewer')?.username
  const before = await ok('GET', '/visor-aux', 'admin')
  const visor = before.visors.find((v) => v.username === visorUser)
  expect(visor, 'el Visor de la QA').toBeTruthy()

  const adminPage = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage()
  const wa = await enterAs(adminPage, 'admin')
  await adminPage.goto('/#/credenciales')
  await settle(adminPage, 800)
  const card = adminPage.getByRole('region', { name: 'Auxiliares del Visor' })
  const row = card.locator('div.border-t').filter({ hasText: new RegExp(visor.name, 'i') }).first()
  await row.getByRole('button', { name: '+ Crear auxiliar' }).click()
  await row.getByLabel(/Nombre del auxiliar/).fill(AUX_NAME)
  await row.getByRole('button', { name: 'Crear auxiliar', exact: true }).click()
  await expect(row.getByText(AUX_NAME, { exact: false })).toBeVisible()
  await expectHealthy(adminPage, wa)
  const after = await ok('GET', '/visor-aux', 'admin')
  const aux = after.visors.find((v) => v.id === visor.id).auxiliaries.find((a) => a.name.toUpperCase() === AUX_NAME.toUpperCase())
  expect(aux.username, 'su usuario').toMatch(/\.aux\d+$/)
  expect(aux.password, 'su contraseña se puede ver para pasarla').toBeTruthy()

  // ---- El auxiliar entra (en el celular) ----
  const login = await loginAs(aux.username, aux.password)
  expect(login.status, 'el auxiliar entra').toBeLessThan(300)
  expect(login.body.user.role).toBe('visor_aux')
  const token = login.body.access_token

  // Una reunión y una nota del Visor, para ver que no las toca
  const startsAt = new Date(Date.now() + 2 * 86400_000).toISOString()
  const visorMeeting = await ok('POST', '/notebook/meetings', 'viewer', { name: `Reunión del Visor ${RUN}`, place: 'Sede', startsAt, groups: {} })
  const visorNote = await ok('POST', '/notebook/notes', 'viewer', { text: `Nota privada del Visor ${RUN}` })

  const auxPage = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const w = await enterWith(auxPage, token, login.body.user)
  await auxPage.goto('/')
  await settle(auxPage, 800)
  await expect(auxPage.getByRole('heading', { name: /^Libreta de / })).toBeVisible()
  await expect(auxPage.getByText(`Nota privada del Visor ${RUN}`)).toHaveCount(0)
  // Anota desde «+ Nota»
  await auxPage.getByRole('navigation', { name: 'Agregar' }).getByRole('button', { name: '+ Nota' }).click()
  const sheet = auxPage.getByRole('dialog')
  await sheet.getByRole('textbox').last().fill(`Nota del auxiliar ${RUN}`)
  await sheet.getByRole('button', { name: 'Guardar nota' }).click()
  await expect(sheet).toBeHidden()
  await expect(auxPage.getByText(`Nota del auxiliar ${RUN}`)).toBeVisible()
  // Las reuniones y los contactos de la libreta (los del Visor también)
  for (const tab of ['reuniones', 'contactos']) {
    await auxPage.goto(`/#/?ver=${tab}`)
    await settle(auxPage, 800)
  }
  await expect(auxPage.getByRole('tab', { name: /Contactos/ })).toHaveAttribute('aria-selected', 'true')
  const mine = await request('GET', '/notebook/contacts?by=mine', { token })
  expect(mine.status, 'sus contactos («Los míos»)').toBe(200)
  // La reunión del Visor: pasa lista, pero no la borra ni baja la lista
  await auxPage.goto(`/#/?reunion=${visorMeeting.meeting.id}`)
  await settle(auxPage, 800)
  await expect(auxPage.getByText('Solo quien la creó o el Visor la pueden borrar')).toBeVisible()
  await expect(auxPage.getByRole('button', { name: /Borrar esta reunión/ })).toHaveCount(0)
  await expect(auxPage.getByRole('button', { name: /Bajar Excel|Bajar PDF/ })).toHaveCount(0)
  await expectHealthy(auxPage, w)

  // ---- Lo que no puede ----
  for (const path of ['/coordinators', '/leaders', '/affiliates/report-data', '/users', '/visor-aux', '/notebook/team']) {
    const r = await request('GET', path, { token })
    expect(r.status, `el auxiliar no abre ${path}`).toBe(403)
  }
  const del = await request('DELETE', `/notebook/meetings/${visorMeeting.meeting.id}`, { token })
  expect(del.status, 'no borra la reunión del Visor').toBe(403)
  const peek = await request('PATCH', `/notebook/notes/${visorNote.id}`, { token, body: { text: 'cambiada' } })
  expect(peek.status, 'no encuentra la nota del Visor').toBe(404)

  // ---- Al Visor se le vence el plazo: su auxiliar tampoco trabaja (hallazgo n.º 105) ----
  // El Admin no deja poner un plazo de menos de 1 hora: se vence a mano en la copia y se devuelve como estaba
  const users = `campaign_${Number((await session('admin')).user.campaign.id)}.users`
  const visorRow = `username = '${visorUser.replace(/'/g, "''")}' AND role = 'viewer'`
  const wasUntil = sqlCopy(`SELECT coalesce("accessUntil"::text, '') FROM ${users} WHERE ${visorRow}`)
  try {
    sqlCopy(`UPDATE ${users} SET "accessUntil" = now() - interval '1 minute' WHERE ${visorRow}`)
    const cut = await request('GET', '/notebook/notes', { token })
    expect(cut.status, 'con el plazo del Visor vencido, el auxiliar no usa la libreta').toBe(403)
    expect(String(cut.data?.message ?? ''), 'y le dice por qué').toMatch(/venció el plazo/)
    // En su pantalla: el motivo, no «Intenta de nuevo»
    await auxPage.goto('/')
    await settle(auxPage, 800)
    await expect(auxPage.getByRole('alert').filter({ hasText: 'venció el plazo' })).toBeVisible()
    await expect(auxPage.getByText('Por ahora no puedes usar la libreta')).toBeVisible()
  } finally {
    sqlCopy(`UPDATE ${users} SET "accessUntil" = ${wasUntil ? `'${wasUntil}'` : 'NULL'} WHERE ${visorRow}`)
  }
  expect((await request('GET', '/notebook/notes', { token })).status, 'con el plazo al día, vuelve a trabajar').toBe(200)

  // ---- El Visor lo ve todo ----
  const visorPage = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const wv = await enterAs(visorPage, 'viewer')
  await visorPage.goto('/#/libreta')
  await settle(visorPage, 800)
  await expect(visorPage.getByRole('region', { name: /Tus auxiliares/ })).toBeVisible()
  await expect(visorPage.getByText(`Nota del auxiliar ${RUN}`)).toBeVisible()
  await expect(visorPage.getByText(`por ${AUX_NAME}`).first()).toBeVisible()
  await expectHealthy(visorPage, wv)

  // ---- El Admin lo quita: ya no entra ----
  await adminPage.reload()
  await settle(adminPage, 800)
  const auxRow = adminPage.getByRole('region', { name: 'Auxiliares del Visor' }).locator('li').filter({ hasText: AUX_NAME })
  await auxRow.getByRole('button', { name: 'Quitar', exact: true }).click()
  await adminPage.getByRole('dialog').getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(auxRow).toHaveCount(0)
  const again = await loginAs(aux.username, aux.password)
  expect(again.status, 'quitado, ya no entra').toBeGreaterThanOrEqual(400)

  // Lo del Visor se va (lo del auxiliar queda en su libreta: el Visor lo borra)
  await ok('DELETE', `/notebook/meetings/${visorMeeting.meeting.id}`, 'viewer')
  await ok('DELETE', `/notebook/notes/${visorNote.id}`, 'viewer')
})
