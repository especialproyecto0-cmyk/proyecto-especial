import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { request } from '../../lib/api.mjs'
import { APP_URL } from '../../lib/env.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import {
  PRIVATE,
  RUN,
  accountFor,
  closeNotice,
  enterWith,
  expectHealthy,
  fullName,
  getOk,
  leaderUploadsPhoto,
  loginAs,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  putPersonPhoto,
  sqlCopy,
} from '../lib.mjs'

// Configuración: los borrados (un coordinador, un líder, por lista de cédulas, el historial y BORRAR
// TODO), que piden el código de la campaña; «Ocultar a los Líderes los afiliados sin censo»;
// «BORRAR CREDENCIALES» y cerrar la sesión abierta en otro equipo. Todo en campañas nuevas que crea
// la prueba en la copia: las que ya existían no se tocan. Sin capturas ni trazas (PRIVATE): el código
// de la campaña no queda guardado en ningún lado.

test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const F = 30 // código de este archivo para las cédulas (ver cedulaOf)
const camp = {} // la campaña de la prueba: { id, name, code, admin }
let A // la sesión de su Admin
const photo = (i = 0) => Buffer.from(FOTOS[i % FOTOS.length], 'base64')
const wrongCode = (code) => (code === '000000' ? '111111' : '000000')
// Cada líder queda también como afiliado suyo (se registra solo): los borrados lo cuentan
const SELF = 1

test.beforeAll(async () => {
  Object.assign(camp, await makeCampaign('QA CONFIG'))
  A = camp.admin
  await ok('POST', '/groups', A, { code: `G${RUN}`, name: `GRUPO ${RUN}` })
})

// Cuántos hay de cada cosa en la campaña de la prueba (directo en la copia)
const count = (table, where) => Number(sqlCopy(`select count(*) from campaign_${camp.id}.${table} where ${where}`))
const inList = (people) => `"personCedula" in (${people.map((p) => `'${p.cedula}'`).join(',')})`

async function openPage(page, hash, as = A) {
  const w = await enterWith(page, as.token, as.user)
  await page.goto(`/#/${hash}`)
  await settle(page, 800)
  return w
}
// Cada borrado de Configuración está en su tarjeta
const card = (page, title) => page.locator('div.bg-white.rounded-lg.shadow').filter({ has: page.getByText(title, { exact: true }) })

// La ventana de la app que pregunta y pide el código: lo escribe y confirma
async function confirmWithCode(page, title, code, button = 'Borrar') {
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Código de seguridad de la campaña').fill(code)
  await dialog.getByRole('button', { name: button, exact: true }).click()
  return dialog
}
// El «Listo» del final: revisa lo que dice y lo cierra
async function expectDone(page, text) {
  const done = page.getByRole('dialog', { name: 'Listo' })
  await expect(done.getByRole('status')).toHaveText(text, { timeout: 60_000 })
  await done.getByRole('button', { name: 'Listo' }).click()
  await expect(done).toBeHidden()
}

