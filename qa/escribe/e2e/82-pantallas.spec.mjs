import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { settle } from '../../e2e/lib.mjs'
import {
  PRIVATE,
  RUN,
  cedulaOf,
  enterWith,
  fullName,
  loginAs,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  sqlCopy,
} from '../lib.mjs'

// Las pantallas (los «por validar» 11 y 12 de la pasada 1 de la fase 4 de seguridad; docs/contexto.md, punto 53), en
// campañas nuevas de la copia: lo que debe pasar. Entra con contraseñas: sin capturas, ni videos, ni trazas.
test.use(PRIVATE)

const F = 82
const inCampaign = (id, cedula) =>
  Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(id)}.affiliates WHERE "personCedula" = '${cedula}'`))
const deviceText = (page) => page.evaluate(() => JSON.stringify({ ...localStorage }))

async function typeLogin(page, { username, password }) {
  await page.locator('#login-user').fill(username)
  await page.locator('#login-pass').fill(password)
  await page.locator('button[type=submit]').click()
}
async function logout(page, button) {
  await page.getByRole('button', { name: button, exact: true }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.locator('#login-user')).toBeVisible({ timeout: 15_000 })
}

// Una campaña con un líder (el mismo en las dos: la misma persona puede estar en dos campañas) y un digitador que
// digita sus afiliados, sin planilla (entran directo)
async function digitizing(label, n) {
  const C = await makeCampaign(label)
  await ok('POST', '/groups', C.admin, { code: `C${n}${RUN}`.slice(0, 12), name: `GRUPO COLA ${n} ${RUN}` })
  const c = await makeCoordinator(F, 1, { as: C.admin })
  const leader = await makeLeader(F, 2, c.cedula, { as: C.admin })
  await ok('PATCH', `/platform/campaigns/${C.id}/digitizer-quota`, 'superadmin', { quota: 2 })
  await ok('PATCH', `/platform/campaigns/${C.id}/digitizer-sheets`, 'superadmin', { enabled: false })
  const d = await ok('POST', '/digitizers', C.admin, { firstName: 'DIGITADOR', lastName: `COLA ${n} ${RUN}`, scope: { affiliates: true } })
  await ok('POST', `/digitizers/${d.personCedula ?? d.cedula}/assignments`, C.admin, { leaderCedulas: [leader.cedula] })
  const login = await loginAs(d.username, d.password)
  return { C, leader, d: { username: d.username, password: d.password, token: login.body.access_token, user: login.body.user } }
}

test('[val-cola-otra-persona] Lo digitado sin señal que estaba subiendo no sigue subiendo con la cuenta de otra persona que entra en el mismo equipo', async ({
  page,
}) => {
  const a = await digitizing('QA COLA UNO', 1)
  const b = await digitizing('QA COLA DOS', 2)
  // En el equipo quedaron dos afiliados que el digitador de la primera campaña guardó sin señal
  const owner = `${a.d.user.campaign.id}:${a.d.user.username}`
  const entry = (n) => {
    const cedula = cedulaOf(F, n)
    const data = { cedula, firstName: `SIN SENAL ${n}`, lastName: `QA ${RUN}`, leaderCedula: a.leader.cedula }
    const at = new Date().toISOString()
    return {
      id: `qa-${n}`,
      kind: 'affiliate',
      post: '/digitizer/affiliates',
      parentKey: 'leaderCedula',
      parent: a.leader.cedula,
      parentName: fullName(a.leader),
      data,
      name: `SIN SENAL ${n} QA ${RUN}`,
      cedula,
      savedAt: at,
    }
  }
  const [first, second] = [entry(10), entry(11)]
  await page.addInitScript(
    ([key, queue]) => {
      if (!sessionStorage.getItem('qa-cola-set')) {
        localStorage.setItem(key, JSON.stringify(queue))
        sessionStorage.setItem('qa-cola-set', '1')
      }
    },
    [`eve:sinSenal:${owner}`, { pending: [first, second], results: [] }],
  )
  // La señal está floja: el primero llega al servidor, pero la respuesta tarda en volver
  const sent = []
  let release
  const held = new Promise((r) => (release = r))
  await page.route('**/digitizer/affiliates', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    sent.push(route.request().headers().authorization ?? '')
    if (sent.length > 1) return route.continue()
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })

  await enterWith(page, a.d.token, a.d.user)
  await page.goto('/')
  await expect.poll(() => sent.length, { message: 'empezó a subir lo guardado', timeout: 30_000 }).toBe(1)
  // Mientras tanto sale (lo sin subir se queda) y entra el digitador de la otra campaña, en la misma pestaña
  await logout(page, 'Salir')
  await typeLogin(page, b.d)
  await expect(page.getByText(b.C.name).first()).toBeVisible({ timeout: 30_000 })
  release()
  await settle(page, 5000)

  expect(inCampaign(b.C.id, second.cedula), 'no entra a la otra campaña').toBe(0)
  // Cuántos salieron con otra cuenta (sin escribir los pases en el reporte)
  expect(sent.filter((t) => t !== `Bearer ${a.d.token}`).length, 'nada de lo de la primera campaña sale con la cuenta del que entró').toBe(
    0,
  )
  expect(inCampaign(a.C.id, first.cedula), 'el que ya iba subiendo, sí entra a la suya').toBe(1)
  const left = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), `eve:sinSenal:${owner}`)) ?? '{}')
  expect(
    left.pending?.map((p) => p.cedula),
    'el que falta sigue guardado en el equipo',
  ).toEqual([second.cedula])

  // Cuando vuelve a entrar quien lo digitó, se sube a su campaña
  await logout(page, 'Salir')
  await typeLogin(page, a.d)
  await expect.poll(() => inCampaign(a.C.id, second.cedula), { message: 'sube a la campaña de quien lo digitó', timeout: 30_000 }).toBe(1)
  expect(inCampaign(b.C.id, second.cedula)).toBe(0)
})

// Hallazgo n.º 111: lo que un digitador deja escrito sin guardar no le sale a otro digitador que entra después en la
// misma pestaña (de otra campaña), cuando la sesión terminó sin «Salir». La misma persona, al volver a entrar, sí lo
// recupera.
test('[val-borrador-otra-persona] Lo que se escribía sin guardar no le sale a otra cuenta que entra en la misma pestaña', async ({ page }) => {
  const code = `B${RUN}`.slice(0, 12)
  const digitizer = async (label, n) => {
    const C = await makeCampaign(label)
    await ok('POST', '/groups', C.admin, { code, name: `GRUPO BORRADOR ${n} ${RUN}` })
    await ok('PATCH', `/platform/campaigns/${C.id}/digitizer-quota`, 'superadmin', { quota: 1 })
    const d = await ok('POST', '/digitizers', C.admin, { firstName: 'DIGITADOR', lastName: `BORRADOR ${n} ${RUN}`, scope: { coordinators: true } })
    const login = await loginAs(d.username, d.password)
    return { C, d: { ...d, token: login.body.access_token, user: login.body.user } }
  }
  const x = await digitizer('QA BORRADOR UNO', 1)
  const y = await digitizer('QA BORRADOR DOS', 2)
  const cedula = cedulaOf(F, 30)
  const drafts = () => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('eve:borrador:')))
  const writeDraftAs = async () => {
    await page.goto('/#/coordinadores')
    await page.getByLabel('Nombres *').waitFor({ timeout: 20_000 })
    await page.getByLabel('Cédula *').fill(cedula)
    await page.getByLabel('Nombres *').fill('PRUEBA')
    await page.getByLabel('Apellidos *').fill(`BORRADOR ${RUN}`)
    await expect.poll(() => drafts(), { message: 'quedó el borrador en la pestaña' }).toHaveLength(1)
  }
  // La sesión de X termina sin «Salir» (el Admin le pone otra clave): la pestaña vuelve a la entrada
  const endSession = async () => {
    const r = await ok('PATCH', `/users/by-cedula/${x.d.personCedula ?? x.d.cedula}/reset-password`, x.C.admin, {})
    await page.reload()
    await expect(page.locator('#login-user')).toBeVisible({ timeout: 40_000 })
    return r.password
  }

  await enterWith(page, x.d.token, x.d.user)
  await writeDraftAs()
  const again = await endSession()
  // La misma persona vuelve a entrar: recupera lo que escribía
  await typeLogin(page, { username: x.d.username, password: again })
  await page.goto('/#/coordinadores')
  await expect(page.getByLabel('Cédula *')).toHaveValue(cedula, { timeout: 20_000 })
  await expect(page.getByText('Recuperamos lo que estabas escribiendo').first()).toBeVisible()

  // Se vuelve a cortar su sesión y entra otra cuenta, de otra campaña, con un grupo del mismo código
  await endSession()
  await typeLogin(page, y.d)
  await page.goto('/#/coordinadores')
  await page.getByLabel('Nombres *').waitFor({ timeout: 20_000 })
  await expect(page.getByLabel('Cédula *')).toHaveValue('')
  await expect(page.getByLabel('Nombres *')).toHaveValue('')
  await expect(page.getByText('Recuperamos lo que estabas escribiendo')).toHaveCount(0)
  expect(await drafts(), 'lo de la otra cuenta ya no está en la pestaña').toEqual([])
})

// Hallazgo n.º 110: si el Visor sale mientras se suben los invitados que guardó sin señal y en la misma pestaña entra el
// Visor de otra campaña, los que faltaban no se suben con el pase del que entró (a una reunión suya del mismo número):
// esperan guardados a que vuelva quien los guardó.
test('[val-cola-reunion-otra-persona] Los invitados guardados sin señal no se suben con la cuenta del Visor que entra después', async ({
  page,
}) => {
  const viewerOf = async (label) => {
    const C = await makeCampaign(label)
    const v = await ok('POST', '/users/visores', C.admin, { firstName: 'VERA', lastName: `${label} ${RUN}` })
    const login = await loginAs(v.username, v.password)
    return { C, v: { ...v, token: login.body.access_token, user: login.body.user } }
  }
  const meetingOf = async (v) => {
    const m = await ok('POST', '/notebook/meetings', { token: v.token }, { name: `REUNION ${RUN}`, place: '', startsAt: new Date().toISOString(), groups: {} })
    return Number(m.meeting?.id ?? m.id)
  }
  const one = await viewerOf('QA INVITADOS UNO')
  const two = await viewerOf('QA INVITADOS DOS')
  const id = await meetingOf(one.v)
  // La otra campaña tiene una reunión con el mismo número (así antes pasaba la revisión de dueño)
  let other = await meetingOf(two.v)
  for (let i = 0; i < 5 && other < id; i++) other = await meetingOf(two.v)
  expect(other, 'las dos reuniones tienen el mismo número').toBe(id)

  const owner = `${one.v.user.campaign.id}:${one.v.user.username}`
  const queueKey = `eve:libreta:porSubir:${owner}`
  const guests = [1, 2, 3].map((n) => ({
    meetingId: id,
    clientId: `qa-invitado-${RUN}-${n}`,
    name: `INVITADO ${n} QA ${RUN}`,
    phone: '3000000000',
    note: 'prueba',
    at: new Date().toISOString(),
  }))
  await page.addInitScript(
    ([key, queue]) => {
      if (!sessionStorage.getItem('qa-invitados-set')) {
        localStorage.setItem(key, queue)
        sessionStorage.setItem('qa-invitados-set', '1')
      }
    },
    [queueKey, JSON.stringify({ marks: [], guests })],
  )
  // La señal está floja: lo que sale queda en camino hasta que entra la otra cuenta (las dos colas que suben la libreta
  // arrancan con el primero)
  const sent = []
  let release
  const held = new Promise((r) => (release = r))
  await page.route('**/notebook/meetings/*/guests', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    sent.push(route.request().headers().authorization ?? '')
    await held
    await route.continue()
  })

  await enterWith(page, one.v.token, one.v.user)
  await page.goto(`/#/libreta?reunion=${id}`)
  await expect.poll(() => sent.length, { message: 'empezó a subir los invitados', timeout: 30_000 }).toBeGreaterThan(0)
  // Sale (con el primero todavía en camino) y entra el Visor de la otra campaña, en la misma pestaña
  await page.getByRole('button', { name: /^(Salir|Cerrar sesión)$/ }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.locator('#login-user')).toBeVisible({ timeout: 15_000 })
  // Lo que alcanzó a salir antes, con el pase de quien los guardó
  const before = sent.length
  await typeLogin(page, two.v)
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('user') ?? '{}').username), { timeout: 30_000 })
    .toBe(two.v.username)
  release()
  await settle(page, 5000)

  const inTwo = Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(two.C.id)}.meeting_guests WHERE name LIKE 'INVITADO % QA ${RUN}'`))
  expect(inTwo, 'ninguno quedó en la reunión de la otra campaña').toBe(0)
  expect(sent.filter((t) => t !== `Bearer ${one.v.token}`).length, 'ninguno salió con el pase del Visor que entró').toBe(0)
  expect(sent.length, 'después de entrar la otra cuenta no salió ninguno más').toBe(before)
  const left = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), queueKey)) ?? '{}')
  expect(left.guests?.length ?? 0, 'los que faltaban siguen guardados en el equipo').toBeGreaterThan(0)
})

test('[val-distancia-salir] A quién se escogió en Distancia no queda en el equipo al salir ni le sale a quien entra después', async ({
  page,
}) => {
  const A = await makeCampaign('QA DISTANCIA UNO')
  const B = await makeCampaign('QA DISTANCIA DOS')
  await ok('POST', '/groups', A.admin, { code: `W${RUN}`, name: `GRUPO DISTANCIA ${RUN}` })
  const c = await makeCoordinator(F, 20, { as: A.admin })
  const l = await makeLeader(F, 21, c.cedula, { as: A.admin })
  await makeAffiliate(F, 22, l.cedula, { as: A.admin })

  // El Admin de la primera campaña escoge a su coordinador en Distancia al puesto
  await enterWith(page, A.admin.token, A.admin.user)
  await page.goto('/#/transporte/distancia')
  await page.getByLabel('Agregar coordinador').fill(`COORD ${F}20`)
  await page.getByRole('button', { name: new RegExp(`Coord ${F}20`, 'i') }).click()
  await expect(page.getByRole('button', { name: new RegExp(`Quitar a Coord ${F}20`, 'i') })).toBeVisible()
  expect(await deviceText(page), 'mientras trabaja, lo recuerda').toContain(c.cedula)

  await logout(page, 'Cerrar sesión')
  expect(await deviceText(page), 'al salir no queda la cédula del coordinador').not.toContain(c.cedula)

  // Entra el Admin de la otra campaña en el mismo equipo: no le sale nada de la primera
  await typeLogin(page, B.credentials)
  await expect(page.getByRole('button', { name: 'Cerrar sesión', exact: true }).first()).toBeVisible({ timeout: 30_000 })
  await page.goto('/#/transporte/distancia')
  await expect(page.getByLabel('Agregar coordinador')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText(c.cedula)).toHaveCount(0)
  expect(await deviceText(page)).not.toContain(c.cedula)
})

test('[val-marcos] Las pantallas no se dejan meter en un marco de otro sitio y mandan los encabezados de seguridad', async ({
  page,
  baseURL,
}) => {
  // Lo que se monta en Vercel (frontend-eve/vercel.json) y lo mismo en el servidor de las pantallas en local
  const file = new URL('../../../frontend-eve/vercel.json', import.meta.url)
  expect(existsSync(file), 'frontend-eve/vercel.json').toBe(true)
  const rules = JSON.parse(readFileSync(file, 'utf8')).headers ?? []
  const all = Object.fromEntries((rules.find((r) => r.source === '/(.*)')?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value]))
  expect(all['x-frame-options']).toBe('SAMEORIGIN')
  expect(all['content-security-policy']).toContain("frame-ancestors 'self'")
  expect(all['x-content-type-options']).toBe('nosniff')
  expect(all['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(all['permissions-policy']).toMatch(/camera=\(self\)/)
  expect(all['permissions-policy']).toMatch(/geolocation=\(self\)/)
  expect(all['permissions-policy']).toMatch(/microphone=\(\)/)

  const res = await page.request.get(`${baseURL}/`)
  expect(res.headers()['x-frame-options'], 'la entrada lo manda').toBe('SAMEORIGIN')
  // Otro sitio mete EVE en un marco: el navegador no la muestra
  const refused = []
  page.on('console', (m) => /frame-ancestors|X-Frame-Options/i.test(m.text()) && refused.push(m.text()))
  await page.setContent(`<iframe id="eve" src="${baseURL}/" style="width:800px;height:600px"></iframe>`)
  await expect.poll(() => refused.length, { message: 'el navegador no la deja entrar al marco', timeout: 15_000 }).toBeGreaterThan(0)
  const frame = page.frame({ url: new RegExp(`^${baseURL}`) })
  expect(frame ? await frame.locator('#login-user').count() : 0, 'sin la entrada de EVE adentro').toBe(0)
})
