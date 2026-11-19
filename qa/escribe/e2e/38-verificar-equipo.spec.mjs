import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { request } from '../../lib/api.mjs'
import { PRIVATE, RUN, loginAs, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, sqlCopy } from '../lib.mjs'
const XLSX = createRequire(new URL('../../../backend-eve/package.json', import.meta.url))('xlsx')

// Verificar otra campaña en equipo (servidor): el admin de la campaña destino escoge a su equipo; a
// cada verificador le llega su paquete solo (los coordinadores con sus líderes primero, después los
// afiliados de cada líder) sin repetir; «Ver los N», corregir en la celda, decidir varios, liberar
// paquetes, «A mano» con un coordinador fijo; la campaña de origen ve el resumen, lo que no entró
// (y pide revisarlo) y lo que entró; integrar como trabajo del servidor. Campañas nuevas en la copia.

test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 38
const S = {} // origen
const D = {} // destino
const p = {} // gente del origen
const V = [] // verificadores del destino

const as = (session) => ({ token: session.token })
const call = (method, path, who, body) => request(method, path, { ...as(who), body })
const pending = (v) => ok('GET', `/campaign-verify/${S.id}/pending`, v)
const cedulas = (list) => list.rows.map((r) => r.cedula).sort()
const sorted = (...people) => people.map((x) => x.cedula).sort()

test.beforeAll(async () => {
  Object.assign(S, await makeCampaign('QA EQUIPO ORIGEN'))
  Object.assign(D, await makeCampaign('QA EQUIPO DESTINO'))
  await ok('POST', '/groups', S.admin, { code: `E${RUN}`, name: `GRUPO EQUIPO ${RUN}` })
  p.c1 = await makeCoordinator(F, 1, { as: S.admin, firstName: 'COORD A' })
  p.l1 = await makeLeader(F, 2, p.c1.cedula, { as: S.admin, firstName: 'LIDER A1' })
  p.l2 = await makeLeader(F, 3, p.c1.cedula, { as: S.admin, firstName: 'LIDER A2' })
  // Dos con la misma dirección y el mismo celular; uno «repetido» que se pedirá revisar; uno fallecido
  p.a1 = await makeAffiliate(F, 4, p.l1.cedula, { as: S.admin, firstName: 'MISMA DIR UNO', address: 'CRA 12 # 34-56', phone: '3104567890' })
  p.a2 = await makeAffiliate(F, 5, p.l1.cedula, { as: S.admin, firstName: 'MISMA DIR DOS', address: 'CRA 12 # 34-56', phone: '3104567890' })
  p.a3 = await makeAffiliate(F, 6, p.l1.cedula, { as: S.admin, firstName: 'FALLECIDO' })
  p.a4 = await makeAffiliate(F, 7, p.l2.cedula, { as: S.admin, firstName: 'DE A2' })
  p.c2 = await makeCoordinator(F, 8, { as: S.admin, firstName: 'COORD B' })
  p.l3 = await makeLeader(F, 9, p.c2.cedula, { as: S.admin, firstName: 'LIDER B1' })
  p.a5 = await makeAffiliate(F, 10, p.l3.cedula, { as: S.admin, firstName: 'DE B1' })
  // Dos verificadores y un digitador sin «Verificar» en el destino
  await ok('PATCH', `/platform/campaigns/${D.id}/digitizer-quota`, 'superadmin', { quota: 3 })
  for (const [i, scope] of [
    [1, { verify: true }],
    [2, { verify: true }],
    [3, { affiliates: true }],
  ]) {
    const d = await ok('POST', '/digitizers', D.admin, { firstName: `VERIFICADOR ${i}`, lastName: `EQUIPO ${RUN}`, scope })
    const login = await loginAs(d.username, d.password)
    V.push({ username: d.username, token: login.body.access_token, user: login.body.user })
  }
  await ok('PATCH', '/platform/verify', 'superadmin', { sourceId: S.id, destinationId: D.id, enabled: true })
})

