import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { PRIVATE, RUN, enterWith, expectHealthy, loginAs, makeCampaign, makeCoordinator, makeLeader, ok } from '../lib.mjs'

// «Libreta del Visor» del Admin: las reuniones del Visor para mirar, con los filtros de «Mi libreta»,
// y sus notas solo con el código de seguridad (abiertas en esa sesión hasta «Cerrar las notas» o
// cerrar sesión; el Visor no ve nada de eso). En la ficha, «📷 Fotos» trae las de las reuniones a las
// que llegó. En una campaña nueva: su código se escribe en la ventana, así que sin capturas, videos
// ni trazas.
test.use(PRIVATE)

const colombiaToday = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10)

// Una foto de la reunión, como la sube el celular (permiso firmado y el simulador)
async function meetingPhoto(V, meetingId) {
  const ticket = await ok('GET', `/notebook/meetings/${meetingId}/photo-ticket`, V)
  for (const part of [ticket.photo, ticket.thumb].filter(Boolean)) {
    const form = new FormData()
    for (const [k, v] of Object.entries(part.fields)) form.append(k, v)
    form.append('file', new Blob([Buffer.from(FOTOS[0], 'base64')], { type: 'image/jpeg' }), 'foto.jpg')
    const res = await fetch(part.url, { method: 'POST', body: form })
    if (!res.ok) throw new Error(`El simulador de fotos respondió ${res.status}`)
  }
  await ok('POST', `/notebook/meetings/${meetingId}/photos`, V, { photoPath: ticket.key })
}

