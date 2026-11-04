import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { APP_URL, QA_DIR } from '../../lib/env.mjs'
import { request } from '../../lib/api.mjs'
import { stepAt, totpCode } from '../../lib/totp.mjs'
import { settle } from '../../e2e/lib.mjs'
import { PRIVATE, RUN, closeNotice, enterWith, expectHealthy, sqlCopy, watch } from '../lib.mjs'

// La verificación en dos pasos del Super Admin, con Super Admins que existen solo en la copia (el de
// qa/.env.qa no se toca): activarla al entrar por primera vez, entrar con un código de respaldo,
// códigos equivocados (y la pausa) y Seguridad (cerrar las otras sesiones, cambiar de celular y
// generar códigos nuevos). Sin capturas ni trazas (PRIVATE).

test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const bcrypt = createRequire(join(QA_DIR, '..', 'backend-eve', 'package.json'))('bcrypt')

// Un Super Admin nuevo, solo en la copia
async function makeSuperadmin(label) {
  const username = `qa.sa.${label}.${RUN}`
  const password = `Qa-${randomBytes(9).toString('base64url')}`
  const hash = await bcrypt.hash(password, 10)
  sqlCopy(`insert into public.platform_admins (username, "passwordHash", name) values ('${username}', '${hash}', 'SUPER ADMIN DE PRUEBA')`)
  return { username, password, secret: null, codes: [], lastStep: -1 }
}

// Un código de la app que no se haya usado (cada uno vale una sola vez: si hace falta, espera el siguiente)
async function freshCode(sa) {
  const wait = () => new Promise((r) => setTimeout(r, 500))
  while (stepAt() <= sa.lastStep || Date.now() % 30_000 > 28_000) await wait()
  sa.lastStep = stepAt()
  return totpCode(sa.secret)
}

const post = async (path, body, token) => request('POST', path, { body, token })
// Entrar por la API: usuario y contraseña, y luego el código (de la app o de respaldo)
async function apiLogin(sa, code) {
  const first = await post('/auth/login', { username: sa.username, password: sa.password })
  if (first.data?.twoFactor !== 'code') return first
  return post('/auth/login/code', { ticket: first.data.ticket, code })
}
// Activarla por la API (para las pruebas que no son de la activación)
async function activateByApi(sa) {
  const first = await post('/auth/login', { username: sa.username, password: sa.password })
  expect(first.data?.twoFactor, 'pide activarla').toBe('setup')
  const setup = await post('/auth/login/setup', { ticket: first.data.ticket })
  sa.secret = setup.data.secret
  const done = await post('/auth/login/setup/confirm', { ticket: first.data.ticket, code: await freshCode(sa) })
  expect(done.status, 'activada').toBeLessThan(300)
  sa.codes = done.data.recoveryCodes
  return done.data
}

async function typeLogin(page, sa) {
  await page.goto('/')
  await page.locator('#login-user').fill(sa.username)
  await page.locator('#login-pass').fill(sa.password)
  await page.locator('button[type=submit]').click()
}
// Los 6 números de la app se envían solos al completarlos; el de respaldo, con el botón
async function typeCode(page, code, { backup = false, submit = 'Entrar' } = {}) {
  if (backup) await page.getByRole('button', { name: '¿No tienes el celular? Usa un código de respaldo' }).click()
  await page.getByLabel(backup ? 'Código de respaldo' : 'Código', { exact: true }).fill(code)
  if (backup) await page.getByRole('button', { name: submit, exact: true }).click()
}
const panel = (page) => expect(page.getByRole('heading', { name: 'Campañas', level: 1 })).toBeVisible({ timeout: 30_000 })

const SA1 = {}

