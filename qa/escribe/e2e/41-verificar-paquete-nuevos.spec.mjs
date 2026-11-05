import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { PRIVATE, RUN, loginAs, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, putPersonPhoto } from '../lib.mjs'

// Verificar otra campaña en equipo: lo que la campaña de origen agrega a un líder mientras un
// verificador tiene abierto el paquete de ese líder se le suma a él, al final de su lista (sin pasar
// de 200), y no le sale a otro como un paquete aparte. Si ya lo terminó, sale para el siguiente que
// pida. Y la foto: devolverla («La foto») o «No entra» porque es falsa o repetida. Campañas nuevas
// en la copia.

test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 41
const S = {} // origen
const D = {} // destino
const p = {}
const V = []

const pending = (v) => ok('GET', `/campaign-verify/${S.id}/pending`, v)
const order = (list) => list.rows.map((r) => r.cedula)

test.beforeAll(async () => {
  Object.assign(S, await makeCampaign('QA NUEVOS ORIGEN'))
  Object.assign(D, await makeCampaign('QA NUEVOS DESTINO'))
  await ok('POST', '/groups', S.admin, { code: `N${RUN}`, name: `GRUPO NUEVOS ${RUN}` })
  p.c = await makeCoordinator(F, 1, { as: S.admin, firstName: 'COORD NUEVOS' })
  p.l = await makeLeader(F, 2, p.c.cedula, { as: S.admin, firstName: 'LIDER NUEVOS' })
  p.a1 = await makeAffiliate(F, 3, p.l.cedula, { as: S.admin, firstName: 'BETA' })
  p.a2 = await makeAffiliate(F, 4, p.l.cedula, { as: S.admin, firstName: 'GAMA' })
  await ok('PATCH', `/platform/campaigns/${D.id}/digitizer-quota`, 'superadmin', { quota: 2 })
  for (const i of [1, 2]) {
    const d = await ok('POST', '/digitizers', D.admin, {
      firstName: `VERIFICADOR ${i}`,
      lastName: `NUEVOS ${RUN}`,
      scope: { verify: true },
    })
    const login = await loginAs(d.username, d.password)
    V.push({ username: d.username, token: login.body.access_token, user: login.body.user })
  }
  await ok('PATCH', '/platform/verify', 'superadmin', { sourceId: S.id, destinationId: D.id, enabled: true })
  await ok('PATCH', `/campaign-verify-team/${S.id}/team`, D.admin, { usernames: V.map((v) => v.username), member: true })
})

test('[car-verificar-paquete] Lo nuevo de un líder se suma al paquete abierto de quien lo tiene, al final', async () => {
  // El primero se lleva el coordinador con su líder y, al terminarlo, los afiliados del líder
  await pending(V[0])
  await ok('POST', `/campaign-verify/${S.id}/decide`, V[0], { cedulas: [p.c.cedula, p.l.cedula], decision: 'ok' })
  const first = await pending(V[0])
  expect(first.packet.leaderName).toContain('LIDER NUEVOS')
  expect(order(first)).toEqual([p.a1.cedula, p.a2.cedula])
  expect(first.packet).toMatchObject({ total: 2, done: 0, joined: 0 })
  expect((await pending(V[1])).packet, 'al otro no le queda nada').toBeNull()

  // La campaña de origen agrega uno a ese líder (con un nombre que en orden iría de primero)
  p.a3 = await makeAffiliate(F, 5, p.l.cedula, { as: S.admin, firstName: 'ALFA NUEVO' })
  expect((await pending(V[1])).packet, 'no le sale al otro: es del que tiene el líder').toBeNull()
  const grown = await pending(V[0])
  expect(order(grown), 'se suma al final, sin cambiar el orden de los que ya tenía').toEqual([p.a1.cedula, p.a2.cedula, p.a3.cedula])
  expect(grown.packet).toMatchObject({ total: 3, done: 0, joined: 1 })
  expect(grown.rows[2].leaderName).toContain('LIDER NUEVOS')

  // El admin del destino lo ve en su paquete
  const overview = await ok('GET', `/campaign-verify-team/${S.id}`, D.admin)
  expect(overview.verifiers.find((v) => v.username === V[0].username).packet).toMatchObject({ total: 3 })

  // Lo termina: lo que llegue después ya no se le guarda, sale para el siguiente que pida
  await ok('POST', `/campaign-verify/${S.id}/decide`, V[0], { cedulas: [p.a1.cedula, p.a2.cedula, p.a3.cedula], decision: 'ok' })
  p.a4 = await makeAffiliate(F, 6, p.l.cedula, { as: S.admin, firstName: 'DELTA' })
  const other = await pending(V[1])
  expect(order(other), 'el que lo terminó no lo retiene').toEqual([p.a4.cedula])
  expect(other.packet).toMatchObject({ total: 1, joined: 0 })
  expect((await pending(V[0])).packet, 'y al primero no le llega repetido').toBeNull()
})