test('[con-codigo] Con el código mal escrito no borra nada y avisa', async ({ page }) => {
  const c = await makeCoordinator(F, 1, { as: A })
  const l = await makeLeader(F, 2, c.cedula, { as: A })
  const a = await makeAffiliate(F, 3, l.cedula, { as: A })
  const wrong = wrongCode(camp.code)

  // En la pantalla: la ventana dice que el código no es correcto y no borra
  const w = await openPage(page, 'configuracion')
  const box = card(page, 'Borrar datos de un Coordinador específico')
  await box.locator('select').selectOption(c.cedula)
  await expect(box.getByText(`Se borrarán: 1 líder y ${1 + SELF} afiliados (contando a cada líder como afiliado suyo)`)).toBeVisible()
  await box.getByRole('button', { name: 'Borrar este Coordinador y todo lo suyo' }).click()
  const dialog = await confirmWithCode(page, `¿Borrar a ${fullName(c)}?`, wrong)
  await expect(dialog.getByRole('alert')).toHaveText('Código de seguridad incorrecto')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(dialog).toBeHidden()

  // Ningún borrado acepta un código equivocado (ni guarda respaldo por eso). Y todos llevan la
  // cuenta juntos con la ventana de arriba (hallazgo n.º 15): 1 en la pantalla + 3 aquí = 4 malos;
  // al 5.º, 15 minutos de espera en todos, también con el código bueno
  const statuses = []
  for (const [path, body] of [
    ['/system/wipe-all', {}],
    [`/system/wipe-coordinator/${c.cedula}`, {}],
    [`/system/wipe-leader/${l.cedula}`, {}],
    ['/system/wipe-affiliates-by-cedulas', { cedulas: [a.cedula] }],
    ['/system/wipe-leaders-by-cedulas', { cedulas: [l.cedula] }],
    ['/system/orphaned-persons', {}],
    ['/pedagogy/notes', {}],
    ['/pedagogy/assignments', {}],
    ['/affiliates/photo-reviews', {}],
  ]) {
    const r = await request('DELETE', path, { token: A.token, body: { ...body, specialCode: wrong } })
    expect(r.status, `${path} con el código mal`).toBeGreaterThanOrEqual(400)
    expect(r.status, `${path} con el código mal`).toBeLessThan(500)
    statuses.push(r.status)
  }
  expect(statuses.slice(0, 3), 'los primeros malos: «incorrecto»').toEqual([400, 400, 400])
  expect(new Set(statuses.slice(3)), 'del 5.º malo en adelante: en espera').toEqual(new Set([429]))
  const paused = await request('DELETE', '/pedagogy/leaders/999999999/notes', { token: A.token, body: { specialCode: camp.code } })
  expect(paused.status, 'en espera, ni el código bueno pasa').toBe(429)
  expect(paused.data?.message).toMatch(/^Pusiste mal el código de seguridad 5 veces\. Espera 1[45] minutos/)
  // Para las pruebas que siguen con este Admin: la espera se quita (en la copia)
  sqlCopy(`DELETE FROM public.login_attempts WHERE key LIKE 'codigo-seguridad:%'`)
  expect(count('coordinators', `"personCedula" = '${c.cedula}'`), 'el coordinador sigue').toBe(1)
  expect(count('leaders', `"personCedula" = '${l.cedula}'`), 'el líder sigue').toBe(1)
  expect(count('affiliates', `"personCedula" = '${a.cedula}'`), 'el afiliado sigue').toBe(1)
  await expectHealthy(page, w, { allowRejected: [/DELETE \/system\/wipe-coordinator/] })
})