test('[sup-2fa-activar] Al entrar por primera vez pide activarla: QR, clave a mano, primer código y 10 códigos de respaldo', async ({
  page,
}) => {
  Object.assign(SA1, await makeSuperadmin('activar'))
  const w = watch(page)
  await typeLogin(page, SA1)
  await expect(page.getByRole('heading', { name: 'Protege tu cuenta de Super Admin' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Código QR para agregar EVE a la app de autenticación' })).toBeVisible()
  await page.getByRole('button', { name: '¿No puedes escanear? Escribe la clave a mano' }).click()
  await expect(page.getByText('Tipo: basada en el tiempo')).toBeVisible()
  SA1.secret = (await page.locator('b[data-secret]').innerText()).replace(/\s/g, '')
  expect(SA1.secret.length, 'la clave para escribir a mano').toBeGreaterThanOrEqual(16)

  // (se envía solo al completar los 6 números)
  await page.getByLabel('Escribe el código que te muestra la app').fill(await freshCode(SA1))

  // Los 10 códigos de respaldo: no sigue sin marcar «Ya los guardé»
  await expect(page.getByRole('heading', { name: 'Guarda tus códigos de respaldo' })).toBeVisible()
  const codes = page.locator('li').filter({ hasText: /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/ })
  await expect(codes).toHaveCount(10)
  SA1.codes = await codes.allInnerTexts()
  const go = page.getByRole('button', { name: 'Entrar a EVE' })
  await expect(go).toBeDisabled()
  await page.getByText('Ya los guardé en un lugar seguro, fuera del celular.').click()
  await go.click()
  await panel(page)
  await expectHealthy(page, w)
})

test('[sup-2fa-respaldo] Entra con un código de respaldo: avisa cuántos quedan, no vale dos veces y con 3 o menos avisa', async ({
  page,
}) => {
  test.skip(!SA1.secret, 'necesita la activación de [sup-2fa-activar]')
  const w = watch(page)
  await typeLogin(page, SA1)
  await expect(page.getByRole('heading', { name: 'Verificación en dos pasos' })).toBeVisible()
  await typeCode(page, SA1.codes[0], { backup: true })
  expect(await closeNotice(page, /^Entendido$/)).toMatch(/Entraste con un código de respaldo.*Te quedan 9 códigos de respaldo/)
  await panel(page)

  // El mismo código otra vez no sirve
  expect((await apiLogin(SA1, SA1.codes[0])).status, 'el mismo código de respaldo, otra vez').toBe(401)

  // Gastando más (por la API) hasta que queden 3: el panel avisa y Seguridad sale con «!»
  for (const code of SA1.codes.slice(1, 7)) expect((await apiLogin(SA1, code)).status, 'otro código de respaldo').toBeLessThan(300)
  await page.reload()
  await settle(page, 800)
  const warning = page.getByRole('status').filter({ hasText: 'Te quedan 3 códigos de respaldo' })
  await expect(warning).toBeVisible()
  await expect(page.getByRole('tab', { name: /^Seguridad\s*!/ })).toBeVisible()
  await warning.getByRole('button', { name: 'Ir a Seguridad' }).click()
  await expect(page.getByText(/Te quedan 3 códigos de respaldo de 10\. Genera códigos nuevos y guárdalos\./)).toBeVisible()
  await expectHealthy(page, w)
})

test('[sup-2fa-errores] Códigos equivocados: dice que no es correcto, cuántos intentos quedan y al 5.º espera 15 minutos', async ({
  page,
}) => {
  const SA2 = await makeSuperadmin('errores')
  await activateByApi(SA2)
  const w = watch(page)
  await typeLogin(page, SA2)
  await expect(page.getByRole('heading', { name: 'Verificación en dos pasos' })).toBeVisible()
  // Cada uno distinto (el mismo dos veces no se vuelve a enviar) y ninguno el bueno
  const good = [-1, 0, 1].map((d) => totpCode(SA2.secret, stepAt() + d))
  const wrongs = ['111111', '222222', '333333', '444444', '555555', '666666', '777777'].filter((c) => !good.includes(c)).slice(0, 5)
  const alert = page.getByRole('alert')
  const input = page.getByLabel('Código', { exact: true })
  for (let i = 1; i <= 4; i++) {
    await input.fill(wrongs[i - 1])
    await expect(alert).toContainText('Ese código no es correcto')
    if (i === 3) await expect(alert).toContainText('Te quedan 2 intentos')
    if (i === 4) await expect(alert).toContainText('Te queda 1 intento')
  }
  await input.fill(wrongs[4])
  await expect(alert.filter({ hasText: 'Demasiados intentos' })).toBeVisible()
  await expect(page.getByLabel('Código', { exact: true })).toBeDisabled()
  await expect(page.locator('button[type=submit]')).toHaveText(/1[45]:\d\d/)
  // Mientras tanto, ni el código bueno entra
  expect((await apiLogin(SA2, await freshCode(SA2))).status, 'en pausa no entra ni con el código bueno').toBe(429)
  await expectHealthy(page, w, { allowRejected: [/POST \/auth\/login\/code/] })
})

test('[sup-seguridad] Seguridad: cerrar las otras sesiones, cambiar de celular y generar códigos nuevos (cada una pide el código)', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000)
  const SA3 = await makeSuperadmin('seguridad')
  await activateByApi(SA3)

  // Otro equipo, adentro con su propia sesión
  const other = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: APP_URL })
  const op = await other.newPage()
  const otherLogin = await apiLogin(SA3, SA3.codes[0])
  await enterWith(op, otherLogin.data.access_token, otherLogin.data.user)
  await op.goto('/')
  await panel(op)

  // Este equipo: entra con la app y va a Seguridad
  const w = watch(page)
  await typeLogin(page, SA3)
  await typeCode(page, await freshCode(SA3))
  await panel(page)
  await page.getByRole('tab', { name: /^Seguridad/ }).click()
  await expect(page.getByText('Este equipo', { exact: true })).toBeVisible()
  const sheetCode = async (title, code, submit, backup = true) => {
    const sheet = page.getByRole('dialog', { name: title })
    await expect(sheet).toBeVisible()
    if (backup) await sheet.getByRole('button', { name: '¿No tienes el celular? Usa un código de respaldo' }).click()
    await sheet.getByLabel(backup ? 'Código de respaldo' : 'Escribe el código de 6 números de tu app').fill(code)
    if (backup) await sheet.getByRole('button', { name: submit, exact: true }).click()
    return sheet
  }

  // 1. Cerrar las otras: pide el código; este sigue adentro y el otro sale con el aviso
  await page.getByRole('button', { name: /^Cerrar (la otra|las otras \d+)$/ }).click()
  await sheetCode('Cerrar las otras sesiones', SA3.codes[1], 'Cerrar sesiones')
  await closeNotice(page, /^Entendido$/)
  await expect(page.getByRole('button', { name: /^Cerrar (la otra|las otras \d+)$/ })).toHaveCount(0)
  await op.reload()
  // (la primera frase va resaltada y lo demás debajo)
  await expect(op.getByRole('status').filter({ hasText: 'Tu sesión se cerró.' })).toContainText(
    'Vuelve a entrar con tu código de verificación.',
  )
  await other.close()

  // 2. Cambiar de celular: con el código, un QR nuevo; el celular de antes deja de servir
  const oldSecret = SA3.secret
  await page.getByRole('button', { name: 'Cambiar', exact: true }).click()
  const phone = await sheetCode('Cambiar de celular', SA3.codes[2], 'Seguir')
  await phone.getByRole('button', { name: '¿No puedes escanear? Escribe la clave a mano' }).click()
  SA3.secret = (await phone.locator('b[data-secret]').innerText()).replace(/\s/g, '')
  expect(SA3.secret === oldSecret, 'la clave nueva es otra').toBe(false)
  await phone.getByLabel('Escribe el código que te muestra la app').fill(await freshCode(SA3))
  expect(await closeNotice(page, /^Entendido$/)).toMatch(/EVE quedó con tu celular nuevo/)
  const oldPhoneCode = totpCode(oldSecret, stepAt())
  expect((await apiLogin(SA3, oldPhoneCode)).status, 'el código del celular de antes ya no sirve').toBe(401)

  // 3. Generar códigos nuevos: los de antes dejan de servir
  await page.getByRole('button', { name: 'Generar', exact: true }).click()
  await sheetCode('Generar códigos nuevos', await freshCode(SA3), 'Generar', false)
  const sheet = page.getByRole('dialog', { name: 'Generar códigos nuevos' })
  const codes = sheet.locator('li').filter({ hasText: /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/ })
  await expect(codes).toHaveCount(10)
  const fresh = await codes.allInnerTexts()
  await sheet.getByText('Ya los guardé en un lugar seguro, fuera del celular.').click()
  await sheet.getByRole('button', { name: 'Listo', exact: true }).click()
  expect(await closeNotice(page, /^Entendido$/)).toMatch(/tienes 10 códigos de respaldo nuevos/)
  expect((await apiLogin(SA3, SA3.codes[3])).status, 'un código de respaldo de antes ya no sirve').toBe(401)
  expect((await apiLogin(SA3, fresh[0])).status, 'uno nuevo sí').toBeLessThan(300)

  // En este equipo sigue adentro
  await page.reload()
  await panel(page)
  await expectHealthy(page, w, { allowRejected: [/POST \/auth\/login\/code/] })
})
