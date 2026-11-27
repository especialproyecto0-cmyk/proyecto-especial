import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { API_URL, APP_URL } from '../../lib/env.mjs'
import { PRIVATE, RUN, accountFor, loginAs, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, sqlCopy } from '../lib.mjs'

// Datos de más (hallazgos n.º 34 a 39; docs/contexto.md, punto 53, tanda 2), en campañas nuevas de la copia.
// Maneja pases y la dirección neutra de la plataforma (se deja como estaba): sin capturas, ni videos, ni trazas.
// Cada prueba va por su lado (si una falla, las demás corren igual).
test.use(PRIVATE)

const F = 74
const camp = {}
let A // el Admin de la campaña de la prueba
let c, l1, l2

const schema = () => `campaign_${Number(camp.id)}`
const as = (token, method, path, body) => request(method, path, { token, body })
// Lo que dice un pase, sin la firma
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())

test.beforeAll(async () => {
  Object.assign(camp, await makeCampaign('QA DATOS'))
  A = camp.admin
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
  c = await makeCoordinator(F, 1, { as: A })
  l1 = await makeLeader(F, 2, c.cedula, { as: A })
  l2 = await makeLeader(F, 3, c.cedula, { as: A })
})

test('[dat-mapa-pedagogos] El mapa de los pedagogos trae solo el nombre, la ubicación y cuándo, no la cuenta (n.º 34)', async () => {
  const P = await ok('POST', '/users/pedagogos', A, { firstName: 'PEDRO', lastName: `MAPA ${RUN}` })
  const PA = await ok('POST', '/users/pedagogos-afiliados', A, { firstName: 'PAULA', lastName: `MAPA ${RUN}` })
  sqlCopy(
    `UPDATE ${schema()}.users SET lat = 10.98, lng = -74.8, "locationUpdatedAt" = now() WHERE username IN ('${P.username}', '${PA.username}')`,
  )
  for (const [path, who] of [
    ['/pedagogy/pedagogos-locations', P],
    ['/affiliate-pedagogy/pedagogos-locations', PA],
  ]) {
    const rows = await ok('GET', path, A)
    const row = rows.find((r) => r.personCedula === who.personCedula)
    expect(row, `${path}: sale en el mapa`).toBeTruthy()
    expect(Object.keys(row).sort(), `${path}: solo lo del mapa`).toEqual(['lastSeenAt', 'lat', 'lng', 'locationUpdatedAt', 'person', 'personCedula'])
    expect(Object.keys(row.person).sort()).toEqual(['firstName', 'lastName'])
    expect(JSON.stringify(rows)).not.toMatch(/passwordHash|sessionVersion|helperSecret|username/)
  }
})

test('[dat-ver-los-n] «Ver los N» de otra campaña: solo la gente que se está verificando (n.º 35)', async () => {
  const S = await makeCampaign('QA DATOS ORIGEN')
  await ok('POST', '/groups', S.admin, { code: `O${RUN}`, name: `GRUPO ORIGEN ${RUN}` })
  const sc = await makeCoordinator(F, 11, { as: S.admin })
  const sl = await makeLeader(F, 12, sc.cedula, { as: S.admin })
  const address = `CRA 74 # 11-22 ${RUN}`
  const a1 = await makeAffiliate(F, 13, sl.cedula, { as: S.admin, address, phone: '3107400013' })
  const a2 = await makeAffiliate(F, 14, sl.cedula, { as: S.admin, address, phone: '3107400014' })
  // Un verificador en esta campaña (el destino)
  await ok('PATCH', `/platform/campaigns/${camp.id}/digitizer-quota`, 'superadmin', { quota: 2 })
  const d = await ok('POST', '/digitizers', A, { firstName: 'VERIFICA', lastName: `DATOS ${RUN}`, scope: { verify: true } })
  const login = await loginAs(d.username, d.password)
  const V = login.body.access_token
  await ok('PATCH', '/platform/verify', 'superadmin', { sourceId: S.id, destinationId: camp.id, enabled: true })
  await ok('PATCH', `/campaign-verify-team/${S.id}/team`, A, { usernames: [d.username], member: true })

  const group = (cedula) => as(V, 'GET', `/campaign-verify/${S.id}/group?cedula=${cedula}&kind=address`)
  expect((await group(a1.cedula)).data.total, 'antes, los dos').toBe(2)

  // La campaña de origen quita a uno: ya no está en lo que se verifica
  await ok('DELETE', `/affiliates/${a2.cedula}`, S.admin, { reason: 'repetido' })
  const removed = await group(a2.cedula)
  expect(removed.status, 'el quitado no se puede consultar').toBe(404)
  expect(JSON.stringify(removed.data)).not.toContain(address)
  const left = await group(a1.cedula)
  expect(left.data.total, 'y ya no cuenta').toBe(1)
  expect(left.data.rows.map((r) => r.cedula)).toEqual([a1.cedula])
})

