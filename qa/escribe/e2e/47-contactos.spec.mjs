import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { RUN, cedulaOf, enterWith, expectHealthy, loginAs, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, shot, sqlCopy } from '../lib.mjs'

// Contactos de «Mi libreta» del Visor (ADR 0009), en una campaña nueva solo para esta prueba:
// - el Visor guarda contactos (con foto) y los de fuera de sus reuniones pasan solos;
// - marca varios y los manda al Admin con un líder para todos: los que no se pueden, dicen por qué;
// - el Admin, en «Del Visor», agrega y no agrega en bloque; el Visor ve cómo quedó cada uno.
test.describe.configure({ mode: 'serial' })

const F = 47
const C = {}
const p = {}
const V = {}
const contact = (n, over = {}) => ({
  clientId: `qa-${RUN}-${n}`,
  firstName: `CONTACTO ${n}`,
  lastName: `QA ${RUN}`,
  phone: `30012${String(n).padStart(5, '0')}`,
  cedula: cedulaOf(F, 20 + n),
  place: 'Mercado',
  note: `Nota del contacto ${n}`,
  ...over,
})
const asVisor = (method, path, body) => request(method, path, { token: V.token, body })

async function uploadPhoto(ticket) {
  for (const part of [ticket.photo, ticket.thumb]) {
    const form = new FormData()
    for (const [k, v] of Object.entries(part.fields)) form.append(k, v)
    form.append('file', new Blob([Buffer.from(FOTOS[0], 'base64')], { type: 'image/jpeg' }), 'foto.jpg')
    const res = await fetch(part.url, { method: 'POST', body: form })
    if (!res.ok) throw new Error(`El simulador de fotos respondió ${res.status}`)
  }
}

test.beforeAll(async () => {
  Object.assign(C, await makeCampaign('QA CONTACTOS'))
  const account = await ok('POST', '/users/visores', C.admin, { firstName: 'VISOR', lastName: `CONTACTOS ${RUN}` })
  const login = await loginAs(account.username, account.password)
  Object.assign(V, { token: login.body.access_token, user: login.body.user })
  await ok('POST', '/groups', C.admin, { code: `K${RUN}`, name: `GRUPO CONTACTOS ${RUN}` })
  p.coord = await makeCoordinator(F, 1, { as: C.admin, firstName: 'COORD CONTACTOS' })
  p.leader = await makeLeader(F, 2, p.coord.cedula, { as: C.admin, firstName: 'LIDER CONTACTOS' })
  p.other = await makeLeader(F, 3, p.coord.cedula, { as: C.admin, firstName: 'OTRO LIDER' })
  p.already = await makeAffiliate(F, 10, p.leader.cedula, { as: C.admin, firstName: 'YA AFILIADO' })
})

