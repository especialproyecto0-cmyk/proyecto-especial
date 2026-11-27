import { expect, test } from '@playwright/test'
import { request, superadminLogin } from '../../lib/api.mjs'
import { PRIVATE, RUN, accountFor, cedulaOf, loginAs, makeCampaign, makeCoordinator, makeLeader, ok, sqlCopy } from '../lib.mjs'

// Cuentas y entrada (hallazgos n.º 28 a 32; docs/contexto.md, punto 53, tanda 1), en una campaña nueva de la copia.
// El n.º 33 necesita la llave de los pases del servidor: lo revisan las pruebas del servidor (jwt.strategy.spec.ts).
// Maneja el código de seguridad y pases: sin capturas, ni videos, ni trazas (PRIVATE). Nunca imprime un pase.
// Cada prueba va por su lado (si una falla, las demás corren igual).
test.use(PRIVATE)

const F = 73
const camp = {}
let A // el Admin de la campaña de la prueba
let c, l1

const schema = () => `campaign_${Number(camp.id)}`
const count = (sql) => Number(sqlCopy(sql))
const as = (token, method, path, body) => request(method, path, { token, body })
const generate = (personCedula, role) => ok('POST', '/users/bulk-generate', A, { candidates: [{ personCedula, role }] })
// Lo que dice un pase, sin la firma: qué sesión lleva
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
const clearCodeAttempts = () => sqlCopy(`DELETE FROM public.login_attempts WHERE key LIKE '%codigo-seguridad:${Number(camp.id)}:%'`)

test.beforeAll(async () => {
  Object.assign(camp, await makeCampaign('QA CUENTAS'))
  A = camp.admin
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
  c = await makeCoordinator(F, 1, { as: A })
  l1 = await makeLeader(F, 2, c.cedula, { as: A })
})

test('[ent-generar-campo] «Generar credenciales» solo crea cuentas de Coordinador y de Líder, y solo para quien lo es (n.º 29)', async () => {
  for (const role of ['admin', 'supervisor', 'viewer', 'pedagogo']) {
    const [r] = await generate(c.cedula, role)
    expect(r, `no crea una cuenta de ${role}`).toMatchObject({ success: false, message: 'Aquí solo se generan cuentas de Coordinador y de Líder.' })
  }
  const [notLeader] = await generate(c.cedula, 'leader')
  expect(notLeader).toMatchObject({ success: false, message: 'No es líder de esta campaña.' })
  const [notCoordinator] = await generate(l1.cedula, 'coordinator')
  expect(notCoordinator).toMatchObject({ success: false, message: 'No es coordinador de esta campaña.' })
  expect(count(`SELECT count(*) FROM ${schema()}.users WHERE "personCedula" IN ('${c.cedula}', '${l1.cedula}')`), 'no se creó nada').toBe(0)

  // Lo de siempre sigue igual
  const [coordinator] = await generate(c.cedula, 'coordinator')
  expect(coordinator).toMatchObject({ success: true, role: 'coordinator' })
  expect((await loginAs(coordinator.username, coordinator.password)).status).toBeLessThan(300)
})

test('[ent-admin-cuentas] Las cuentas de Admin no se eliminan desde la campaña; restablecer la de otro Admin pide el código (n.º 28)', async () => {
  // Otro Admin en la misma campaña (solo el Super Admin crea Admins: aquí se pone directo en la copia)
  const other = { cedula: cedulaOf(F, 9), username: `admin.otro.${RUN}` }
  sqlCopy(`INSERT INTO ${schema()}.persons (cedula, "firstName", "lastName") VALUES ('${other.cedula}', 'ADMIN', 'OTRO ${RUN}')`)
  sqlCopy(`INSERT INTO ${schema()}.users ("personCedula", username, "passwordHash", role) VALUES ('${other.cedula}', '${other.username}', '-', 'admin')`)

  for (const [cedula, who] of [
    [other.cedula, 'otro Admin'],
    [A.user.personCedula, 'él mismo'],
  ]) {
    const r = await as(A.token, 'DELETE', `/users/by-cedula/${cedula}`)
    expect(r.status, `no elimina a ${who}`).toBe(403)
    expect(r.data?.message).toBe('Las cuentas de Admin no se eliminan desde la campaña.')
  }
  expect(count(`SELECT count(*) FROM ${schema()}.users WHERE role = 'admin'`), 'los dos Admin siguen').toBe(2)

  try {
    const noCode = await as(A.token, 'PATCH', `/users/by-cedula/${other.cedula}/reset-password`, {})
    expect(noCode.status, 'sin el código no le cambia la clave').toBe(400)
  } finally {
    clearCodeAttempts()
  }
  expect((await as(A.token, 'GET', '/users')).status, 'el Admin sigue adentro').toBeLessThan(300)
})

