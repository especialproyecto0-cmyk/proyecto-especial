import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { PRIVATE, RUN, enterWith, expectHealthy, loginAs, makeCampaign, ok, sqlCopy } from '../lib.mjs'

// Cuentas y permisos (los «por validar» 1 a 3 de la pasada 1 de la fase 4 de seguridad; docs/contexto.md, punto 53),
// en campañas nuevas de la copia: lo que debe pasar. Maneja el código de seguridad y pases: sin capturas, ni videos,
// ni trazas. Cada prueba va por su lado.
test.use(PRIVATE)

const as = (token, method, path, body) => request(method, path, { token, body })
const clearCodeAttempts = (id) => sqlCopy(`DELETE FROM public.login_attempts WHERE key LIKE '%codigo-seguridad:${Number(id)}:%'`)

// Una campaña con su Visor (con su sesión)
async function withVisor(label) {
  const C = await makeCampaign(label)
  const visor = await ok('POST', '/users/visores', C.admin, { firstName: 'VERA', lastName: `VISORA ${RUN}` })
  const login = await loginAs(visor.username, visor.password)
  return { C, visor, V: { token: login.body.access_token } }
}

test('[val-visor-clave] Cambiarle la contraseña al Visor pide el código de seguridad (sus notas son privadas)', async () => {
  const { C, visor, V } = await withVisor('QA VISOR CLAVE')
  await ok('POST', '/notebook/notes', V, { text: `Nota privada ${RUN}` })
  try {
    // Una por una, sin el código: no
    const one = await as(C.admin.token, 'PATCH', `/users/by-cedula/${visor.personCedula}/reset-password`, {})
    expect(one.status, 'sin el código no le cambia la contraseña').toBe(400)
    // Varias a la vez: el Visor no entra (como el Admin)
    const [many] = await ok('POST', '/users/bulk-reset-password', C.admin, { cedulas: [visor.personCedula] })
    expect(many.success, 'en bloque no entra').toBe(false)
    expect(many.password, 'no sale contraseña nueva').toBeUndefined()
    expect((await loginAs(visor.username, visor.password)).status, 'su contraseña sigue igual').toBeLessThan(300)
    // Con el código, sí
    const withCode = await as(C.admin.token, 'PATCH', `/users/by-cedula/${visor.personCedula}/reset-password`, { specialCode: C.code })
    expect(withCode.status).toBeLessThan(300)
  } finally {
    clearCodeAttempts(C.id)
  }
})

test('[val-visor-recuperar] Recuperar la cuenta eliminada de un Visor (con contraseña nueva) pide el código', async () => {
  const { C, visor } = await withVisor('QA VISOR RECUPERAR')
  await ok('DELETE', `/users/by-cedula/${visor.personCedula}`, C.admin)
  const removed = await ok('GET', '/users/removed?limit=50', C.admin)
  const row = removed.rows.find((r) => r.username === visor.username)
  expect(row, 'está en Eliminados').toBeTruthy()
  try {
    const noCode = await as(C.admin.token, 'POST', `/users/removed/${row.id}/recover`, {})
    expect(noCode.status, 'sin el código no la recupera').toBe(400)
    const withCode = await as(C.admin.token, 'POST', `/users/removed/${row.id}/recover`, { specialCode: C.code })
    expect(withCode.status).toBeLessThan(300)
  } finally {
    clearCodeAttempts(C.id)
  }
})