test('[sup-verificar-equipo] El admin del destino escoge su equipo y a cada uno le llega su paquete, sin repetir', async () => {
  // El admin del destino ve la campaña que se verifica; el del origen no puede ver el reparto
  expect((await ok('GET', '/campaign-verify-team', D.admin)).sources).toEqual([{ sourceId: S.id, name: S.name }])
  expect((await call('GET', `/campaign-verify-team/${S.id}`, S.admin)).status, 'otra campaña no ve el reparto').toBe(404)
  let overview = await ok('GET', `/campaign-verify-team/${S.id}`, D.admin)
  expect(overview.mode).toBe('team')
  expect(overview.idleDays).toBe(2)
  expect(overview.verifiers.map((v) => v.username).sort(), 'solo los que tienen «Verificar»').toEqual([V[0].username, V[1].username].sort())
  expect((await call('PATCH', `/campaign-verify-team/${S.id}/team`, D.admin, { usernames: [V[2].username], member: true })).status).toBe(
    400,
  )

  // Sin estar en el equipo, el verificador no la ve
  expect((await ok('GET', '/campaign-verify/sources', V[0])).sources).toEqual([])
  expect((await call('GET', `/campaign-verify/${S.id}/pending`, V[0])).status).toBe(403)
  await ok('PATCH', `/campaign-verify-team/${S.id}/team`, D.admin, { usernames: [V[0].username, V[1].username], member: true })
  expect((await ok('GET', '/campaign-verify/sources', V[0])).sources.map((s) => s.sourceId)).toEqual([S.id])

  // Primero los coordinadores con sus líderes: uno a cada uno, sin repetir
  const first = await pending(V[0])
  expect(first.packet.coordinatorName).toContain('COORD A')
  expect(first.packet.leaderName).toBeNull()
  expect(cedulas(first), 'COORD A y sus dos líderes').toEqual(sorted(p.c1, p.l1, p.l2))
  const second = await pending(V[1])
  expect(cedulas(second), 'al otro le llega COORD B con su líder').toEqual(sorted(p.c2, p.l3))
  // Pedirlo otra vez trae el mismo paquete (no aparta otro)
  expect(cedulas(await pending(V[0]))).toEqual(sorted(p.c1, p.l1, p.l2))

  // Decide uno y dos de una vez: terminado el paquete, le llega el siguiente (los afiliados de un líder)
  await ok('POST', `/campaign-verify/${S.id}/records/${p.c1.cedula}`, V[0], { decision: 'ok' })
  const many = await ok('POST', `/campaign-verify/${S.id}/decide`, V[0], { cedulas: [p.l1.cedula, p.l2.cedula], decision: 'ok' })
  expect(many.decided).toBe(2)
  const next = await pending(V[0])
  expect(next.packet.leaderName).toContain('LIDER A1')
  expect(cedulas(next)).toEqual(sorted(p.a1, p.a2, p.a3))
  expect(next.packet).toMatchObject({ total: 3, done: 0 })

  // El admin ve el paquete de cada uno
  overview = await ok('GET', `/campaign-verify-team/${S.id}`, D.admin)
  const v0 = overview.verifiers.find((v) => v.username === V[0].username)
  expect(v0).toMatchObject({ inTeam: true, today: 3, total: 3 })
  expect(v0.packet).toMatchObject({ total: 3, done: 0 })
  expect(v0.packet.leaderName).toContain('LIDER A1')
})

