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

test('[lib-contactos] [lib-contactos-bloque] El Visor guarda contactos (con foto y los de fuera de sus reuniones) y manda varios al Admin con un líder', async () => {
  // Uno con foto
  const first = await ok('POST', '/notebook/contacts', V, contact(1))
  expect(first).toMatchObject({ name: `CONTACTO 1 QA ${RUN}`, inEve: null, sendProblem: null })
  const ticket = await ok('GET', `/notebook/contacts/${first.id}/photo-ticket`, V)
  await uploadPhoto(ticket)
  const withPhoto = await ok('POST', `/notebook/contacts/${first.id}/photo`, V, { photoPath: ticket.key })
  expect(withPhoto.thumbUrl).toBeTruthy()
  // Mandarlo dos veces (sin señal) entra una sola vez
  await ok('POST', '/notebook/contacts', V, contact(1))
  for (const n of [2, 3, 4]) await ok('POST', '/notebook/contacts', V, contact(n))
  const noCedula = await ok('POST', '/notebook/contacts', V, contact(5, { cedula: '' }))
  const inEve = await ok('POST', '/notebook/contacts', V, contact(6, { cedula: p.already.cedula }))
  expect(inEve.inEve).toBe(`afiliado de LIDER CONTACTOS QA ${RUN}`)
  expect((await ok('GET', `/notebook/contacts/check?cedula=${p.already.cedula}`, V)).inEve).toMatch(/^afiliado de LIDER CONTACTOS/)

  // Los de fuera de una reunión pasan solos (con la reunión como «dónde la conoció»)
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

  const all = await ok('GET', '/notebook/contacts', V)
  expect(all.counts).toMatchObject({ all: 7, unsent: 6, inEve: 1, pending: 0 })

  // Marcar varios y mandarlos con un líder para todos: los que no se pueden, dicen por qué
  const ids = all.rows.map((r) => r.id)
  const res = await ok('POST', '/notebook/contacts/send', V, { ids, leaderCedula: p.leader.cedula })
  expect(res.sent).toBe(4)
  expect(res.skipped.map((s) => s.reason).sort()).toEqual(['falta la cédula', 'falta la cédula', `ya está en EVE (${inEve.inEve})`].sort())
  expect(noCedula.id).toBeGreaterThan(0)
  const after = await ok('GET', '/notebook/contacts?state=pending', V)
  expect(after.total).toBe(4)
  expect(after.rows.every((r) => r.leaderName === `LIDER CONTACTOS QA ${RUN}`)).toBe(true)
  // Mientras espera no se cambia; se puede retirar
  const four = after.rows.find((r) => r.name === `CONTACTO 4 QA ${RUN}`)
  expect((await asVisor('PATCH', `/notebook/contacts/${four.id}`, { note: 'otra' })).status).toBe(400)
  expect((await ok('POST', '/notebook/contacts/withdraw', V, { ids: [four.id] })).withdrawn).toBe(1)
  await ok('POST', '/notebook/contacts/send', V, { ids: [four.id], leaderCedula: p.leader.cedula })

  // El Visor no entra a «Del Visor»; el Admin no entra a los contactos del Visor
  expect((await asVisor('GET', '/visor-contacts/count')).status).toBe(403)
  expect((await request('GET', '/notebook/contacts', { token: C.admin.token })).status).toBe(403)
})

test('[lib-del-visor] El Admin agrega y no agrega en bloque en «Del Visor»; el Visor ve cómo quedó cada uno', async () => {
  const A = C.admin
  expect((await ok('GET', '/visor-contacts/count', A)).pending).toBe(4)
  const list = await ok('GET', '/visor-contacts', A)
  expect(list.total).toBe(4)
  // Solo lo que el Visor mandó, con su nota y la revisión
  expect(list.rows.every((r) => r.visorName === `VISOR CONTACTOS ${RUN}` && r.note && r.inEve === null)).toBe(true)
  expect(JSON.stringify(list)).not.toContain('PEDRO DE FUERA')

  const byName = (n) => list.rows.find((r) => r.name === `CONTACTO ${n} QA ${RUN}`)
  // Agregar 2 (uno con otro líder) y no agregar 2
  const added = await ok('POST', '/visor-contacts/add', A, {
    items: [{ id: byName(1).id }, { id: byName(2).id, leaderCedula: p.other.cedula }],
  })
  expect(added.added).toBe(2)
  const rejected = await ok('POST', '/visor-contacts/reject', A, { ids: [byName(3).id, byName(4).id], reason: 'no_vota' })
  expect(rejected.rejected).toBe(2)
  expect((await ok('GET', '/visor-contacts/count', A)).pending).toBe(0)

  // Entraron como afiliados, con «Digitado por … (Visor)»
  const one = await ok('GET', `/lookup/person/${cedulaOf(F, 21)}`, A)
  expect(one.affiliate).toBeTruthy()
  expect(one.enteredBy?.name).toBe(`VISOR CONTACTOS ${RUN} (Visor)`)
  const two = await ok('GET', `/lookup/person/${cedulaOf(F, 22)}`, A)
  expect(two.affiliate?.leader?.cedula ?? two.affiliate?.leaderCedula).toBe(p.other.cedula)

  // El Visor ve cómo quedó cada uno
  const mine = await ok('GET', '/notebook/contacts', V)
  const status = Object.fromEntries(mine.rows.map((r) => [r.name, [r.status, r.addedLeaderName ?? r.rejectText]]))
  expect(status[`CONTACTO 1 QA ${RUN}`]).toEqual(['added', `LIDER CONTACTOS QA ${RUN}`])
  expect(status[`CONTACTO 2 QA ${RUN}`]).toEqual(['added', `OTRO LIDER QA ${RUN}`])
  expect(status[`CONTACTO 3 QA ${RUN}`]).toEqual(['rejected', 'No vota aquí'])
  expect(Number(sqlCopy(`SELECT count(*) FROM campaign_${C.id}.notebook_contacts WHERE status = 'added'`))).toBe(2)
})