test('[con-coord] Borra un coordinador con lo suyo y un líder con sus afiliados; las cuentas quedan', async ({ page }) => {
  const c = await makeCoordinator(F, 10, { as: A })
  const cLeaders = [await makeLeader(F, 11, c.cedula, { as: A }), await makeLeader(F, 12, c.cedula, { as: A })]
  const cAffiliates = [
    await makeAffiliate(F, 13, cLeaders[0].cedula, { as: A }),
    await makeAffiliate(F, 14, cLeaders[0].cedula, { as: A }),
    await makeAffiliate(F, 15, cLeaders[1].cedula, { as: A }),
  ]
  const other = await makeCoordinator(F, 20, { as: A })
  const l = await makeLeader(F, 21, other.cedula, { as: A })
  const lAffiliates = [await makeAffiliate(F, 22, l.cedula, { as: A }), await makeAffiliate(F, 23, l.cedula, { as: A })]
  const kept = await makeLeader(F, 24, other.cedula, { as: A })
  const leaderAccount = await accountFor(A, l.cedula, 'leader')
  const w = await openPage(page, 'configuracion')

  // El coordinador: dice qué se va a borrar, pide el código y borra
  const coordBox = card(page, 'Borrar datos de un Coordinador específico')
  await coordBox.locator('select').selectOption(c.cedula)
  await expect(coordBox.getByText(`Se borrarán: 2 líderes y ${3 + 2 * SELF} afiliados`)).toBeVisible()
  await coordBox.getByRole('button', { name: 'Borrar este Coordinador y todo lo suyo' }).click()
  await confirmWithCode(page, `¿Borrar a ${fullName(c)}?`, camp.code)
  await expectDone(page, `Se borraron: 1 coordinador, 2 líderes y ${3 + 2 * SELF} afiliados.`)
  await expect(coordBox.locator('option', { hasText: c.cedula })).toHaveCount(0)

  // El líder: se busca, dice cuántos afiliados se van y borra
  const leaderBox = card(page, 'Borrar datos de un Líder específico')
  await leaderBox.getByPlaceholder('Buscar líder por nombre o cédula...').fill(l.cedula)
  await leaderBox.getByRole('button', { name: new RegExp(l.cedula) }).click()
  await expect(leaderBox.getByText(`Se borrarán: ${2 + SELF} afiliados`)).toBeVisible()
  await leaderBox.getByRole('button', { name: 'Borrar este Líder y todo lo suyo' }).click()
  await confirmWithCode(page, `¿Borrar a ${fullName(l)}?`, camp.code)
  await expectDone(page, `Se borraron: 1 líder y ${2 + SELF} afiliados.`)

  // En la base: se fue lo de ellos y nada más; la cuenta del líder sigue sirviendo
  expect(count('coordinators', inList([c])), 'el coordinador').toBe(0)
  expect(count('leaders', inList([...cLeaders, l])), 'sus líderes y el líder').toBe(0)
  expect(count('affiliates', inList([...cAffiliates, ...lAffiliates])), 'sus afiliados').toBe(0)
  expect(count('coordinators', inList([other])), 'el otro coordinador sigue').toBe(1)
  expect(count('leaders', inList([kept])), 'el otro líder sigue').toBe(1)
  expect((await loginAs(leaderAccount.username, leaderAccount.password)).status, 'la cuenta del líder sigue').toBeLessThan(300)
  await expectHealthy(page, w)
})

test('[con-cedulas] Borra afiliados y líderes por lista de cédulas: antes dice cuántos coinciden', async ({ page }) => {
  const c = await makeCoordinator(F, 30, { as: A })
  const l1 = await makeLeader(F, 31, c.cedula, { as: A })
  const l2 = await makeLeader(F, 32, c.cedula, { as: A })
  const [a1, a2, a3] = [
    await makeAffiliate(F, 33, l1.cedula, { as: A }),
    await makeAffiliate(F, 34, l1.cedula, { as: A }),
    await makeAffiliate(F, 35, l1.cedula, { as: A }),
  ]
  const a4 = await makeAffiliate(F, 36, l2.cedula, { as: A })
  const w = await openPage(page, 'configuracion')

  // Afiliados: dos que sí y una cédula que no es afiliado (separadas por línea y por coma)
  const affBox = card(page, 'Borrar Afiliados por lista de cédulas')
  await affBox.locator('textarea').fill(`${a1.cedula}\n${a2.cedula}, 9999999999`)
  await affBox.getByRole('button', { name: 'Consultar' }).click()
  await expect(affBox.getByText(/Se borrarán: 2 afiliados — 1 cédula de la lista no es afiliado y se ignora/)).toBeVisible()
  await affBox.getByRole('button', { name: 'Borrar estos Afiliados' }).click()
  await confirmWithCode(page, '¿Borrar 2 afiliados de esta lista?', camp.code)
  await expectDone(page, 'Se borraron 2 afiliados.')

  // Líderes: uno, con su afiliado (y él mismo como afiliado)
  const leadBox = card(page, 'Borrar Líderes por lista de cédulas')
  await leadBox.locator('textarea').fill(l2.cedula)
  await leadBox.getByRole('button', { name: 'Consultar' }).click()
  await expect(leadBox.getByText(`Se borrarán: 1 líder y ${1 + SELF} afiliados (contando a cada líder como afiliado suyo)`)).toBeVisible()
  await leadBox.getByRole('button', { name: 'Borrar estos Líderes' }).click()
  await confirmWithCode(page, '¿Borrar 1 líder de esta lista?', camp.code)
  await expectDone(page, `Se borraron: 1 líder y ${1 + SELF} afiliados.`)

  expect(count('affiliates', inList([a1, a2, a4])), 'los de la lista').toBe(0)
  expect(count('affiliates', inList([a3])), 'el que no estaba en la lista sigue').toBe(1)
  expect(count('leaders', inList([l2])), 'el líder de la lista').toBe(0)
  expect(count('leaders', inList([l1])), 'el otro líder sigue').toBe(1)
  await expectHealthy(page, w)
})