test('[lib-contactos] El Visor guarda contactos: con foto, desde la pantalla, y los de fuera de sus reuniones pasan solos', async ({ page }) => {
  // Por la API: uno con foto, otros sin cédula o que ya están en EVE
  const first = await ok('POST', '/notebook/contacts', V, contact(1))
  expect(first).toMatchObject({ name: `CONTACTO 1 QA ${RUN}`, inEve: null, sendProblem: null })
  const ticket = await ok('GET', `/notebook/contacts/${first.id}/photo-ticket`, V)
  await uploadPhoto(ticket)
  const withPhoto = await ok('POST', `/notebook/contacts/${first.id}/photo`, V, { photoPath: ticket.key })
  expect(withPhoto.thumbUrl).toBeTruthy()
  // Mandarlo dos veces (sin señal) entra una sola vez
  await ok('POST', '/notebook/contacts', V, contact(1))
  for (const n of [2, 3, 4]) await ok('POST', '/notebook/contacts', V, contact(n))
  p.noCedula = await ok('POST', '/notebook/contacts', V, contact(5, { cedula: '' }))
  p.inEve = await ok('POST', '/notebook/contacts', V, contact(6, { cedula: p.already.cedula }))
  expect(p.inEve.inEve).toBe(`afiliado de LIDER CONTACTOS QA ${RUN}`)
  expect((await ok('GET', `/notebook/contacts/check?cedula=${p.already.cedula}`, V)).inEve).toMatch(/^afiliado de LIDER CONTACTOS/)

  // Los de fuera de una reunión pasan solos (con la reunión como «dónde lo conoció»)
  const m = await ok('POST', '/notebook/meetings', V, {
    name: `Reunión contactos ${RUN}`,
    place: 'Sonalis',
    startsAt: new Date(Date.now() - 3600e3).toISOString(),
    groups: { leadersOf: [p.coord.cedula], withCoordinator: true },
  })
  await ok('POST', `/notebook/meetings/${m.meeting.id}/guests`, V, { clientId: `guest-${RUN}`, name: 'Pedro de Fuera', phone: '3009990000' })
  const fromMeeting = await ok('GET', `/notebook/contacts?meeting=${m.meeting.id}`, V)
  expect(fromMeeting.rows.map((r) => r.name)).toEqual(['PEDRO DE FUERA'])
  expect(fromMeeting.rows[0]).toMatchObject({ meetingName: `Reunión contactos ${RUN}`, sendProblem: 'falta la cédula' })
  p.guest = fromMeeting.rows[0]

  // En la pantalla (celular): Mi libreta › Contactos y «+ Contacto»
  const w = await enterWith(page, V.token, V.user)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/libreta?ver=contactos')
  await settle(page, 800)
  await expect(page.getByRole('tab', { name: /^Contactos · 7$/ })).toBeVisible()
  await page.getByRole('navigation', { name: 'Agregar' }).getByRole('button', { name: '+ Contacto' }).click()
  const form = page.getByRole('dialog', { name: 'Nuevo contacto' })
  await form.getByLabel(/^Nombres/).fill('Marina')
  await form.getByLabel(/^Apellidos/).fill(`Nueva QA ${RUN}`)
  await form.getByLabel(/^Cédula/).fill(cedulaOf(F, 27))
  await form.getByLabel('¿Dónde lo conociste?').fill('Parque del barrio')
  // La foto va en el mismo formulario (opcional) y se puede quitar antes de guardar
  const marinaPhoto = { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(FOTOS[0], 'base64') }
  await form.getByLabel('Escoger la foto de Marina de la galería').setInputFiles(marinaPhoto)
  await expect(form.getByRole('img', { name: 'La foto que escogiste' })).toBeVisible()
  await expect(form.getByRole('button', { name: 'Quitar la foto' })).toBeVisible()
  await shot(page, 'contacto-nuevo-con-foto')
  const created = page.waitForResponse((r) => r.url().endsWith('/notebook/contacts') && r.request().method() === 'POST')
  const photoSaved = page.waitForResponse((r) => /\/notebook\/contacts\/\d+\/photo$/.test(r.url()) && r.request().method() === 'POST')
  await form.getByRole('button', { name: 'Guardar contacto' }).click()
  expect((await created).status()).toBeLessThan(300)
  expect((await photoSaved).status()).toBeLessThan(300)
  // Al guardar se cierra y la libreta dice cómo quedó
  await expect(page.getByRole('dialog', { name: 'Nuevo contacto' })).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Contacto guardado, con su foto.' })).toBeVisible()
  await shot(page, 'contacto-guardado')
  await expect(page.getByTestId('contact-row')).toHaveCount(8)
  const found = await ok('GET', `/notebook/contacts?search=${encodeURIComponent('Marina')}`, V)
  const marina = found.rows.find((r) => r.name === `MARINA NUEVA QA ${RUN}`)
  expect(marina?.thumbUrl, 'la foto quedó con el contacto').toBeTruthy()
  await expect(page.getByText('Para pasarlo a afiliado falta su cédula').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'nada se sale por el costado').toBe(true)
  await shot(page, 'contactos-celular')
  await expectHealthy(page, w)
})

test('[lib-contactos-bloque] El Visor marca varios y los manda al Admin con un líder para todos; lo que no se puede, dice por qué', async ({ page }) => {
  // Lo que no se puede mandar dice por qué (por la API)
  const no = await ok('POST', '/notebook/contacts/send', V, { ids: [p.noCedula.id, p.inEve.id, p.guest.id], leaderCedula: p.leader.cedula })
  expect(no.sent).toBe(0)
  expect(no.skipped.map((s) => s.reason).sort()).toEqual(['falta la cédula', 'falta la cédula', `ya está en la campaña (${p.inEve.inEve})`].sort())

  // En la pantalla (computador): «Marcar varios» › «Marcar los que se pueden mandar» › «Mandar al admin»
  const w = await enterWith(page, V.token, V.user)
  await page.goto('/#/libreta?ver=contactos')
  await settle(page, 800)
  await page.getByRole('button', { name: 'Marcar varios' }).click()
  await page.getByRole('button', { name: 'Marcar los que se pueden mandar (5)' }).click()
  await expect(page.getByText('5 marcados')).toBeVisible()
  await page.getByRole('button', { name: 'Mandar al admin' }).click()
  const sheet = page.getByRole('dialog', { name: 'Pasar 5 a afiliados' })
  await sheet.getByRole('button', { name: new RegExp(`LIDER CONTACTOS QA ${RUN}`, 'i') }).click()
  await expect(sheet.getByText('Quedan con el líder')).toBeVisible()
  await shot(page, 'contactos-mandar')
  const sent = page.waitForResponse((r) => r.url().endsWith('/notebook/contacts/send'))
  await sheet.getByRole('button', { name: 'Mandar 5 al admin' }).click()
  expect((await sent).status()).toBeLessThan(300)
  await expect(page.getByText('Se mandaron 5 al admin.')).toBeVisible()
  await expect(page.getByText(`Lo mandaste hoy · con el líder Lider Contactos Qa ${RUN}`).first()).toBeVisible()
  await expectHealthy(page, w)

  const after = await ok('GET', '/notebook/contacts?state=pending', V)
  expect(after.total).toBe(5)
  // Mientras espera no se cambia; se puede retirar (y volver a mandar)
  const four = after.rows.find((r) => r.name === `CONTACTO 4 QA ${RUN}`)
  expect((await asVisor('PATCH', `/notebook/contacts/${four.id}`, { note: 'otra' })).status).toBe(400)
  expect((await ok('POST', '/notebook/contacts/withdraw', V, { ids: [four.id] })).withdrawn).toBe(1)
  await ok('POST', '/notebook/contacts/send', V, { ids: [four.id], leaderCedula: p.leader.cedula })

  // El Visor no entra a «Del Visor»; el Admin no entra a los contactos del Visor
  expect((await asVisor('GET', '/visor-contacts/count')).status).toBe(403)
  expect((await request('GET', '/notebook/contacts', { token: C.admin.token })).status).toBe(403)
})