test('[val-auxiliar] El auxiliar no borra contactos del Visor, y con el Visor suspendido no usa la libreta', async () => {
  const { C, visor, V } = await withVisor('QA AUXILIAR')
  const visorId = (await ok('GET', '/visor-aux', C.admin)).visors.find((v) => v.username === visor.username).id
  await ok('POST', '/visor-aux', C.admin, { visor: visorId, name: 'Ana Auxiliar' })
  const aux = (await ok('GET', '/visor-aux', C.admin)).visors.find((v) => v.id === visorId).auxiliaries[0]
  const X = { token: (await loginAs(aux.username, aux.password)).body.access_token }

  // Un contacto del Visor que vino de una reunión suya
  const startsAt = new Date(Date.now() + 2 * 86400_000).toISOString()
  const mine = await ok('POST', '/notebook/meetings', V, { name: `Reunión del Visor ${RUN}`, place: 'Sede', startsAt, groups: {} })
  const guest = await ok('POST', `/notebook/meetings/${mine.meeting.id}/guests`, V, {
    clientId: `g${RUN}visor`,
    name: 'Invitada del Visor',
  })
  const guestId = guest.id ?? guest.guest?.id
  const visorContacts = () =>
    Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(C.id)}.notebook_contacts WHERE "guestId" = ${Number(guestId)}`))
  expect(visorContacts(), 'el Visor tiene ese contacto').toBe(1)

  // El auxiliar, desde una reunión suya, «quita» a esa invitada
  const own = await ok('POST', '/notebook/meetings', X, { name: `Reunión del auxiliar ${RUN}`, place: 'Sede', startsAt, groups: {} })
  await as(X.token, 'DELETE', `/notebook/meetings/${own.meeting.id}/guests/${guestId}`)
  expect(visorContacts(), 'el contacto del Visor sigue').toBe(1)

  // Con el Visor suspendido, el auxiliar no busca gente ni ve caras
  await ok('POST', '/users/suspend', C.admin, { cedulas: [visor.personCedula] })
  expect((await as(X.token, 'GET', '/notebook/pick?kind=person&q=vera')).status, 'buscar').toBe(403)
  expect((await as(X.token, 'POST', '/notebook/faces', { cedulas: [visor.personCedula] })).status, 'las caras').toBe(403)
})

test('[val-cupo] Pedidos a la vez no pasan el cupo de digitadores', async () => {
  const C = await makeCampaign('QA CUPO')
  await ok('PATCH', `/platform/campaigns/${C.id}/digitizer-quota`, 'superadmin', { quota: 2 })
  const tries = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      as(C.admin.token, 'POST', '/digitizers', { firstName: `DIGITA ${i}`, lastName: `CUPO ${RUN}`, scope: { affiliates: true } }),
    ),
  )
  expect(tries.filter((r) => r.status < 300).length, 'solo los del cupo').toBe(2)
  expect(Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(C.id)}.users WHERE role = 'digitador'`))).toBe(2)
})

test('[val-visor-pantalla] En Credenciales, al Visor se le da contraseña nueva y se recupera con el código, en una ventana de la app', async ({
  page,
}) => {
  const { C, visor } = await withVisor('QA VISOR PANTALLA')
  try {
    const w = await enterWith(page, C.admin.token, C.admin.user)
    await page.goto('/#/credenciales')
    const row = page.getByRole('row', { name: /VERA VISORA/i })
    await row.getByRole('button', { name: 'Restablecer' }).click()
    const ask = page.getByRole('dialog', { name: '¿Contraseña nueva para el Visor?' })
    await expect(ask).toContainText('sus notas, que son privadas')
    const code = ask.getByLabel('Código de seguridad de la campaña')
    await code.fill('no-es-el-codigo')
    await ask.getByRole('button', { name: 'Dar contraseña nueva' }).click()
    await expect(ask.getByRole('alert')).toContainText('Código de seguridad incorrecto')
    await code.fill(C.code)
    await ask.getByRole('button', { name: 'Dar contraseña nueva' }).click()
    await expect(ask).toHaveCount(0)
    await expect(page.getByText(visor.username).first()).toBeVisible()

    // Eliminada, se recupera con el código
    await ok('DELETE', `/users/by-cedula/${visor.personCedula}`, C.admin)
    await page.reload()
    await page
      .locator('main')
      .getByRole('button', { name: /^Eliminados/ })
      .click()
    await page
      .getByRole('row', { name: /VERA VISORA/i })
      .getByRole('button', { name: 'Recuperar' })
      .click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Lo pide porque con su contraseña nueva se leen sus notas')
    const recover = dialog.getByRole('button', { name: 'Recuperar y darle contraseña' })
    await expect(recover, 'sin el código no deja').toBeDisabled()
    await dialog.getByLabel('Código de seguridad de la campaña').fill(C.code)
    await recover.click()
    await expect(dialog.getByText(/ya puede entrar/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Listo', exact: true }).click()
    await expectHealthy(page, w, { allowRejected: [/reset-password/] })
  } finally {
    clearCodeAttempts(C.id)
  }
})
