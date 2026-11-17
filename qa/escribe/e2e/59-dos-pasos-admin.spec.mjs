import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { APP_URL, QA_DIR } from '../../lib/env.mjs'
import { request } from '../../lib/api.mjs'
import { stepAt, totpCode } from '../../lib/totp.mjs'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, closeNotice, enterAs, expectHealthy, makeCampaign, ok, RUN, sqlCopy, watch } from '../lib.mjs'

// Verificación en dos pasos del Admin de campaña (docs/contexto.md, punto 48), en campañas que crea la
// prueba en la copia: el Super Admin la prende, el Admin la activa al entrar, entra con el código
// (cada vez: no hay «recordar este equipo»), cerrar sesiones pide el código, y el Super Admin se la quita
// o la apaga con su propio código (un Super Admin que existe solo en la copia: el de qa/.env.qa no
// gasta sus códigos). Sin capturas ni trazas (PRIVATE): la pantalla del Super Admin muestra los
// códigos de seguridad de las campañas.

test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const bcrypt = createRequire(join(QA_DIR, '..', 'backend-eve', 'package.json'))('bcrypt')
const post = async (path, body, token) => request('POST', path, { body, token })
const patch = async (path, body, token) => request('PATCH', path, { body, token })

// Un código de la app que no se haya usado (cada uno vale una sola vez: si hace falta, espera el siguiente)
async function freshCode(who) {
  const wait = () => new Promise((r) => setTimeout(r, 500))
  while (stepAt() <= who.lastStep || Date.now() % 30_000 > 28_000) await wait()
  who.lastStep = stepAt()
  return totpCode(who.secret)
}

// Un Super Admin nuevo, solo en la copia, con su verificación ya activa: { token, secret, … }
async function makeSuperadmin() {
  const sa = { username: `qa.sa.adm2.${RUN}`, password: `Qa-${randomBytes(9).toString('base64url')}`, lastStep: -1 }
  const hash = await bcrypt.hash(sa.password, 10)
  sqlCopy(`insert into public.platform_admins (username, "passwordHash", name) values ('${sa.username}', '${hash}', 'SUPER ADMIN DE PRUEBA')`)
  const first = await post('/auth/login', { username: sa.username, password: sa.password })
  sa.secret = (await post('/auth/login/setup', { ticket: first.data.ticket })).data.secret
  const done = await post('/auth/login/setup/confirm', { ticket: first.data.ticket, code: await freshCode(sa) })
  expect(done.status, 'el Super Admin de prueba activó su verificación').toBeLessThan(300)
  sa.token = done.data.access_token
  return sa
}

const adminOf = (c) => ({ username: c.credentials.username, password: c.credentials.password, lastStep: -1, secret: null })
const login = (a, extra = {}) => post('/auth/login', { username: a.username, password: a.password, ...extra })
const campaignRow = async (sa, id) => (await ok('GET', '/platform/campaigns', { token: sa.token })).find((c) => c.id === id)

