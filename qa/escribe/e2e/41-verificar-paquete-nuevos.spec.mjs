import { expect, test } from '@playwright/test'
import { PRIVATE, RUN, loginAs, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok } from '../lib.mjs'

// Verificar otra campaña en equipo: lo que la campaña de origen agrega a un líder mientras un
// verificador tiene abierto el paquete de ese líder se le suma a él, al final de su lista (sin pasar
// de 200), y no le sale a otro como un paquete aparte. Si ya lo terminó, sale para el siguiente que
// pida. Campañas nuevas en la copia.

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