test('[dat-soporte-eliminado] El afiliado que elimina el Super Admin como soporte queda «lo eliminó Soporte de EVE» (n.º 36)', async () => {
  const support = await ok('POST', `/platform/campaigns/${camp.id}/enter`, 'superadmin')
  const superUser = claims(support.access_token).imp
  expect(superUser, 'el pase de soporte dice quién entró').toBeTruthy()

  const gone = await makeAffiliate(F, 21, l1.cedula, { as: A })
  expect((await as(support.access_token, 'DELETE', `/affiliates/${gone.cedula}`, { reason: 'repetido' })).status).toBeLessThan(300)
  const removedBy = sqlCopy(`SELECT "removedByName" FROM ${schema()}.affiliate_removals WHERE "personCedula" = '${gone.cedula}'`)
  expect(removedBy).toBe('Soporte de EVE')
  const history = await ok('GET', `/affiliate-removals/person/${gone.cedula}`, A)
  expect(JSON.stringify(history)).not.toContain(superUser)
})

test('[dat-soporte-restaurado] «Restaurado por» en la ficha dice «Soporte de EVE», sin el usuario del Super Admin (n.º 37)', async () => {
  // Solo el Super Admin restaura personas: en la ficha, sea cual sea lo guardado, sale «Soporte de EVE»
  const superUser = 'super.qa.restaura'
  const back = await makeAffiliate(F, 22, l1.cedula, { as: A })
  sqlCopy(
    `UPDATE ${schema()}.persons SET "restoredAt" = now(), "restoredFrom" = 'Respaldo QA', "restoredBy" = '${superUser}' WHERE cedula = '${back.cedula}'`,
  )
  const detail = await ok('GET', `/lookup/person/${back.cedula}`, A)
  expect(detail.restored).toMatchObject({ from: 'Respaldo QA', by: 'Soporte de EVE' })
  expect(JSON.stringify(detail)).not.toContain(superUser)
})

test('[dat-foto-ajena] Un líder no puede saber si un afiliado de otro líder tiene foto (n.º 38)', async () => {
  const leader = await accountFor(A, l1.cedula, 'leader')
  const other = await makeAffiliate(F, 31, l2.cedula, { as: A })
  const r = await as(leader.token, 'GET', `/affiliates/${other.cedula}/photo-url`)
  expect(r.status, 'de otro líder: no es suyo, tenga o no foto').toBe(403)
  expect(r.data?.message).toBe('Este afiliado no pertenece a tu lista')
  // De uno suyo sin foto: sigue diciendo que no tiene
  const mine = await makeAffiliate(F, 32, l1.cedula, { as: A })
  const own = await as(leader.token, 'GET', `/affiliates/${mine.cedula}/photo-url`)
  expect(own.status).toBe(400)
  expect(own.data?.message).toBe('Este afiliado no tiene foto')
})

test('[dat-manifiesto] El archivo para instalar la app no le dice a nadie la dirección neutra (n.º 39)', async () => {
  const before = (await ok('GET', '/platform/neutral-address', 'superadmin')).neutralHost
  const neutral = `registro-${RUN}.example.org`
  const manifest = (headers = {}, extra = '') =>
    fetch(`${API_URL}/look/manifest.webmanifest?name=Agenda${extra}`, { headers }).then(async (r) => ({ status: r.status, text: await r.text() }))
  try {
    await ok('PATCH', '/platform/neutral-address', 'superadmin', { neutralHost: neutral })
    // Sin decir desde dónde se pide: no la cuenta
    const blind = await manifest()
    expect(blind.status, 'sin saber desde dónde').toBe(400)
    expect(blind.text).not.toContain(neutral)
    // La app la pide desde su dirección (el navegador lo dice, o va en la dirección del archivo): sirve
    const fromApp = await manifest({ origin: APP_URL })
    expect(fromApp.status).toBe(200)
    expect(JSON.parse(fromApp.text).start_url).toBe(`${APP_URL}/`)
    const fromNeutral = await manifest({}, `&from=${encodeURIComponent(`https://${neutral}`)}`)
    expect(fromNeutral.status, 'quien ya está en la dirección neutra').toBe(200)
    expect(JSON.parse(fromNeutral.text).start_url).toBe(`https://${neutral}/`)
    const fromElsewhere = await manifest({}, `&from=${encodeURIComponent('https://otro-sitio.example.org')}`)
    expect(fromElsewhere.status, 'otra dirección cualquiera, no').toBe(400)
  } finally {
    await ok('PATCH', '/platform/neutral-address', 'superadmin', { neutralHost: before ?? '' })
  }
})