test('[car-verificar-ver-los-n] «Ver los N», corregir en la celda y deshacer, y decidir varios', async () => {
  // Los avisos usan los números de la campaña destino: con los de fábrica (celular desde 3), dos con
  // el mismo celular no avisan; con 2, sí. Y nunca «No está en el censo» (el cruce es después)
  const kinds = async (cedula) =>
    (await ok('GET', `/campaign-verify/${S.id}/records/${cedula}`, V[0])).record.alerts.map((x) => `${x.kind}:${x.count ?? ''}`)
  expect(await kinds(p.a1.cedula)).not.toContain('phone:2')
  expect((await kinds(p.a1.cedula)).some((k) => k.startsWith('census'))).toBe(false)
  await ok('PATCH', '/coordinator-access/settings', D.admin, { alerts: { phoneMin: 2 } })
  expect(await kinds(p.a1.cedula)).toContain('phone:2')

  // El grupo con la misma dirección: los dos, con cómo va cada uno
  const group = await ok('GET', `/campaign-verify/${S.id}/group?cedula=${p.a1.cedula}&kind=address`, V[0])
  expect(group.total).toBe(2)
  expect(group.rows.map((r) => r.cedula)).toEqual([p.a1.cedula, p.a2.cedula])
  expect(group.rows.every((r) => r.status === 'pending')).toBe(true)
  expect((await call('GET', `/campaign-verify/${S.id}/group?cedula=${p.a1.cedula}&kind=otra`, V[0])).status).toBe(400)

  // Corregir el celular en la celda: queda en el origen y se puede deshacer
  const phoneOf = (cedula) => sqlCopy(`select phone from campaign_${S.id}.persons where cedula = '${cedula}'`)
  const fixed = await ok('POST', `/campaign-verify/${S.id}/records/${p.a1.cedula}/fix`, V[0], { field: 'phone', value: '3001112233' })
  expect(fixed).toMatchObject({ value: '3001112233', fixed: { phone: '3104567890' } })
  expect(phoneOf(p.a1.cedula)).toBe('3001112233')
  const record = await ok('GET', `/campaign-verify/${S.id}/records/${p.a1.cedula}`, V[0])
  expect(record.record.fixed).toEqual({ phone: '3104567890' })
  await ok('POST', `/campaign-verify/${S.id}/records/${p.a1.cedula}/unfix`, V[0], { field: 'phone' })
  expect(phoneOf(p.a1.cedula), '«Deshacer» lo deja como estaba').toBe('3104567890')
  expect((await call('POST', `/campaign-verify/${S.id}/records/${p.a1.cedula}/fix`, V[0], { field: 'cedula', value: '1' })).status).toBe(
    400,
  )

  // Corregido y aprobado: deshacer la decisión devuelve también lo corregido en la celda
  await ok('POST', `/campaign-verify/${S.id}/records/${p.a1.cedula}/fix`, V[0], { field: 'phone', value: '3009998877' })
  await ok('POST', `/campaign-verify/${S.id}/records/${p.a1.cedula}`, V[0], { decision: 'ok' })
  await ok('POST', `/campaign-verify/${S.id}/records/${p.a1.cedula}/undo`, V[0])
  expect(phoneOf(p.a1.cedula)).toBe('3104567890')

  // Varios a la vez: ✓ los dos de la misma dirección, ✗ el fallecido (con su motivo)
  expect((await call('POST', `/campaign-verify/${S.id}/decide`, V[0], { cedulas: [p.a3.cedula], decision: 'rejected' })).status).toBe(400)
  await ok('POST', `/campaign-verify/${S.id}/decide`, V[0], { cedulas: [p.a3.cedula], decision: 'rejected', reason: 'deceased' })
  await ok('POST', `/campaign-verify/${S.id}/decide`, V[0], { cedulas: [p.a1.cedula], decision: 'ok' })
  await ok('POST', `/campaign-verify/${S.id}/decide`, V[0], { cedulas: [p.a2.cedula], decision: 'rejected', reason: 'duplicate' })
  // Ya decididos: no se vuelven a decidir de a varios
  expect((await call('POST', `/campaign-verify/${S.id}/decide`, V[0], { cedulas: [p.a1.cedula], decision: 'ok' })).status).toBe(409)
  const after = await ok('GET', `/campaign-verify/${S.id}/group?cedula=${p.a1.cedula}&kind=phone`, V[0])
  expect(after.rows.map((r) => r.status)).toEqual(['ok', 'rejected'])
  expect(after.rows[0].mine).toBe(true)
})

test('[sup-verificar-equipo] Liberar paquetes, a los cuántos días vuelven, «A mano» con un coordinador fijo', async () => {
  // Liberar el paquete del otro: vuelve a la bolsa
  const released = await ok('POST', `/campaign-verify-team/${S.id}/release`, D.admin, { username: V[1].username })
  expect(released.released).toBe(2)
  let overview = await ok('GET', `/campaign-verify-team/${S.id}`, D.admin)
  expect(overview.verifiers.find((v) => v.username === V[1].username).packet).toBeNull()

  // Los días se escogen de una lista
  await ok('PATCH', `/campaign-verify-team/${S.id}/settings`, D.admin, { idleDays: 3 })
  expect((await call('PATCH', `/campaign-verify-team/${S.id}/settings`, D.admin, { idleDays: 4 })).status).toBe(400)

  // «A mano»: sin bolsa, solo quien tiene un coordinador fijo
  await ok('PATCH', `/campaign-verify-team/${S.id}/settings`, D.admin, { mode: 'manual' })
  expect((await call('GET', `/campaign-verify/${S.id}/pending`, V[1])).status, 'sin coordinador fijo no recibe').toBe(403)
  await ok('PATCH', `/campaign-verify-team/${S.id}/assignments`, D.admin, { coordinators: [p.c2.cedula], verifierUsername: V[1].username })
  const pinned = await pending(V[1])
  expect(cedulas(pinned), 'su coordinador fijo: COORD B y su líder').toEqual(sorted(p.c2, p.l3))
  overview = await ok('GET', `/campaign-verify-team/${S.id}`, D.admin)
  expect(overview).toMatchObject({ mode: 'manual', idleDays: 3 })
  expect(overview.coordinators.find((c) => c.cedula === p.c2.cedula).verifier).toBe(V[1].username)

  // Otra vez «Solo», y se quita el coordinador fijo
  await ok('PATCH', `/campaign-verify-team/${S.id}/settings`, D.admin, { mode: 'team' })
  await ok('PATCH', `/campaign-verify-team/${S.id}/assignments`, D.admin, { coordinators: [p.c2.cedula], verifierUsername: null })
  // El que no tiene «Verificar» no entra a nada de esto
  expect((await call('GET', `/campaign-verify/${S.id}/pending`, V[2])).status).toBe(403)
  expect((await call('GET', `/campaign-verify-team/${S.id}`, V[0])).status, 'un digitador no ve el reparto').toBe(403)
})