test('[ent-pase-cuenta] Si se elimina una cuenta y se crea otra con el mismo usuario, el pase de la vieja no vuelve a servir (n.º 30)', async () => {
  const first = await accountFor(A, l1.cedula, 'leader')
  expect((await as(first.token, 'PATCH', '/users/heartbeat')).status, 'el pase sirve').toBeLessThan(300)
  await ok('DELETE', `/users/by-cedula/${l1.cedula}`, A)
  expect((await as(first.token, 'PATCH', '/users/heartbeat')).status, 'eliminada, no sirve').toBe(401)

  const again = await accountFor(A, l1.cedula, 'leader')
  expect(again.username, 'la cuenta nueva tiene el mismo usuario').toBe(first.username)
  expect((await as(first.token, 'PATCH', '/users/heartbeat')).status, 'el pase de la cuenta eliminada no revive').toBe(401)
  expect((await as(again.token, 'PATCH', '/users/heartbeat')).status, 'el de la nueva sí sirve').toBeLessThan(300)
})

test('[ent-codigo-aparte] Lo que se escribe al entrar no le pone pausa al código de seguridad de un Admin (n.º 31)', async () => {
  const typed = `codigo-seguridad:${Number(camp.id)}:${A.user.username}`
  const accounts = count(`SELECT count(*) FROM ${schema()}.users`)
  try {
    for (let i = 0; i < 6; i++) expect([401, 429], 'entrar con ese «usuario» no sirve').toContain((await loginAs(typed, 'no-es-la-clave')).status)
    const wrong = await as(A.token, 'POST', '/users/delete-all-access', { specialCode: 'no-es-el-codigo' })
    expect(wrong.status, 'el código no quedó en pausa: solo dice que está mal').toBe(400)
    expect(wrong.data?.attemptsLeft).toBe(4)
  } finally {
    clearCodeAttempts()
  }
  expect(count(`SELECT count(*) FROM ${schema()}.users`), 'con el código mal no borró ninguna cuenta').toBe(accounts)
})

test('[ent-sesion-vence] Vencida la sesión del Super Admin, ni su pase ni el de «Entrar como soporte» sirven (n.º 32)', async () => {
  // Una sesión del Super Admin solo para esta prueba (la de la QA sigue)
  const sa = await superadminLogin()
  const { sid } = claims(sa.token)
  expect(sid, 'el pase lleva su sesión').toMatch(/^[0-9a-f-]{36}$/)
  const support = await ok('POST', `/platform/campaigns/${camp.id}/enter`, { token: sa.token })
  expect((await as(support.access_token, 'GET', '/users')).status, 'el soporte entra').toBeLessThan(300)

  // Pasan las 8 horas de la sesión (sin cerrarla)
  sqlCopy(`UPDATE public.login_sessions SET "expiresAt" = now() - interval '1 minute' WHERE id = '${sid}'`)
  expect((await as(sa.token, 'GET', '/platform/campaigns')).status, 'el pase del Super Admin ya no sirve').toBe(401)
  expect((await as(support.access_token, 'GET', '/users')).status, 'el de soporte tampoco').toBe(401)
})
