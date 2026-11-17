import { expect } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { API_URL, APP_URL } from '../lib/env.mjs'
import { request, session } from '../lib/api.mjs'

// Piezas comunes de la QA que escribe. Al cargarse revisa que todo apunte a la copia local que arma
// escribe/run.mjs (npm run qa -- escribe); si no, no deja correr ninguna prueba.

const isLocal = (url) => /^[a-z+]+:\/\/([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(String(url ?? ''))
export const COPY = process.env.QA_ESCRIBE_COPIA ?? ''
const DB = process.env.QA_DATABASE_URL ?? ''
if (!/^eve_qa_escribe_\d+$/.test(COPY) || !isLocal(API_URL) || !isLocal(APP_URL) || !isLocal(DB) || !DB.includes(COPY)) {
  throw new Error('Estas pruebas escriben: córrelas con «npm run qa -- escribe», que arma una copia local y la borra al final.')
}

// Un sufijo para lo que crean las pruebas (nombres de grupos, formatos…), distinto en cada corrida
export const RUN = COPY.slice(-6)

// Quién hace la llamada: un rol de qa/.env.qa ('admin') o una sesión ({ token, user }) de alguien
// creado en la prueba (el Admin de una campaña nueva, un líder con su cuenta…)
const asWho = (who) => (typeof who === 'string' ? { role: who } : { token: who.token })
const whoText = (who) => (typeof who === 'string' ? who : (who.user?.username ?? 'otra sesión'))

// Una llamada a la API que debe salir bien; si no, la prueba falla con el detalle
export async function ok(method, path, who, body) {
  const r = await request(method, path, { ...asWho(who), body })
  if (r.status >= 300) {
    const detail = typeof r.data === 'string' ? r.data.slice(0, 300) : JSON.stringify(r.data)?.slice(0, 300)
    throw new Error(`${method} ${path} como ${whoText(who)}: HTTP ${r.status} ${detail}`)
  }
  return r.data
}
export const getOk = (path, role) => ok('GET', path, role)

// Subir un archivo como lo hace la pantalla (multipart), con campos extra
export async function upload(path, who, { field = 'file', name, type, bytes, fields = {} }) {
  const s = typeof who === 'string' ? await session(who) : who
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v))
  form.append(field, new Blob([bytes], { type }), name)
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', headers: { authorization: `Bearer ${s.token}` }, body: form })
  const text = await res.text()
  let data = text
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // no es JSON
  }
  return { status: res.status, data }
}

// Entrar como un rol en el navegador (sin el formulario) y vigilar la página: errores de
// JavaScript, consultas que fallan y respuestas del servidor con error. Aquí sí se guarda.
// Cupo de digitadores para la campaña de prueba (lo da el Super Admin; en la copia, siempre), para
// que las pruebas que crean digitadores no dependan de cómo estaba la base que se copió
export async function ensureDigitizerQuota(quota = 50) {
  const admin = await session('admin')
  const id = admin?.user?.campaign?.id
  if (!id) throw new Error('No se sabe cuál es la campaña de prueba (el Admin de qa/.env.qa)')
  await ok('PATCH', `/platform/campaigns/${id}/digitizer-quota`, 'superadmin', { quota })
}

export async function enterAs(page, role) {
  const s = await session(role)
  if (!s) throw new Error(`Sin usuario para ${role}`)
  await page.addInitScript(
    ([token, user]) => {
      if (!sessionStorage.getItem('qa-session-set')) {
        localStorage.setItem('token', token)
        localStorage.setItem('user', JSON.stringify(user))
        sessionStorage.setItem('qa-session-set', '1')
      }
    },
    [s.token, s.user],
  )
  return watch(page)
}

export function watch(page) {
  const w = { pageErrors: [], apiErrors: [], rejected: [], saved: [] }
  page.on('pageerror', (e) => w.pageErrors.push(e.message))
  page.on('response', (res) => {
    const url = res.url()
    if (!url.startsWith(API_URL)) return
    const method = res.request().method()
    const line = `${res.status()} ${method} ${url.slice(API_URL.length).split('?')[0]}`
    if (res.status() >= 500 || (res.status() >= 400 && method === 'GET')) w.apiErrors.push(line)
    else if (res.status() >= 400) w.rejected.push(line)
    else if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) w.saved.push(line)
  })
  page.on('requestfailed', (req) => {
    const error = req.failure()?.errorText ?? ''
    if (req.url().startsWith(API_URL) && !/ERR_ABORTED/.test(error))
      w.apiErrors.push(`sin respuesta (${error}) ${req.method()} ${req.url().slice(API_URL.length)}`)
  })
  return w
}