test('[con-historial] Borra el historial guardado: notas, asignaciones, decisiones de fotos y personas sin usar', async ({ page }) => {
  // Lo que se va a borrar: una pedagoga con dos coordinadores y una nota por líder, una foto revisada
  // y una persona con foto que ya no es de nadie
  const p = await ok('POST', '/users/pedagogos', A, { firstName: 'PEDAGOGA', lastName: `HISTORIAL ${RUN}` })
  const pLogin = await loginAs(p.username, p.password)
  const P = { token: pLogin.body.access_token, user: pLogin.body.user }
  const c1 = await makeCoordinator(F, 40, { as: A })
  const [l1, l2] = [await makeLeader(F, 41, c1.cedula, { as: A }), await makeLeader(F, 42, c1.cedula, { as: A })]
  const c2 = await makeCoordinator(F, 43, { as: A })
  const l3 = await makeLeader(F, 44, c2.cedula, { as: A })
  for (const c of [c1, c2])
    await ok('POST', '/pedagogy/assignments', A, { pedagogoCedula: P.user.personCedula, coordinatorCedula: c.cedula })
  for (const l of [l1, l2, l3])
    await ok('POST', '/pedagogy/notes', P, {
      leaderCedula: l.cedula,
      status: 'ok',
      hasPublicity: true,
      addressCorrect: true,
      phoneCorrect: true,
      notes: `Visita de prueba ${RUN}`,
    })
  const reviewed = await makeAffiliate(F, 45, l1.cedula, { as: A })
  await leaderUploadsPhoto(reviewed.cedula, photo(0), await accountFor(A, l1.cedula, 'leader'))
  await ok('PATCH', `/affiliates/${reviewed.cedula}/review`, A, { decision: 'approved' })
  const orphan = await makeAffiliate(F, 46, l3.cedula, { as: A })
  await putPersonPhoto(orphan.cedula, photo(1), A)
  await ok('DELETE', '/system/wipe-affiliates-by-cedulas', A, { cedulas: [orphan.cedula], specialCode: camp.code })

  const w = await openPage(page, 'configuracion')
  const box = card(page, 'Borrar historial guardado')
  const [what, where] = [box.locator('select').nth(0), box.locator('select').nth(1)]
  async function remove(question, done) {
    await box.getByRole('button', { name: /^Borrar (notas|asignaciones|decisiones|personas)$/ }).click()
    await confirmWithCode(page, question, camp.code)
    await expectDone(page, done)
  }
  async function pickLeader(l) {
    await box.getByPlaceholder('Buscar líder por nombre o cédula...').fill(l.cedula)
    await box.getByRole('button', { name: new RegExp(l.cedula) }).click()
  }

  // Notas: de un líder, de un coordinador y todas
  await what.selectOption('notes')
  await where.selectOption('leader')
  await pickLeader(l1)
  await expect(box.getByText(/^Hay: 1 nota$/)).toBeVisible()
  await remove('¿Borrar 1 nota?', 'Se borró 1 nota.')
  await box.getByRole('button', { name: 'Cambiar' }).click()
  await where.selectOption('coordinator')
  await box.locator('select').nth(2).selectOption(c1.cedula)
  await expect(box.getByText(/^Hay: 1 nota$/)).toBeVisible()
  await remove('¿Borrar 1 nota?', 'Se borró 1 nota.')
  await where.selectOption('all')
  await expect(box.getByText(/^Hay: 1 nota$/)).toBeVisible()
  await remove('¿Borrar 1 nota?', 'Se borró 1 nota.')
  expect(count('pedagogy_notes', `"leaderCedula" in ('${l1.cedula}','${l2.cedula}','${l3.cedula}')`), 'las notas').toBe(0)

  // Asignaciones de un coordinador: la del otro se queda
  await what.selectOption('assignments')
  await where.selectOption('coordinator')
  await box.locator('select').nth(2).selectOption(c1.cedula)
  await expect(box.getByText(/^Hay: 1 asignación$/)).toBeVisible()
  await remove('¿Borrar 1 asignación?', 'Se borró 1 asignación.')
  expect(count('pedagogy_assignments', `"coordinatorCedula" = '${c1.cedula}'`), 'la de ese coordinador').toBe(0)
  expect(count('pedagogy_assignments', `"coordinatorCedula" = '${c2.cedula}'`), 'la del otro sigue').toBe(1)

  // Decisiones de Revisión de Fotos de un líder
  await what.selectOption('photoReviews')
  await where.selectOption('leader')
  await pickLeader(l1)
  await expect(box.getByText(/^Hay: 1 decisión$/)).toBeVisible()
  await remove('¿Borrar 1 decisión?', 'Se borró 1 decisión.')
  expect(count('affiliate_photo_reviews', `"affiliateCedula" = '${reviewed.cedula}'`), 'la decisión').toBe(0)

  // Personas sin usar: la que tiene foto y ya no es de nadie
  await what.selectOption('orphanedPersons')
  await expect(box.getByText(/^Hay: 1 persona$/)).toBeVisible()
  await remove('¿Borrar 1 persona?', 'Se borró 1 persona.')
  expect(count('persons', `cedula = '${orphan.cedula}'`), 'la persona sin usar').toBe(0)
  await expect(box.getByText(/^Hay: 0 personas$/)).toBeVisible()
  await expectHealthy(page, w)
})