test('[lib-admin-reuniones] [lib-admin-filtros] [lib-admin-notas] [lib-admin-ficha] [lib-fotos-reunion] El Admin ve las reuniones con filtros; las notas con el código en su sesión; las fotos de las reuniones en la ficha', async ({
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
  await ok('POST', '/notebook/notes', V, { text: `Pidió transporte para 20 (${RUN})`, personCedula: l.cedula, remindOn: colombiaToday() })
  await ok('POST', '/notebook/notes', V, { text: `Nota suelta del Visor (${RUN})` })
  const m = await ok('POST', '/notebook/meetings', V, {
    name: `Reunión del sur ${RUN}`,
    place: 'Sonalis',
    startsAt: new Date(Date.now() - 3600e3).toISOString(),
    groups: { leadersOf: [c.cedula], withCoordinator: true },
  })
  await ok('POST', `/notebook/meetings/${m.meeting.id}/marks`, V, { marks: [{ cedula: l.cedula, here: true, at: new Date().toISOString() }] })
  await meetingPhoto(V, m.meeting.id)

  // La API: solo leer; sin abrirlas, ninguna nota; el Visor no tiene cómo ver quién las abrió
  const visorId = (await ok('GET', '/notebook-admin/visors', A)).visors[0].id
  const closed = await request('GET', `/notebook-admin/${visorId}/notes`, { token: A.token })
  expect(closed.status, 'sin el código no salen las notas').toBe(403)
  expect(JSON.stringify(closed.data)).not.toContain('Pidió transporte')
  const mark = await request('POST', `/notebook/meetings/${m.meeting.id}/marks`, { token: A.token, body: { marks: [] } })
  expect(mark.status, 'el Admin no pasa lista').toBe(403)
  const visorLog = await request('GET', '/notebook/note-access', { token: V.token })
  expect(visorLog.status, 'el Visor no tiene ruta para ver quién abrió sus notas').toBe(404)

  // Reuniones, en el computador, con los filtros
  const w = await enterWith(page, A.token, A.user)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/libreta-visor')
  await settle(page, 1200)
  await expect(page.getByRole('heading', { name: 'Libreta del Visor' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Reuniones · 1' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '🔒 Notas · 2' })).toBeVisible()
  const when = page.getByRole('group', { name: 'Cuándo' })
  await when.getByRole('button', { name: /^Próximas/ }).click()
  await expect(page.getByText('Ninguna reunión con esos filtros.')).toBeVisible()
  await when.getByRole('button', { name: /^Todas/ }).click()
  await page.getByRole('button', { name: 'Escoger coordinador' }).first().click()
  const pickC = page.getByRole('dialog', { name: 'Escoger coordinador' })
  await pickC.getByLabel('Buscar coordinador').fill(c.cedula)
  await pickC.getByRole('button', { name: /^COORD ADMIN LIBRETA/i }).click()
  await expect(page.getByRole('button', { name: /^Quitar el filtro: Con COORD ADMIN LIBRETA/ })).toBeVisible()
  await expect(page.getByText(/^1 reunión con COORD ADMIN LIBRETA/)).toBeVisible()
  const aside = page.getByRole('complementary', { name: 'La reunión escogida' })
  await expect(aside).toContainText(`Reunión del sur ${RUN}`)
  await expect(aside.getByRole('button', { name: /Pasar lista|Borrar|Agregar/ })).toHaveCount(0)
  await aside.getByRole('button', { name: 'Ver la lista (solo mirar)' }).click()
  await expect(page.getByText('Solo para mirar: la lista la pasa el Visor')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'LIDER ADMIN LIBRETA' })).toContainText('Llegó')
  await expect(page.getByRole('listitem').filter({ hasText: 'COORD ADMIN LIBRETA' })).toContainText('No llegó')

  // Notas: solo cuántas; el código malo dice cuántos intentos quedan; el bueno las abre en esta sesión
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
  await expect(page.getByRole('status').filter({ hasText: 'Abiertas en este equipo hasta que cierres sesión' })).toBeVisible()
  await expect(page.getByText(`Pidió transporte para 20 (${RUN})`)).toBeVisible()
  await expect(page.getByRole('button', { name: /Anotar|Editar|Borrar/ })).toHaveCount(0)

  // Los filtros de las notas: «Por recordar» y la gente de un coordinador
  await page.getByRole('group', { name: 'Recordatorio' }).getByRole('button', { name: 'Por recordar · 1' }).click()
  await expect(page.getByText(`Nota suelta del Visor (${RUN})`)).toHaveCount(0)
  await page.getByRole('group', { name: 'Recordatorio' }).getByRole('button', { name: /^Todas/ }).click()
  await page.getByRole('button', { name: 'Escoger coordinador' }).first().click()
  await pickC.getByLabel('Buscar coordinador').fill(c.cedula)
  await pickC.getByRole('button', { name: /^COORD ADMIN LIBRETA/i }).click()
  await expect(page.getByText(`Pidió transporte para 20 (${RUN})`)).toBeVisible()
  await expect(page.getByText(`Nota suelta del Visor (${RUN})`)).toHaveCount(0)

  // Recargar: siguen abiertas (la misma sesión) y los filtros quedan
  await page.reload()
  await settle(page, 1200)
  await expect(page.getByRole('status').filter({ hasText: 'Abiertas en este equipo' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Quitar el filtro: La gente de COORD ADMIN LIBRETA/ })).toBeVisible()

  // La ficha del líder: sus reuniones, sus notas (abiertas en esta sesión) y la foto de la reunión
  await page.goto(`/#/libreta-visor?ficha=${l.cedula}`)
  await settle(page, 1200)
  await expect(page.getByRole('group', { name: 'Reuniones del Visor' })).toContainText('1 de 1')
  const notes = page.getByRole('group', { name: 'Notas del Visor' })
  await expect(notes).toContainText('El Visor tiene 1 nota de esta persona')
  await expect(notes).toContainText(`Pidió transporte para 20 (${RUN})`)
  await page.getByRole('button', { name: '📷 Fotos (1)' }).click()
  await expect(page.getByText('Reuniones a las que fue')).toBeVisible()
  await expect(page.getByText(new RegExp(`^Reunión del sur ${RUN} ·`))).toBeVisible()
  await notes.getByRole('button', { name: 'Cerrar las notas' }).click()
  await expect(notes.getByRole('button', { name: 'Ver con el código' })).toBeVisible()
  await expect(notes).not.toContainText(`Pidió transporte para 20 (${RUN})`)
  const after = await request('GET', `/notebook-admin/${visorId}/notes`, { token: A.token })
  expect(after.status, 'después de «Cerrar las notas» ya no se leen').toBe(403)
  await expectHealthy(page, w, { allowApi: [/notes\/open/], allowRejected: [/notes\/open/] })

  // Otra sesión (entrar de nuevo): se pide el código otra vez
  await ok('POST', `/notebook-admin/${visorId}/notes/open`, A, { specialCode: camp.code })
  expect((await request('GET', `/notebook-admin/${visorId}/notes`, { token: A.token })).status, 'abiertas en su sesión').toBe(200)
  const again = await loginAs(camp.credentials.username, camp.credentials.password)
  const fresh = await request('GET', `/notebook-admin/${visorId}/notes`, { token: again.body.access_token })
  expect(fresh.status, 'con un pase nuevo se pide el código otra vez').toBe(403)

  // El Visor, en el celular: nada del Admin, y la foto de la reunión en «📷 Fotos» de la ficha
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const wv = await enterWith(phone, V.token, V.user)
  await phone.goto('/#/libreta')
  await settle(phone, 1200)
  await expect(phone.getByText(/Admin(?! Libreta)/), 'nada del Admin (los de la prueba se llaman «… Admin Libreta»)').toHaveCount(0)
  await phone.goto(`/#/libreta?ficha=${l.cedula}`)
  await settle(phone, 1200)
  await expect(phone.getByText('Fotos de sus reuniones')).toHaveCount(0)
  await phone.getByRole('button', { name: '📷 Fotos (1)' }).click()
  await expect(phone.getByText('Reuniones a las que fue')).toBeVisible()
  await expectHealthy(phone, wv)
  await phone.close()
})