// Lo que toda pantalla debe cumplir después de guardar
export async function expectHealthy(page, w, { allowApi = [], allowRejected = [] } = {}) {
  expect(w.pageErrors, 'errores de JavaScript en la página').toEqual([])
  expect(
    w.apiErrors.filter((e) => !allowApi.some((r) => r.test(e))),
    'consultas que el servidor rechazó o fallaron',
  ).toEqual([])
  expect(
    w.rejected.filter((e) => !allowRejected.some((r) => r.test(e))),
    'cambios que el servidor rechazó',
  ).toEqual([])
  expect(await page.locator('text=/No se pudo cargar|Algo salió mal/').count(), 'mensaje de error en pantalla').toBe(0)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, 'la página se sale por el costado').toBeLessThanOrEqual(1)
}

// Espera a que la app termine de guardar (la respuesta del servidor a un cambio)
export const saved = (page, pattern, method = 'POST') =>
  page.waitForResponse((r) => r.url().startsWith(API_URL) && r.request().method() === method && pattern.test(r.url()), {
    timeout: 60_000,
  })

// Un aviso de la app («Listo», «Entendido»…): lo cierra y devuelve su texto
export async function closeNotice(page, button = /^(Entendido|Listo|Aceptar|Cerrar)$/) {
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('button', { name: button }) })
    .last()
  await expect(dialog).toBeVisible()
  const text = (await dialog.innerText()).replace(/\s+/g, ' ')
  await dialog.getByRole('button', { name: button }).click()
  return text
}

// Personas de prueba creadas por la API (para que cada prueba tenga lo suyo y no dependa de otra).
// Cédulas de 10 cifras: 9 + el código del archivo (2 cifras, uno distinto por archivo) + la
// corrida (5) + un número (2). Así dos archivos nunca se pisan, aunque Playwright reinicie.
export const cedulaOf = (file, n) => `9${String(file).padStart(2, '0')}${RUN.slice(-5)}${String(n).padStart(2, '0')}`
const cedulaFor = cedulaOf
// Con `as` (una sesión) se crean en otra campaña; si no, en la de qa/.env.qa
export async function makeCoordinator(kind, n, { as = 'admin', ...extra } = {}) {
  const groupCode = extra.groupCode ?? (await getOk('/groups', as))[0]?.code
  const p = { cedula: cedulaFor(kind, n), firstName: `COORD ${kind}${n}`, lastName: `QA ${RUN}`, groupCode, ...extra }
  await ok('POST', '/coordinators', as, p)
  return p
}
export async function makeLeader(kind, n, coordinatorCedula, { as = 'admin', ...extra } = {}) {
  const p = { cedula: cedulaFor(kind, n), firstName: `LIDER ${kind}${n}`, lastName: `QA ${RUN}`, coordinatorCedula, ...extra }
  await ok('POST', '/leaders', as, p)
  return p
}
export async function makeAffiliate(kind, n, leaderCedula, { as = 'admin', ...extra } = {}) {
  const p = { cedula: cedulaFor(kind, n), firstName: `AFILIADO ${kind}${n}`, lastName: `QA ${RUN}`, leaderCedula, ...extra }
  await ok('POST', '/affiliates', as, p)
  return p
}
export const fullName = (p) => `${p.firstName} ${p.lastName}`