const hidden = {} // lo de [con-ocultar], para la prueba de Fichas para imprimir

test('[con-ocultar] «Ocultar a los Líderes los afiliados sin censo»: el líder deja de ver a los no encontrados', async ({
  page,
  browser,
}) => {
  const inCensus = sqlCopy('select cedula from public.census_records order by cedula limit 1')
  test.skip(!inCensus, 'el censo de la copia está vacío')
  const c = await makeCoordinator(F, 50, { as: A })
  const l = await makeLeader(F, 51, c.cedula, { as: A })
  const found = { cedula: inCensus, firstName: 'EN EL CENSO', lastName: `QA ${RUN}`, leaderCedula: l.cedula }
  await ok('POST', '/affiliates', A, found)
  const missing = await makeAffiliate(F, 52, l.cedula, { as: A, firstName: 'SIN CENSO' })
  const cross = await ok('POST', `/platform/census/cross/${camp.id}`, 'superadmin')
  expect(cross.ok, 'el cruce de la campaña').toBe(true)
  const leader = await accountFor(A, l.cedula, 'leader')

  // El líder ve a los dos
  const lw = await openPage(page, '', leader)
  await expect(page.getByText(fullName(found)).first()).toBeVisible()
  await expect(page.getByText(fullName(missing)).first()).toBeVisible()
  await expectHealthy(page, lw)

  // El Admin prende el interruptor
  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: APP_URL })
  const ap = await admin.newPage()
  const aw = await openPage(ap, 'configuracion')
  const toggle = card(ap, 'Ocultar a los Líderes los afiliados sin censo').getByRole('switch')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  const done = ap.waitForResponse((r) => r.url().endsWith('/system/settings') && r.request().method() === 'PATCH')
  await toggle.click()
  expect((await done).status()).toBeLessThan(300)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expectHealthy(ap, aw)

  // El líder, al volver a cargar, ya no ve al que no está en el censo; el Admin sigue viendo a los dos
  await page.reload()
  await settle(page, 800)
  await expect(page.getByText(fullName(found)).first()).toBeVisible()
  await expect(page.getByText(fullName(missing))).toHaveCount(0)
  expect(count('affiliates', inList([found, missing])), 'no se borra a nadie: solo se deja de mostrar').toBe(2)
  Object.assign(hidden, { c, l, total: 2 + SELF })

  // Se apaga y vuelve a verlo
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await page.reload()
  await settle(page, 800)
  await expect(page.getByText(fullName(missing)).first()).toBeVisible()
  await admin.close()
  await expectHealthy(page, lw)
})