test('[ver-origen-verificacion] Devolver por la foto (no vuelve sin una nueva) y «La foto es falsa o repetida»', async () => {
  // El segundo tiene abierto el paquete del líder (DELTA): lo nuevo le llega a él
  p.a5 = await makeAffiliate(F, 7, p.l.cedula, { as: S.admin, firstName: 'EPSILON' })
  expect((await pending(V[1])).rows.map((r) => r.cedula)).toEqual([p.a4.cedula, p.a5.cedula])

  // ↩ «La foto»: le llega a la campaña de origen con su foto (no tiene) y sin una nueva todavía
  await ok('POST', `/campaign-verify/${S.id}/return`, V[1], { cedulas: [p.a4.cedula], fields: ['photo'] })
  let list = await ok('GET', '/verify-returns/list', S.admin)
  const row = list.rows.find((r) => r.cedula === p.a4.cedula)
  expect(row).toMatchObject({ fields: ['photo'], reason: 'Revisa la foto.', photo: null, photoChanged: false })
  expect(list.byField.photo).toBe(1)
  const fix = { firstName: 'DELTA', lastName: p.a4.lastName }
  const same = await request('POST', `/verify-returns/${p.a4.cedula}/correct`, { token: S.admin.token, body: fix })
  expect(same.status, 'sin foto nueva no se manda').toBe(400)
  expect(JSON.stringify(same.data)).toContain('Te pidieron cambiar la foto')

  // Con la foto nueva sí: vuelve al verificador, marcada corregida
  await putPersonPhoto(p.a4.cedula, Buffer.from(FOTOS[0], 'base64'), S.admin)
  list = await ok('GET', '/verify-returns/list', S.admin)
  const after = list.rows.find((r) => r.cedula === p.a4.cedula)
  expect(after.photoChanged).toBe(true)
  expect(after.photo?.full, 'trae la foto nueva para verla').toBeTruthy()
  await ok('POST', `/verify-returns/${p.a4.cedula}/correct`, S.admin, fix)
  const back = await ok('GET', `/campaign-verify/${S.id}/records/${p.a4.cedula}`, V[1])
  expect(back.record.corrected.asked).toBe('Revisa la foto.')

  // ✗ «La foto es falsa o repetida»: la campaña de origen la ve con su motivo y puede pedir revisarla
  await ok('POST', `/campaign-verify/${S.id}/decide`, V[1], { cedulas: [p.a5.cedula], decision: 'rejected', reason: 'fake_photo' })
  const rejected = await ok('GET', '/verify-returns/rejected', S.admin)
  expect(rejected.rows.find((r) => r.cedula === p.a5.cedula)).toMatchObject({
    reason: 'fake_photo',
    reasonText: 'La foto es falsa o repetida',
    canReview: true,
    photo: null,
    photoChanged: false,
  })
  const summary = await ok('GET', '/verify-returns/summary', S.admin)
  expect(summary.reasons.find((r) => r.reason === 'fake_photo')).toMatchObject({
    label: 'La foto es falsa o repetida',
    n: 1,
    reviewable: true,
  })
  await ok('POST', `/verify-returns/${p.a5.cedula}/review`, S.admin, { note: 'Le tomamos la foto otra vez' })
  const again = await ok('GET', `/campaign-verify/${S.id}/records/${p.a5.cedula}`, V[1])
  expect(again.record.review).toMatchObject({ note: 'Le tomamos la foto otra vez', was: 'La foto es falsa o repetida' })
})