test('[lib-del-visor] El Admin agrega y no agrega en bloque en «Del Visor»; el Visor ve cómo quedó cada uno', async ({ page }) => {
  const A = C.admin
  expect((await ok('GET', '/visor-contacts/count', A)).pending).toBe(5)
  const list = await ok('GET', '/visor-contacts', A)
  // Solo lo que el Visor mandó, con su nota y la revisión
  expect(list.rows.every((r) => r.visorName === `VISOR CONTACTOS ${RUN}` && r.inEve === null)).toBe(true)
  expect(JSON.stringify(list)).not.toContain('PEDRO DE FUERA')
  const byName = (n) => list.rows.find((r) => r.name === `CONTACTO ${n} QA ${RUN}`)

  // Uno con otro líder, por la API
  expect((await ok('POST', '/visor-contacts/add', A, { items: [{ id: byName(2).id, leaderCedula: p.other.cedula }] })).added).toBe(1)

  // En la pantalla: Validación › «Del Visor · 4»
  const w = await enterWith(page, A.token, A.user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('button', { name: /^Del Visor\s*4$/ }).first().click()
  await settle(page, 600)
  await expect(page.getByTestId('visor-contact')).toHaveCount(4)
  await shot(page, 'del-visor')
  // Agregar 2 marcados
  await page.getByRole('checkbox', { name: `Marcar a Contacto 1 Qa ${RUN}` }).check()
  await page.getByRole('checkbox', { name: `Marcar a Marina Nueva Qa ${RUN}` }).check()
  const added = page.waitForResponse((r) => r.url().endsWith('/visor-contacts/add'))
  await page.getByRole('button', { name: 'Agregar (2)' }).click()
  expect((await added).status()).toBeLessThan(300)
  await expect(page.getByText('Entraron 2 como afiliados.')).toBeVisible()
  // No agregar 2 marcados, con el motivo
  await page.getByRole('checkbox', { name: `Marcar a Contacto 3 Qa ${RUN}` }).check()
  await page.getByRole('checkbox', { name: `Marcar a Contacto 4 Qa ${RUN}` }).check()
  await page.getByRole('button', { name: 'No agregar…' }).last().click()
  const reject = page.getByRole('dialog', { name: '¿No agregar a 2?' })
  await reject.getByText('No vota aquí').click()
  await reject.getByRole('button', { name: 'No agregar' }).click()
  await expect(page.getByText(/^Listo: 2 no se agregaron\./)).toBeVisible()
  await expect(page.getByText('No queda nada por revisar.', { exact: false })).toBeVisible()
  await expectHealthy(page, w)

  // Entraron como afiliados, con «Digitado por … (Visor)»
  const one = await ok('GET', `/lookup/person/${cedulaOf(F, 21)}`, A)
  expect(one.affiliate).toBeTruthy()
  expect(one.enteredBy?.name).toBe(`VISOR CONTACTOS ${RUN} (Visor)`)
  const two = await ok('GET', `/lookup/person/${cedulaOf(F, 22)}`, A)
  expect(two.affiliate?.leader?.cedula).toBe(p.other.cedula)

  // El Visor ve cómo quedó cada uno
  const mine = await ok('GET', '/notebook/contacts', V)
  const status = Object.fromEntries(mine.rows.map((r) => [r.name, [r.status, r.addedLeaderName ?? r.rejectText]]))
  expect(status[`CONTACTO 1 QA ${RUN}`]).toEqual(['added', `LIDER CONTACTOS QA ${RUN}`])
  expect(status[`CONTACTO 2 QA ${RUN}`]).toEqual(['added', `OTRO LIDER QA ${RUN}`])
  expect(status[`CONTACTO 3 QA ${RUN}`]).toEqual(['rejected', 'No vota aquí'])
  expect(Number(sqlCopy(`SELECT count(*) FROM campaign_${C.id}.notebook_contacts WHERE status = 'added'`))).toBe(3)
})