// Era un error (docs/contexto.md, punto 20; arreglado el 5 nov): con el interruptor prendido,
// Informes › «Fichas para imprimir» tampoco le mostraba al Admin los afiliados de un líder que no
// están en el censo (/affiliates/by-leader los quitaba para todos). Los informes muestran a todos.
test('[con-ocultar] Con el interruptor prendido, Fichas para imprimir sigue mostrando a todos los afiliados del líder', async ({
  page,
}) => {
  test.skip(!hidden.l, 'necesita lo de [con-ocultar]')
  await ok('PATCH', '/system/settings', A, { hideNotFoundFromLeaders: true })
  try {
    const w = await openPage(page, 'informes?informe=fichas')
    await page.getByRole('button', { name: 'Los afiliados de un líder', exact: true }).click()
    await page.getByLabel('Coordinador').selectOption(hidden.c.cedula)
    await page.getByLabel('Líder').selectOption(hidden.l.cedula)
    // Hoy dice «Salen 1 ficha»: deja por fuera al que no está en el censo (y al líder, si tampoco está)
    await expect(page.getByText(/^Salen \d+ fichas?/)).toContainText(`Salen ${hidden.total} fichas`)
    await expectHealthy(page, w)
  } finally {
    await ok('PATCH', '/system/settings', A, { hideNotFoundFromLeaders: false })
  }
})

test('[ent-sesiones-cerrar] Cierra la sesión abierta en otro equipo: ese equipo sale a la entrada con el aviso', async ({
  page,
  browser,
}) => {
  const s = await ok('POST', '/users/supervisores', A, { firstName: 'SUPERVISORA', lastName: `SESIONES ${RUN}` })
  const logins = []
  for (let i = 0; i < 3; i++) logins.push((await loginAs(s.username, s.password)).body)
  const [mine, other, third] = logins.map((b) => ({ token: b.access_token, user: b.user }))
  const alive = async (who) => (await request('GET', '/auth/sessions', { token: who.token })).status < 300

  // El «otro equipo»: otra ventana del navegador con su propia sesión
  const otherContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: APP_URL })
  const op = await otherContext.newPage()
  await enterWith(op, other.token, other.user)
  await op.goto('/')
  await settle(op, 800)

  // Este equipo: abajo en el menú, la lista con las tres
  const w = await openPage(page, '', mine)
  await page.getByRole('button', { name: 'Abierta en 3 equipos' }).click()
  const sheet = page.getByRole('dialog', { name: 'Dónde tienes tu sesión abierta' })
  await expect(sheet.getByText('Este equipo', { exact: true })).toBeVisible()
  const closeButtons = sheet.getByRole('button', { name: /^Cerrar la sesión en / })
  await expect(closeButtons).toHaveCount(2)

  // «Cerrar» en una: queda una sola de las otras dos
  await closeButtons.first().click()
  expect(await closeNotice(page, /^Entendido$/)).toMatch(/Se cerró tu sesión en /)
  await expect(closeButtons).toHaveCount(1)
  expect([await alive(other), await alive(third)].filter(Boolean), 'queda una de las otras').toHaveLength(1)

  // «Cerrar la otra» pregunta antes y dice cuál
  await sheet.getByRole('button', { name: 'Cerrar la otra' }).click()
  const ask = page.getByRole('dialog', { name: '¿Cerrar tu sesión en el otro equipo?' })
  await expect(ask.getByText(/la app te va a pedir tu usuario y contraseña otra vez. Este equipo sigue abierto./)).toBeVisible()
  await ask.getByRole('button', { name: 'Cerrarla' }).click()
  expect(await closeNotice(page, /^Entendido$/)).toMatch(/Tu sesión quedó abierta solo en /)
  await expect(closeButtons).toHaveCount(0)
  expect(await alive(other), 'la del otro equipo se cerró').toBe(false)
  expect(await alive(third), 'la tercera se cerró').toBe(false)
  expect(await alive(mine), 'la de este equipo sigue').toBe(true)
  await sheet.getByRole('button', { name: 'Listo' }).click()

  // El otro equipo, al siguiente clic, sale a la entrada con el aviso
  await op.reload()
  await settle(op, 800)
  await expect(op.getByRole('status').filter({ hasText: 'Tu sesión en este equipo se cerró desde otro equipo.' })).toBeVisible()
  await otherContext.close()

  // «Cerrar sesión» saca este equipo de la lista
  const fresh = (await loginAs(s.username, s.password)).body
  const before = await ok('GET', '/auth/sessions', { token: fresh.access_token })
  expect(before.total, 'esta y la nueva').toBe(2)
  await page.getByRole('button', { name: 'Cerrar sesión' }).first().click()
  await page.getByRole('dialog', { name: '¿Cerrar sesión?' }).getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect.poll(async () => (await ok('GET', '/auth/sessions', { token: fresh.access_token })).total).toBe(1)
  expect(await alive(mine), 'la de este equipo se cerró al salir').toBe(false)
  await expectHealthy(page, w, { allowApi: [/401/] })
})