test('[ver-origen-verificacion] La campaña de origen ve el resumen, lo que no entró (y pide revisarlo) y, al integrar, lo que entró', async () => {
  let summary = await ok('GET', '/verify-returns/summary', S.admin)
  expect(summary.destination.name).toBe(D.name)
  expect(summary.totals).toMatchObject({ total: 10, approved: 4, rejected: 2, integrated: 0 })
  expect(summary.reasons.map((r) => [r.reason, r.n, r.reviewable])).toEqual(
    expect.arrayContaining([
      ['deceased', 1, false],
      ['duplicate', 1, true],
    ]),
  )
  expect(summary.coordinators.find((c) => c.cedula === p.c1.cedula)).toMatchObject({ total: 7, approved: 4, rejected: 2, pending: 1 })

  // «No entraron»: con su motivo; el definitivo no se puede pedir revisar
  const rejected = await ok('GET', '/verify-returns/rejected', S.admin)
  expect(rejected.total).toBe(2)
  const dup = rejected.rows.find((r) => r.cedula === p.a2.cedula)
  expect(dup).toMatchObject({ reason: 'duplicate', canReview: true, reasonText: 'Repetido: ya estaba digitado o en la base' })
  expect(JSON.stringify(rejected), 'no dice qué digitador lo decidió').not.toContain('VERIFICADOR')
  expect((await call('POST', `/verify-returns/${p.a3.cedula}/review`, S.admin, { note: 'Sí está vivo' })).status).toBe(409)
  expect((await call('POST', `/verify-returns/${p.a2.cedula}/review`, S.admin, { note: '' })).status).toBe(400)
  await ok('POST', `/verify-returns/${p.a2.cedula}/review`, S.admin, { note: 'No está repetido: es otra persona' })
  // Vuelve al verificador, con la nota
  const back = await ok('GET', `/campaign-verify/${S.id}/records/${p.a2.cedula}`, V[0])
  expect(back.record.review).toMatchObject({ note: 'No está repetido: es otra persona', was: 'Repetido: ya estaba digitado o en la base' })

  // Integrar como trabajo del servidor: responde enseguida y se ve cómo terminó
  const started = await ok('POST', '/platform/integrate/start', 'superadmin', { sourceId: S.id, destinationId: D.id })
  expect(started.started).toBe(true)
  let job
  for (let i = 0; i < 120; i++) {
    const { jobs } = await ok('GET', '/platform/integrate/jobs', 'superadmin')
    job = jobs.find((j) => j.destination.id === D.id)
    if (job && job.state !== 'running') break
    await new Promise((r) => setTimeout(r, 500))
  }
  expect(job.state).toBe('done')
  expect(job.summary).toMatchObject({ newCoordinators: 1, newLeaders: 2 })
  expect(job.summary.newAffiliates).toBeGreaterThanOrEqual(1)

  // Ahora el origen ve lo que entró y dónde quedó
  summary = await ok('GET', '/verify-returns/summary', S.admin)
  expect(summary.totals).toMatchObject({ integrated: 4, approved: 0 })
  const integrated = await ok('GET', '/verify-returns/integrated', S.admin)
  expect(integrated.rows.find((r) => r.cedula === p.a1.cedula).place.kind).toBe('sameLeader')
  const excel = await request('GET', '/verify-returns/export.xlsx?what=integrated', { ...as(S.admin), raw: true })
  expect(excel.status).toBe(200)
  expect(excel.res.headers.get('content-type')).toContain('spreadsheetml')
  // Sale de a partes y comprimido (punto 58): se abre igual, con los 4 que entraron
  const book = XLSX.read(Buffer.from(await excel.res.arrayBuffer()), { type: 'buffer' })
  const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]])
  expect(book.SheetNames[0]).toBe('Entraron')
  expect(rows.map((r) => r['Cédula'])).toContain(p.a1.cedula)
  expect(rows).toHaveLength(4)
})