test('[adm2-flujo] El Super Admin la prende; el Admin la activa y entra con el código cada vez; quitarla y apagarla piden el código', async () => {
  test.setTimeout(360_000)
  const sa = await makeSuperadmin()
  const c = await makeCampaign('2P ADMIN')
  const admin = adminOf(c)

  // Nace apagada (así la crea la QA) y el Super Admin ve a su Admin
  let row = await campaignRow(sa, c.id)
  expect(row.adminTwoFactor, 'apagada').toBe(false)
  expect(row.admins.map((a) => a.username)).toContain(admin.username)

  // Prenderla no pide código; el Admin queda «pendiente» y al entrar le pide activarla
  expect((await patch(`/platform/campaigns/${c.id}/admin-two-factor`, { on: true }, sa.token)).status, 'prenderla').toBeLessThan(300)
  const first = await login(admin)
  expect(first.data).toMatchObject({ twoFactor: 'setup', who: 'admin' })
  expect(first.data.access_token, 'sin código no hay sesión').toBeUndefined()
  admin.secret = (await post('/auth/login/setup', { ticket: first.data.ticket })).data.secret
  expect((await post('/auth/login/setup/confirm', { ticket: first.data.ticket, code: '000000' })).status, 'un código malo').toBeGreaterThanOrEqual(400)
  const activated = await post('/auth/login/setup/confirm', { ticket: first.data.ticket, code: await freshCode(admin) })
  expect(activated.status, 'activada').toBeLessThan(300)
  expect(activated.data.recoveryCodes, '10 códigos de respaldo').toHaveLength(10)
  expect(activated.data.user.role).toBe('admin')
  row = await campaignRow(sa, c.id)
  expect(row.admins.find((a) => a.username === admin.username).twoFactorAt, 'el Super Admin la ve activa').toBeTruthy()

  // Entrar con el código (cada vez: aunque mande lo de antes para «recordar el equipo», no lo recuerda)
  const second = await login(admin)
  expect(second.data.twoFactor).toBe('code')
  const entered = await post('/auth/login/code', { ticket: second.data.ticket, code: await freshCode(admin), remember: true })
  expect(entered.status).toBeLessThan(300)
  expect(entered.data.trustedDevice, 'no hay ficha de equipo').toBeUndefined()
  expect((await login(admin, { trusted: 'una-ficha-de-antes-que-ya-no-sirve-000' })).data.twoFactor, 'la próxima vez, otra vez el código').toBe('code')
  const token = entered.data.access_token

  // Seguridad de tu cuenta: activa y 10 códigos
  const status = (await request('GET', '/auth/two-factor', { token })).data
  expect(status).toMatchObject({ campaignOn: true, recoveryLeft: 10, recoveryTotal: 10 })
  expect(status.devices, 'sin lista de equipos').toBeUndefined()

  // Entrar con un código de respaldo: le quedan 9
  const third = await login(admin)
  const backup = await post('/auth/login/code', { ticket: third.data.ticket, code: activated.data.recoveryCodes[0] })
  expect(backup.data.recoveryLeft).toBe(9)

  // Cerrar las otras sesiones pide el código
  expect((await post('/auth/sessions/close-others', {}, token)).status, 'sin código').toBe(400)
  expect((await post('/auth/sessions/close-others', { code: await freshCode(admin) }, token)).status, 'con el código').toBeLessThan(300)
  expect((await request('GET', '/auth/sessions', { token: backup.data.access_token })).status, 'la otra sesión se cerró').toBe(401)

  // Seguridad de tu cuenta: códigos de respaldo nuevos y cambiar de celular (piden el código de ahora)
  const codes = await post('/auth/two-factor/recovery-codes', { code: await freshCode(admin) }, token)
  expect(codes.status, 'códigos nuevos').toBeLessThan(300)
  expect(codes.data.recoveryCodes).toHaveLength(10)
  const phone = await post('/auth/two-factor/phone', { code: await freshCode(admin) }, token)
  expect(phone.status, 'empieza el cambio de celular').toBeLessThan(300)
  const next = { ...admin, secret: phone.data.secret, lastStep: -1 }
  expect((await post('/auth/two-factor/phone/confirm', { code: await freshCode(next) }, token)).status, 'el celular nuevo').toBeLessThan(300)
  Object.assign(admin, { secret: next.secret, lastStep: next.lastStep })

  // Lo suyo queda en su Historial (Administración › Historial); lo del Super Admin no le sale (punto 11)
  const mine = (await request('GET', '/history?from=2000-01-01&kind=cuenta', { token })).data.entries.map((e) => e.title)
  expect(mine).toEqual(
    expect.arrayContaining(['Activó la verificación en dos pasos', 'Sacó códigos de respaldo nuevos', 'Cambió el celular de su verificación en dos pasos']),
  )
  expect(mine.join(' | '), 'nada del Super Admin').not.toContain('Prendió la verificación en dos pasos del Admin')
  expect(JSON.stringify(mine), 'nunca los códigos').not.toContain(codes.data.recoveryCodes[0])

  // Quitársela: pide el código del Super Admin; se le cierran las sesiones
  const adminId = row.admins.find((a) => a.username === admin.username).id
  const reset = `/platform/campaigns/${c.id}/admins/${adminId}/two-factor/reset`
  expect((await post(reset, {}, sa.token)).status, 'quitársela sin código').toBe(400)
  expect((await post(reset, { code: await freshCode(sa) }, sa.token)).status, 'quitársela con el código').toBeLessThan(300)
  expect((await request('GET', '/auth/sessions', { token })).status, 'su sesión se cerró').toBe(401)
  expect((await login(admin)).data.twoFactor, 'al entrar la activa otra vez').toBe('setup')
  row = await campaignRow(sa, c.id)
  expect(row.admins.find((a) => a.username === admin.username).twoFactorAt, 'pendiente otra vez').toBeNull()

  // Apagarla: pide el código del Super Admin; después entra solo con la contraseña
  const off = `/platform/campaigns/${c.id}/admin-two-factor`
  expect((await patch(off, { on: false }, sa.token)).status, 'apagarla sin código').toBe(400)
  expect((await patch(off, { on: false, code: '123456' }, sa.token)).status, 'con un código malo').toBe(400)
  expect((await patch(off, { on: false, code: await freshCode(sa) }, sa.token)).status, 'con el código').toBeLessThan(300)
  expect((await login(admin)).data.access_token, 'apagada: entra con la contraseña').toBeTruthy()

  // Todo queda en el Historial de lo delicado de la campaña
  const titles = sqlCopy(`select string_agg(title, ' | ' order by id) from public.sensitive_log where "campaignId" = ${c.id} and kind = 'cuenta'`)
  expect(titles).toContain('Prendió la verificación en dos pasos del Admin')
  expect(titles).toContain('Le quitó la verificación en dos pasos a')
  expect(titles).toContain('Apagó la verificación en dos pasos del Admin')

  // En una Edil también: su Seguridad de tu cuenta pasa el filtro de rutas de la Edil
  const e = await makeCampaign('2P EDIL', { type: 'edil' })
  const edilAdmin = adminOf(e)
  expect((await patch(`/platform/campaigns/${e.id}/admin-two-factor`, { on: true }, sa.token)).status).toBeLessThan(300)
  const edilFirst = await login(edilAdmin)
  edilAdmin.secret = (await post('/auth/login/setup', { ticket: edilFirst.data.ticket })).data.secret
  const edilIn = await post('/auth/login/setup/confirm', { ticket: edilFirst.data.ticket, code: await freshCode(edilAdmin) })
  expect(edilIn.status, 'el Admin de la Edil la activó').toBeLessThan(300)
  const edilStatus = await request('GET', '/auth/two-factor', { token: edilIn.data.access_token })
  expect(edilStatus.status, 'Seguridad de tu cuenta en una Edil').toBe(200)
  expect(edilStatus.data.recoveryLeft).toBe(10)
})