test('[cre-borrar] BORRAR CREDENCIALES: pide escribirlo, confirmar y el código; quita todas menos la del Admin', async ({ page }) => {
  const c = await makeCoordinator(F, 60, { as: A })
  const l = await makeLeader(F, 61, c.cedula, { as: A })
  const accounts = [await accountFor(A, c.cedula, 'coordinator'), await accountFor(A, l.cedula, 'leader')]
  const staff = await ok('POST', '/users/llamadores', A, { firstName: 'LLAMADOR', lastName: `BORRAR ${RUN}` })
  accounts.push(staff)
  const usersNow = async () => {
    const u = await getOk('/users', A)
    return u.users ?? u
  }
  const others = (await usersNow()).filter((u) => u.role !== 'admin').length
  expect(others, 'hay cuentas para borrar').toBeGreaterThanOrEqual(3)
  // Las de staff (sin cédula real) quedan en «Eliminados» para recuperarlas (punto 49)
  const STAFF = ['reviewer', 'pedagogo', 'pedagogo_afiliados', 'supervisor', 'viewer', 'llamador', 'digitador', 'ayudante']
  const staffCount = (await usersNow()).filter((u) => STAFF.includes(u.role)).length

  const w = await openPage(page, 'credenciales')
  const box = page.locator('div.bg-white.rounded-lg.shadow').filter({ has: page.getByText('⚠ Borrar TODAS las credenciales') })
  const button = box.getByRole('button', { name: 'Borrar todas las credenciales (menos Admin)' })
  await expect(button).toBeDisabled()
  await box.getByPlaceholder('BORRAR CREDENCIALES').fill('borrar credenciales')
  await expect(button, 'con otro texto sigue apagado').toBeDisabled()
  await box.getByPlaceholder('BORRAR CREDENCIALES').fill('BORRAR CREDENCIALES')
  await button.click()

  // Pregunta antes, con cuántas son; «Cancelar» no borra nada
  const title = `¿Quitar el acceso a ${others} credenciales?`
  const ask = page.getByRole('dialog', { name: title })
  await expect(
    ask.getByText(
      'Todas las que no son de Admin. Las personas y sus datos se quedan; solo se van las cuentas. Las de staff quedan en «Eliminados», para recuperarlas de una en una. Antes se guarda un respaldo.',
    ),
  ).toBeVisible()
  await ask.getByRole('button', { name: 'Cancelar' }).click()
  expect((await usersNow()).filter((u) => u.role !== 'admin').length, 'Cancelar no borra').toBe(others)
  // Como los demás borrados grandes: con el código mal escrito no borra nada
  await button.click()
  await confirmWithCode(page, title, wrongCode(camp.code), 'Quitar el acceso')
  await expect(ask.getByRole('alert')).toHaveText('Código de seguridad incorrecto')
  expect((await usersNow()).filter((u) => u.role !== 'admin').length, 'con el código mal no borra').toBe(others)
  await ask.getByRole('button', { name: 'Cancelar' }).click()
  // Sin el código, la ruta no deja (aunque alguien la llame sin la pantalla)
  expect((await request('POST', '/users/delete-all-access', { token: A.token, body: {} })).status, 'sin código').toBe(400)
  await button.click()
  await confirmWithCode(page, title, camp.code, 'Quitar el acceso')
  await expectDone(
    page,
    `Se quitó el acceso a ${others} credenciales. ${staffCount === 1 ? 'La de staff quedó' : `Las ${staffCount} de staff quedaron`} en «Eliminados».`,
  )
  const removed = await getOk('/users/removed?limit=100', A)
  expect(removed.rows.map((r) => r.username), 'el llamador quedó en Eliminados').toContain(staff.username)

  // Solo queda el Admin; las cuentas borradas ya no entran y el Admin sí
  await expect.poll(async () => (await usersNow()).filter((u) => u.role !== 'admin').length).toBe(0)
  for (const a of accounts) expect((await loginAs(a.username, a.password)).status, `${a.username} ya no entra`).toBe(401)
  expect((await loginAs(camp.credentials.username, camp.credentials.password)).status, 'el Admin sigue entrando').toBeLessThan(300)
  // El 400 del código mal escrito es a propósito
  await expectHealthy(page, w, { allowRejected: [/POST \/users\/delete-all-access/] })
})