// Entrar por la API con un usuario recién creado (para ver que su cuenta sirve y qué rol tiene)
export async function loginAs(username, password) {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

// Entrar en el navegador con una sesión que no es de qa/.env.qa (un ayudante recién creado…)
export async function enterWith(page, token, user) {
  await page.addInitScript(
    ([t, u]) => {
      if (!sessionStorage.getItem('qa-session-set')) {
        localStorage.setItem('token', t)
        localStorage.setItem('user', JSON.stringify(u))
        sessionStorage.setItem('qa-session-set', '1')
      }
    },
    [token, user],
  )
  return watch(page)
}

// Ponerle foto a una persona como lo hace el Admin (permiso firmado, el simulador y guardar)
export async function putPersonPhoto(cedula, jpegBytes, as = 'admin') {
  const { tickets } = await ok('POST', '/person-photos/bulk/tickets', as, { cedulas: [cedula] })
  const [ticket] = tickets
  for (const part of [ticket.photo, ticket.thumb]) {
    const form = new FormData()
    for (const [k, v] of Object.entries(part.fields)) form.append(k, v)
    form.append('file', new Blob([jpegBytes], { type: 'image/jpeg' }), 'foto.jpg')
    const res = await fetch(part.url, { method: 'POST', body: form })
    if (!res.ok) throw new Error(`El simulador de fotos respondió ${res.status}`)
  }
  await ok('POST', '/person-photos/bulk/save', as, { items: [{ cedula, photoPath: ticket.key }], replace: true })
}

// El líder sube la foto (volante) de uno de sus afiliados, como lo hace su pantalla. Devuelve lo que
// le contesta el servidor al final.
export async function leaderUploadsPhoto(affiliateCedula, jpegBytes, as = 'leader') {
  const ticket = await ok('GET', `/affiliates/${affiliateCedula}/upload-signature`, as)
  for (const part of [ticket.photo, ticket.thumb].filter(Boolean)) {
    const form = new FormData()
    for (const [k, v] of Object.entries(part.fields)) form.append(k, v)
    form.append('file', new Blob([jpegBytes], { type: 'image/jpeg' }), 'foto.jpg')
    const res = await fetch(part.url, { method: 'POST', body: form })
    if (!res.ok) throw new Error(`El simulador de fotos respondió ${res.status}`)
  }
  return ok('PATCH', `/affiliates/${affiliateCedula}/upload-photo`, as, { photoUrl: ticket.key })
}

// ---- Fase 3: lo delicado ----

// Pruebas que manejan códigos de seguridad o pantallas del Super Admin (que muestran los códigos de
// las campañas): sin capturas, ni videos, ni trazas que los guarden. test.use(PRIVATE)
export const PRIVATE = { screenshot: 'off', video: 'off', trace: 'off' }

// Una campaña nueva en la copia, solo para la prueba (lo destructivo se hace aquí, nunca en las
// campañas que ya existen): { id, name, code, admin: { token, user } }. El código nunca se escribe en
// el reporte ni en la consola. Nace sin la verificación en dos pasos del Admin (punto 48), para que
// su Admin entre con la contraseña; la prueba de esa verificación la prende ella misma.
export async function makeCampaign(label, { type = 'concejal' } = {}) {
  const name = `${label} ${RUN}`
  const r = await ok('POST', '/platform/campaigns', 'superadmin', {
    name,
    type,
    adminFirstName: 'ADMIN',
    adminLastName: `${label} ${RUN}`,
    adminTwoFactor: false,
  })
  const login = await loginAs(r.credentials.username, r.credentials.password)
  if (login.status >= 300) throw new Error(`El Admin de la campaña nueva no pudo entrar: HTTP ${login.status}`)
  return {
    id: r.campaign.id,
    name,
    code: r.securityCode,
    credentials: r.credentials,
    admin: { token: login.body.access_token, user: login.body.user },
  }
}

// Le genera la cuenta a una persona de esa campaña (coordinador o líder) y entra con ella
export async function accountFor(as, cedula, role) {
  const [account] = await ok('POST', '/users/bulk-generate', as, { candidates: [{ personCedula: cedula, role }] })
  const login = await loginAs(account.username, account.password)
  if (login.status >= 300) throw new Error(`La cuenta nueva (${role}) no pudo entrar: HTTP ${login.status}`)
  return { token: login.body.access_token, user: login.body.user, username: account.username, password: account.password }
}

// Una consulta directa a la copia (para revisar lo que la pantalla no muestra). Solo la copia.
export function sqlCopy(query) {
  const r = spawnSync('psql', [DB, '-X', '-tAc', query], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || '').split('\n')[0]}`)
  return r.stdout.trim()
}

// Integrar toda la campaña corre en el servidor (ver frontend IntegrationProgress): la pantalla de
// progreso hasta «Listo: …» y «Entendido»; después queda el resumen en la pantalla
export async function finishIntegration(page) {
  const dialog = page.getByRole('dialog', { name: /^Listo: / })
  await expect(dialog).toBeVisible({ timeout: 120_000 })
  await dialog.getByRole('button', { name: 'Entendido' }).click()
  await expect(dialog).toBeHidden()
}

// Una captura para revisar la pantalla a mano: solo si QA_CAPTURAS dice dónde (nunca en el reporte)
export async function shot(page, name) {
  const dir = process.env.QA_CAPTURAS
  if (!dir) return
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true })
}

// Lo que baja un botón (un Excel, un PDF): { name, bytes }
export async function downloaded(page, click) {
  const [file] = await Promise.all([page.waitForEvent('download'), click()])
  const stream = await file.createReadStream()
  const bytes = await new Promise((done, fail) => {
    const parts = []
    stream.on('data', (d) => parts.push(d))
    stream.on('end', () => done(Buffer.concat(parts)))
    stream.on('error', fail)
  })
  return { name: file.suggestedFilename(), bytes }
}