test('[adm2-pantallas] En pantalla: el Super Admin la prende, el Admin la activa y entra con el código cada vez', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000)
  const c = await makeCampaign('2P PANTALLA')
  const admin = adminOf(c)

  // Super Admin › Campañas: el interruptor de la campaña
  const w = watch(page)
  await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  const sw = page.getByRole('switch', { name: `Verificación en dos pasos del Admin en ${c.name}` })
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  await sw.click()
  expect(await closeNotice(page)).toContain('la activa con su celular la próxima vez que entre')
  await expect(sw).toHaveAttribute('aria-checked', 'true')
  const card = page.locator('div.shadow').filter({ has: sw })
  await expect(card.getByText('Pendiente: la activa al entrar')).toBeVisible()
  await expectHealthy(page, w)

  // El Admin, en su propio navegador
  const context = await browser.newContext()
  const p = await context.newPage()
  const wa = watch(p)
  const typeLogin = async () => {
    // (un navegador aparte no trae la dirección de la configuración)
    await p.goto(`${APP_URL}/`)
    await p.locator('#login-user').fill(admin.username)
    await p.locator('#login-pass').fill(admin.password)
    await p.locator('button[type=submit]').click()
  }
  const inside = () => expect(p.getByRole('button', { name: 'Seguridad de tu cuenta' })).toBeVisible({ timeout: 30_000 })
  const logout = async () => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click()
    await p.getByRole('button', { name: 'Cerrar sesión' }).last().click()
    await expect(p.locator('#login-pass')).toBeVisible()
  }

  // Activarla: QR, clave a mano, primer código (se envía solo) y los 10 códigos
  await typeLogin()
  await expect(p.getByRole('heading', { name: 'Protege tu cuenta de Admin' })).toBeVisible()
  await expect(p.getByText('El Super Admin pidió que esta campaña use la verificación en dos pasos.', { exact: false })).toBeVisible()
  await p.getByRole('button', { name: '¿No puedes escanear? Escribe la clave a mano' }).click()
  admin.secret = (await p.locator('b[data-secret]').innerText()).replace(/\s/g, '')
  await p.getByLabel('Escribe el código que te muestra la app').fill(await freshCode(admin))
  await expect(p.getByText('Listo: la verificación en dos pasos quedó activa.')).toBeVisible()
  await expect(p.locator('li').filter({ hasText: /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/ })).toHaveCount(10)
  await p.getByText('Ya los guardé en un lugar seguro, fuera del celular.').click()
  await p.getByRole('button', { name: 'Entrar a EVE' }).click()
  await inside()

  // Entrar con el código (con los 6 números se envía solo); no hay «No pedirlo en este equipo»
  for (let i = 0; i < 2; i++) {
    await logout()
    await typeLogin()
    await expect(p.getByRole('heading', { name: 'Verificación en dos pasos' })).toBeVisible()
    await expect(p.getByText(/No pedirlo en este equipo/)).toHaveCount(0)
    await p.getByLabel('Código', { exact: true }).fill(await freshCode(admin))
    await inside()
  }

  // Seguridad de tu cuenta: activa, los códigos que quedan y sin lista de equipos
  await p.getByRole('button', { name: 'Seguridad de tu cuenta' }).click()
  await expect(p.getByText('te pide el código cada vez que entras', { exact: false })).toBeVisible()
  await expect(p.getByText('Te quedan 10 de 10.', { exact: false })).toBeVisible()
  await expect(p.getByText('Equipos donde no te pide el código')).toHaveCount(0)
  await p.getByRole('button', { name: 'Listo', exact: true }).click()
  await expectHealthy(p, wa)
  await context.close()
})