test('[con-todo] BORRAR TODO en una campaña de prueba: pide escribirlo y el código, y deja un respaldo antes', async ({ page }) => {
  // Su propia campaña: el respaldo de antes de borrar se guarda una vez cada 2 minutos por campaña
  const t = await makeCampaign('QA BORRAR TODO')
  await ok('POST', '/groups', t.admin, { code: `T${RUN}`, name: `GRUPO TODO ${RUN}` })
  const c = await makeCoordinator(F, 70, { as: t.admin })
  const l = await makeLeader(F, 71, c.cedula, { as: t.admin })
  await makeAffiliate(F, 72, l.cedula, { as: t.admin })
  await makeAffiliate(F, 73, l.cedula, { as: t.admin })
  const leader = await accountFor(t.admin, l.cedula, 'leader')

  const w = await openPage(page, 'configuracion', t.admin)
  const box = page.locator('div.bg-white.rounded-lg.shadow').filter({ has: page.getByText('⚠ Borrar TODOS los datos') })
  const button = box.getByRole('button', { name: 'Borrar todos los datos del sistema' })
  await expect(button).toBeDisabled()
  await box.getByPlaceholder('BORRAR TODO').fill('BORRAR')
  await expect(button, 'sin escribirlo completo sigue apagado').toBeDisabled()
  await box.getByPlaceholder('BORRAR TODO').fill('BORRAR TODO')
  await button.click()
  await confirmWithCode(page, '¿Borrar TODOS los datos?', t.code, 'Borrar todo')
  await expectDone(
    page,
    new RegExp(`^Se borraron: 1 grupo, 1 coordinador, 1 líder, ${2 + SELF} afiliados, \\d+ cruces? y \\d+ personas?\\.$`),
  )
  await settle(page, 1000)

  // Quedó vacía, las cuentas siguen y hay un respaldo de antes de borrar
  const s = `campaign_${t.id}`
  for (const table of ['groups', 'coordinators', 'leaders', 'affiliates'])
    expect(Number(sqlCopy(`select count(*) from ${s}.${table}`)), `${table} vacía`).toBe(0)
  expect((await loginAs(leader.username, leader.password)).status, 'la cuenta del líder sigue').toBeLessThan(300)
  const { backups } = await getOk('/platform/backups', 'superadmin')
  const before = backups.find((b) => b.reason === 'Borrar TODO' && JSON.stringify(b).includes(t.name))
  expect(before, 'el respaldo de antes de BORRAR TODO').toBeTruthy()
  await expectHealthy(page, w)
})
