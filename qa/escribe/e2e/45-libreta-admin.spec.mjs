import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, RUN, enterWith, expectHealthy, loginAs, makeCampaign, makeCoordinator, makeLeader, ok } from '../lib.mjs'

// «Libreta del Visor» del Admin: las reuniones del Visor para mirar y sus notas solo con el código
// de seguridad (15 minutos, solo para leer, y el Visor se entera). En una campaña nueva: su código
// se escribe en la ventana, así que sin capturas, videos ni trazas.
test.use(PRIVATE)

test('[lib-admin-reuniones] [lib-admin-notas] [lib-admin-ficha] [lib-admin-aviso] El Admin ve las reuniones; las notas solo con el código, 15 minutos, y el Visor se entera', async ({
  page,
  browser,
}) => {
  const camp = await makeCampaign('QA LIBRETA')
  const A = camp.admin
  const account = await ok('POST', '/users/visores', A, { firstName: 'VISOR', lastName: `LIBRETA ${RUN}` })
  const login = await loginAs(account.username, account.password)
  const V = { token: login.body.access_token, user: login.body.user }
  await ok('POST', '/groups', A, { code: `L${RUN}`, name: `GRUPO LIBRETA ${RUN}` })
  const c = await makeCoordinator(44, 61, { as: A, firstName: 'COORD ADMIN LIBRETA' })
  const l = await makeLeader(44, 62, c.cedula, { as: A, firstName: 'LIDER ADMIN LIBRETA' })
  await ok('POST', '/notebook/notes', V, { text: `Pidió transporte para 20 (${RUN})`, personCedula: l.cedula })
  await ok('POST', '/notebook/notes', V, { text: `Nota suelta del Visor (${RUN})` })
  const m = await ok('POST', '/notebook/meetings', V, {
    name: `Reunión del sur ${RUN}`,
    place: 'Sonalis',
    startsAt: new Date(Date.now() - 3600e3).toISOString(),
    groups: { leadersOf: [c.cedula], withCoordinator: true },
  })
  await ok('POST', `/notebook/meetings/${m.meeting.id}/marks`, V, { marks: [{ cedula: l.cedula, here: true, at: new Date().toISOString() }] })

  // La API: solo leer; sin abrirlas, ninguna nota
  const visorId = (await ok('GET', '/notebook-admin/visors', A)).visors[0].id
  const closed = await request('GET', `/notebook-admin/${visorId}/notes`, { token: A.token })
  expect(closed.status, 'sin el código no salen las notas').toBe(403)
  expect(JSON.stringify(closed.data)).not.toContain('Pidió transporte')
  const mark = await request('POST', `/notebook/meetings/${m.meeting.id}/marks`, { token: A.token, body: { marks: [] } })
  expect(mark.status, 'el Admin no pasa lista').toBe(403)

  // Reuniones, en el computador
  const w = await enterWith(page, A.token, A.user)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/libreta-visor')
  await settle(page, 1200)
  await expect(page.getByRole('heading', { name: 'Libreta del Visor' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Reuniones · 1' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '🔒 Notas · 2' })).toBeVisible()
  const aside = page.getByRole('complementary', { name: 'La reunión escogida' })
  await expect(aside).toContainText(`Reunión del sur ${RUN}`)
  await expect(aside.getByRole('button', { name: /Pasar lista|Borrar|Agregar/ })).toHaveCount(0)
  await aside.getByRole('button', { name: 'Ver la lista (solo mirar)' }).click()
  await expect(page.getByText('Solo para mirar: la lista la pasa el Visor')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'LIDER ADMIN LIBRETA' })).toContainText('Llegó')
  await expect(page.getByRole('listitem').filter({ hasText: 'COORD ADMIN LIBRETA' })).toContainText('No llegó')

  // Notas: solo cuántas; el código malo dice cuántos intentos quedan; el bueno las abre 15 minutos
  await page.goto('/#/libreta-visor?ver=notas')
  await settle(page, 1000)
  await expect(page.getByText('2 notas', { exact: true })).toBeVisible()
  await expect(page.getByText(`Pidió transporte para 20 (${RUN})`)).toHaveCount(0)
  await page.getByRole('button', { name: 'Ver las notas' }).click()
  const dialog = page.getByRole('dialog', { name: 'Ver las notas del Visor' })
  const wrong = camp.code === '000000' ? '111111' : '000000'
  await dialog.getByLabel(/Código de seguridad/).fill(wrong)
  await dialog.getByRole('button', { name: 'Abrir las notas' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Te quedan 4 intentos')
  await dialog.getByLabel(/Código de seguridad/).fill(camp.code)
  await dialog.getByRole('button', { name: 'Abrir las notas' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'Abiertas hasta las' })).toBeVisible()
  await expect(page.getByText(`Pidió transporte para 20 (${RUN})`)).toBeVisible()
  await expect(page.getByRole('button', { name: /Anotar|Editar|Borrar/ })).toHaveCount(0)

  // La ficha del líder: sus reuniones y sus notas (siguen abiertas para este Admin)
  await page.goto(`/#/libreta-visor?ficha=${l.cedula}`)
  await settle(page, 1200)
  const meetings = page.getByRole('group', { name: 'Reuniones del Visor' })
  await expect(meetings).toContainText('1 de 1')
  const notes = page.getByRole('group', { name: 'Notas del Visor' })
  await expect(notes).toContainText('El Visor tiene 1 nota de esta persona')
  await expect(notes).toContainText(`Pidió transporte para 20 (${RUN})`)
  await notes.getByRole('button', { name: 'Cerrar ahora' }).click()
  await expect(notes.getByRole('button', { name: 'Ver con el código' })).toBeVisible()
  await expect(notes).not.toContainText(`Pidió transporte para 20 (${RUN})`)
  const after = await request('GET', `/notebook-admin/${visorId}/notes`, { token: A.token })
  expect(after.status, 'después de «Cerrar ahora» ya no se leen').toBe(403)
  await expectHealthy(page, w, { allowApi: [/notes\/open/], allowRejected: [/notes\/open/] })

  // El Visor se entera, en el celular
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const wv = await enterWith(phone, V.token, V.user)
  await phone.goto('/#/libreta')
  await settle(phone, 1200)
  const notice = phone.getByRole('status', { name: 'El Admin abrió tus notas' })
  await expect(notice).toContainText('con el código de seguridad')
  await phone.getByRole('button', { name: /Quién vio mis notas/ }).click()
  await expect(phone.getByText(A.user.username, { exact: true }).first()).toBeVisible()
  await notice.getByRole('button', { name: 'Entendido' }).click()
  await expect(notice).toBeHidden()
  expect((await ok('GET', '/notebook/note-access', V)).unseen).toBe(0)
  await expectHealthy(phone, wv)
  await phone.close()
})
