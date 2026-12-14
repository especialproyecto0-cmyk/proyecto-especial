import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import {
  RUN,
  enterAs,
  enterWith,
  expectHealthy,
  finishIntegration,
  loginAs,
  makeAffiliate,
  makeCampaign,
  makeCoordinator,
  makeLeader,
  ok,
  putPersonPhoto,
  saved,
  shot,
} from '../lib.mjs'

// Verificar otra campaña en equipo, en las pantallas (computador): el admin del destino arma su
// equipo en Digitadores; el verificador recibe su paquete, decide con atajos, abre «Ver los N» y
// corrige en la tabla; la campaña de origen ve el resumen y pide revisar lo que no entró; el Super
// Admin integra con la pantalla de progreso. Campañas nuevas en la copia.

test.describe.configure({ mode: 'serial' })

const F = 39
const PHOTO = { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(FOTOS[1], 'base64') }
const S = {}
const D = {}
const p = {}
const V = []
const title = (text) =>
  text
    .toLowerCase()
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ')

test.beforeAll(async () => {
  Object.assign(S, await makeCampaign('QA EQUIPO PANT ORIGEN'))
  Object.assign(D, await makeCampaign('QA EQUIPO PANT DESTINO'))
  await ok('POST', '/groups', S.admin, { code: `P${RUN}`, name: `GRUPO PANT ${RUN}` })
  p.c1 = await makeCoordinator(F, 1, { as: S.admin, firstName: 'COORD A' })
  p.l1 = await makeLeader(F, 2, p.c1.cedula, { as: S.admin, firstName: 'LIDER A1' })
  p.l2 = await makeLeader(F, 3, p.c1.cedula, { as: S.admin, firstName: 'LIDER A2' })
  p.a1 = await makeAffiliate(F, 4, p.l1.cedula, { as: S.admin, firstName: 'MISMA DIR UNO', address: 'CRA 12 # 34-56', phone: '3104567890' })
  p.a2 = await makeAffiliate(F, 5, p.l1.cedula, { as: S.admin, firstName: 'MISMA DIR DOS', address: 'CRA 12 # 34-56', phone: '3104567890' })
  p.a3 = await makeAffiliate(F, 6, p.l1.cedula, { as: S.admin, firstName: 'SIN AVISO', phone: '3150000006', address: 'CL 1 # 2-3' })
  // La foto de la persona de SIN AVISO (la del volante no sale al verificar otra campaña)
  await putPersonPhoto(p.a3.cedula, Buffer.from(FOTOS[0], 'base64'), S.admin)
  // (la misma dirección avisa desde 3 personas)
  p.a5 = await makeAffiliate(F, 10, p.l2.cedula, {
    as: S.admin,
    firstName: 'MISMA DIR TRES',
    address: 'CRA 12 # 34-56',
    phone: '3150000010',
  })
  p.c2 = await makeCoordinator(F, 7, { as: S.admin, firstName: 'COORD B' })
  p.l3 = await makeLeader(F, 8, p.c2.cedula, { as: S.admin, firstName: 'LIDER B1' })
  p.a4 = await makeAffiliate(F, 9, p.l3.cedula, { as: S.admin, firstName: 'REPETIDO' })
  await ok('PATCH', `/platform/campaigns/${D.id}/digitizer-quota`, 'superadmin', { quota: 2 })
  for (const i of [1, 2]) {
    const d = await ok('POST', '/digitizers', D.admin, {
      firstName: `VERIFICADOR ${i}`,
      lastName: `PANTALLA ${RUN}`,
      scope: { verify: true },
    })
    const login = await loginAs(d.username, d.password)
    V.push({ username: d.username, name: `VERIFICADOR ${i} PANTALLA ${RUN}`, token: login.body.access_token, user: login.body.user })
  }
  // Los avisos de repetidos, con los números de la destino: celular desde 2 y dirección desde 3
  await ok('PATCH', '/coordinator-access/settings', D.admin, { alerts: { phoneMin: 2, addressMin: 3 } })
  await ok('PATCH', '/platform/verify', 'superadmin', { sourceId: S.id, destinationId: D.id, enabled: true })
})

test('[sup-verificar-equipo] El admin del destino arma su equipo en «Verificar «X»»: quiénes, cada cuánto y un coordinador fijo', async ({
  page,
}) => {
  const w = await enterWith(page, D.admin.token, D.admin.user)
  await page.goto('/#/inicio')
  await settle(page, 800)
  // Es su propia opción del menú, en Validación (ya no está dentro de Digitadores)
  const menu = page.getByRole('navigation').first()
  await expect(menu.getByRole('button', { name: /^Digitadores/ })).toBeVisible()
  await menu.getByRole('button', { name: `Verificar «${S.name}»` }).click()
  await expect(page).toHaveURL(/#\/verificar-campana/)
  await expect(page.getByRole('heading', { name: `Verificar «${S.name}»` })).toBeVisible()

  // El equipo: los dos verificadores
  const team = page.getByRole('region', { name: 'Quiénes verifican' })
  for (const v of V) {
    const box = team.getByRole('checkbox', { name: title(v.name) })
    const done = saved(page, /\/campaign-verify-team\/\d+\/team$/, 'PATCH')
    await box.click()
    expect((await done).status()).toBeLessThan(300)
    await expect(box).toBeChecked()
  }
  await expect(team.getByText('Sin paquete: le llega uno cuando entre a «Verificar».').first()).toBeVisible()

  // A los cuántos días vuelve un paquete quieto
  const how = page.getByRole('region', { name: 'Cómo se reparte' })
  const idle = saved(page, /\/campaign-verify-team\/\d+\/settings$/, 'PATCH')
  await how.getByLabel('Un paquete quieto vuelve a la bolsa a los').selectOption('3')
  expect((await idle).status()).toBeLessThan(300)

  // Un coordinador fijo para el segundo
  await how.getByRole('button', { name: 'Darle un coordinador a alguien' }).click()
  const sheet = page.getByRole('dialog', { name: 'Darle un coordinador a alguien' })
  await sheet.getByLabel('A quién').selectOption(V[1].username)
  await sheet.getByText(title(`COORD B QA ${RUN}`), { exact: true }).click()
  const pinned = saved(page, /\/campaign-verify-team\/\d+\/assignments$/, 'PATCH')
  await sheet.getByRole('button', { name: 'Dárselo' }).click()
  expect((await pinned).status()).toBeLessThan(300)
  await expect(how.getByText(`→ ${title(V[1].name)}`)).toBeVisible()
  await shot(page, 'p25-admin-destino-reparto')
  await expectHealthy(page, w)
})

test('[car-verificar-paquete] El verificador recibe su paquete, decide con atajos, abre «Ver los N» y corrige en la tabla', async ({
  page,
}) => {
  const w = await enterWith(page, V[0].token, V[0].user)
  await page.goto('/')
  await settle(page, 800)
  await page.getByRole('button', { name: new RegExp(`^Campaña ${S.name}`) }).click()

  // Su paquete: COORD A y sus líderes (COORD B es fijo del otro)
  const packet = page.getByRole('region', { name: 'Tu paquete' })
  await expect(packet).toContainText('Coord A')
  await expect(packet).toContainText('y sus líderes')
  await shot(page, 'p25-verificador-uno-por-uno')

  // Con el atajo 1 (✓) los tres: al terminar, le llega el siguiente paquete solo (los afiliados de LIDER A1)
  const record = page.getByRole('article', { name: /^Verificar a / })
  for (let i = 0; i < 3; i++) {
    const before = await record.getAttribute('aria-label')
    const done = saved(page, /\/campaign-verify\/\d+\/records\/\d+$/)
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press('1')
    expect((await done).status()).toBeLessThan(300)
    await expect(record).not.toHaveAttribute('aria-label', before ?? '')
  }
  await expect(packet).toContainText('Líder Lider A1')

  // «Ver los 2» del celular: los dos con ese celular, y en la columna «Celular» sale ese celular
  await record.getByRole('listitem').filter({ hasText: 'mismo celular' }).getByRole('button', { name: 'Ver los 2' }).click()
  const phones = page.getByRole('dialog', { name: /^El mismo celular: 3104567890/ })
  const phoneRows = phones.getByRole('list', { name: 'Las personas del grupo' }).getByRole('listitem')
  await expect(phoneRows).toHaveCount(2)
  for (const row of await phoneRows.all()) await expect(row).toContainText('3104567890')
  await expect(phones.getByText('Celular', { exact: true })).toBeVisible()
  await expect(phones.getByText('Dirección', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(phones).toBeHidden()

  // «Ver los 3»: los tres con la misma dirección (uno es de otro líder), de una vez
  await expect(record).toHaveAttribute('aria-label', /Misma Dir Dos/i)
  await record.getByRole('listitem').filter({ hasText: 'misma dirección' }).getByRole('button', { name: 'Ver los 3' }).click()
  const group = page.getByRole('dialog', { name: /^La misma dirección: / })
  await expect(group.getByRole('list', { name: 'Las personas del grupo' }).getByRole('listitem')).toHaveCount(3)
  await expect(group.getByText('3 marcadas')).toBeVisible()
  // en la columna «Dirección» sale esa dirección en los tres
  for (const row of await group.getByRole('list', { name: 'Las personas del grupo' }).getByRole('listitem').all())
    await expect(row).toContainText(/CARRERA 12 #34-56/i)
  await shot(page, 'p25-verificador-ver-los-n')
  const many = saved(page, /\/campaign-verify\/\d+\/decide$/)
  await group.getByRole('button', { name: '✓ Correctos' }).click()
  expect((await many).status()).toBeLessThan(300)
  await expect(group.getByText('✓ 3 quedaron correctos.')).toBeVisible()
  await expect(group.getByText('✓ Correcto', { exact: true })).toHaveCount(3)
  await page.keyboard.press('Escape')

  // La tabla: corregir el celular en la celda y deshacer; después ✓ de a varios (sin aviso)
  await page.getByRole('tab', { name: 'Tabla' }).click()
  const table = page.getByRole('table', { name: 'Personas por verificar' })
  // En una pantalla ancha la tabla usa más que el ancho de la página (hasta 1.600 px), sin salirse
  const width = (await page.getByRole('region', { name: 'Lo que falta verificar' }).boundingBox()).width
  expect(width, 'la tabla aprovecha el ancho de la pantalla').toBeGreaterThan(1200)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    'sin barra de lado a lado',
  ).toBeLessThanOrEqual(0)
  // La miniatura de su foto: se toca y se ve grande
  await table.getByRole('button', { name: /^Ver la foto de Sin Aviso/ }).click()
  const big = page.getByRole('dialog', { name: /^Foto de Sin Aviso/ })
  await expect(big.getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(big).toBeHidden()
  // ✓ ⚠ ✗ ↩ en cada fila
  for (const name of [/^Correcto: Sin Aviso/, /^No aparece en ningún sistema: Sin Aviso/, /^No entra: Sin Aviso/, /^Devolver: Sin Aviso/])
    await expect(table.getByRole('button', { name })).toBeVisible()

  await expect(table.getByRole('row')).toHaveCount(2) // el encabezado y SIN AVISO
  const fix = saved(page, /\/records\/\d+\/fix$/)
  await table.getByRole('button', { name: /^Corregir celular de Sin Aviso/ }).click()
  await table.getByLabel(/^Celular de Sin Aviso/).fill('3001234567')
  await page.keyboard.press('Enter')
  expect((await fix).status()).toBeLessThan(300)
  await expect(table.getByText('corregido ·')).toBeVisible()
  await shot(page, 'p25-verificador-tabla')
  const unfix = saved(page, /\/records\/\d+\/unfix$/)
  await table.getByRole('button', { name: 'Deshacer' }).click()
  expect((await unfix).status()).toBeLessThan(300)
  await expect(table.getByText('corregido ·')).toHaveCount(0)

  // La campaña de origen agrega una persona a LIDER A1: se le suma a su paquete, al final (aunque en
  // orden iría de primera), con un aviso. La pantalla lo mira cada 30 s; aquí, al cambiar de vista.
  p.a6 = await makeAffiliate(F, 11, p.l1.cedula, { as: S.admin, firstName: 'ANA NUEVA', phone: '3150000011', address: 'CL 9 # 9-9' })
  await page.getByRole('tab', { name: 'Uno por uno' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Llegó 1 persona nueva a tu paquete' })).toContainText(
    `«${S.name}» la agregó a este líder. Te sale al final.`,
  )
  await expect(record, '«Uno por uno» sigue en la que iba').toHaveAttribute('aria-label', /Sin Aviso/i)
  await expect(
    page.getByRole('button', { name: new RegExp(`^Campaña ${S.name} · tu paquete: 2 por verificar`) }),
    'el menú también',
  ).toBeVisible()
  await page.getByRole('tab', { name: 'Tabla' }).click()
  await expect(table.getByRole('row')).toHaveCount(3)
  await expect(table.getByRole('row').last()).toContainText(/Ana Nueva/i)
  await shot(page, 'p25-verificador-llego-nueva')

  // Sin aviso (el del censo ya no sale): ⚠ «No aparecen» de a varios
  await expect(table.getByText('No está en el censo')).toHaveCount(0)
  await table.getByRole('checkbox', { name: /^Marcar a Sin Aviso/ }).check()
  await table.getByRole('checkbox', { name: /^Marcar a Ana Nueva/ }).check()
  const unlisted = saved(page, /\/campaign-verify\/\d+\/decide$/)
  await page.getByRole('button', { name: '⚠ No aparecen (2)' }).click()
  const sent = await unlisted
  expect(sent.status()).toBeLessThan(300)
  expect(sent.request().postDataJSON().decision).toBe('unlisted')
  await expect(page.getByText(/Por ahora no hay nada por verificar/)).toBeVisible()
  await expectHealthy(page, w)
})

test('[ver-origen-verificacion] La campaña de origen ve el resumen y pide revisar lo que no entró', async ({ page }) => {
  // El otro verificador decide lo de su coordinador fijo: uno queda por fuera («repetido»)
  for (const x of [p.c2, p.l3]) await ok('POST', `/campaign-verify/${S.id}/records/${x.cedula}`, V[1], { decision: 'ok' })
  await ok('POST', `/campaign-verify/${S.id}/decide`, V[1], { cedulas: [p.a4.cedula], decision: 'rejected', reason: 'duplicate' })

  const w = await enterWith(page, S.admin.token, S.admin.user)
  await page.goto('/#/verificacion')
  await settle(page, 800)
  await expect(page.getByRole('heading', { name: `Verificación de «${D.name}»` })).toBeVisible()
  const people = page.getByRole('region', { name: 'Tu campaña, persona por persona' })
  await expect(people.getByRole('button', { name: /No entraron\s*1/ })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Por qué no entraron' })).toContainText('Repetido: ya estaba digitado o en la base')
  await shot(page, 'p25-origen-resumen')

  await page.getByRole('tab', { name: /^No entraron/ }).click()
  const list = page.getByRole('region', { name: 'No entraron' })
  const row = list.getByRole('listitem').filter({ hasText: 'Repetido Qa' })
  await expect(row).toContainText('✗ Repetido: ya estaba digitado o en la base')
  await expect(list, 'no dice qué digitador lo decidió').not.toContainText('Verificador')
  await row.getByRole('button', { name: 'Pedir que lo revisen' }).click()
  await row.getByLabel('Nota para quien lo revise').fill('No está repetido: es otra persona')
  const review = saved(page, /\/verify-returns\/\d+\/review$/)
  await row.getByRole('button', { name: 'Mandar a revisar' }).click()
  expect((await review).status()).toBeLessThan(300)
  await expect(list.getByRole('status')).toContainText('vuelve a la verificación con tu nota')
  await shot(page, 'p25-origen-no-entraron')

  // ↩ Devuelta por la foto: en «Por corregir» no se manda sin una foto nueva; se pone aquí mismo
  p.a7 = await makeAffiliate(F, 12, p.l3.cedula, { as: S.admin, firstName: 'FOTO MALA' })
  await ok('POST', `/campaign-verify/${S.id}/return`, V[1], { cedulas: [p.a7.cedula], fields: ['photo'] })
  await page.reload()
  await settle(page, 800)
  await page.getByRole('tab', { name: /^Por corregir/ }).click()
  const returned = page.getByRole('region', { name: 'Lista por corregir' })
  await expect(returned).toContainText(/FOTO MALA/i)
  await expect(returned).toContainText('Revisa la foto.')
  await returned.getByRole('button', { name: 'Corregir' }).click()
  const form = page.getByLabel(/^Corregir a FOTO MALA/i)
  await expect(form).toContainText('Te piden revisar la foto')
  const send = form.getByRole('button', { name: 'Guardar y mandar a verificar' })
  await expect(send, 'sin foto nueva no se manda').toBeDisabled()
  await expect(form.getByText('Sin foto')).toBeVisible()
  await form.getByRole('button', { name: 'Cambiar la foto' }).click()
  await page.getByLabel(/^Escoger la foto de .+ de la galería$/).setInputFiles(PHOTO)
  const upload = saved(page, /\/person-photos\/\d+$/)
  await page.getByRole('button', { name: 'Guardar foto' }).click()
  expect((await upload).status()).toBeLessThan(300)
  await expect(form.getByText('✓ Ya tiene la foto nueva.')).toBeVisible()
  await expect(form.getByRole('button', { name: /^Ver la foto de / })).toBeVisible()
  await shot(page, 'p25-origen-devuelta-por-foto')
  const corrected = saved(page, /\/verify-returns\/\d+\/correct$/)
  await send.click()
  expect((await corrected).status()).toBeLessThan(300)
  await expect(page.getByText(/Corregiste a Foto Mala .*: vuelve al verificador\./)).toBeVisible()
  await expectHealthy(page, w)
})

test('[sup-integrarverificado] Integrar con la pantalla de progreso; después el origen ve lo que entró', async ({ page }) => {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  await settle(page, 800)
  // Super Admin › Verificación: la tarjeta con cómo va; «Ver cómo va» muestra el mismo reparto
  await page.getByRole('tab', { name: 'Verificación' }).click()
  const card = page.getByRole('region', { name: `«${S.name}» la verifica «${D.name}»` })
  await expect(card).toContainText('verificados')
  await card.getByRole('button', { name: 'Ver cómo va' }).click()
  await expect(page.getByRole('region', { name: 'Quiénes verifican' })).toBeVisible()
  await page.getByRole('button', { name: '‹ Todas las verificaciones' }).click()
  // «Integrar lo verificado» abre Integrar con las dos campañas ya escogidas
  await card.getByRole('button', { name: /^Integrar lo verificado/ }).click()
  await expect(page.getByLabel('Origen', { exact: true })).toHaveValue(String(S.id))
  await expect(page.getByLabel('Destino', { exact: true })).toHaveValue(String(D.id))
  await expect(page.getByText('✓ Verificación prendida:', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Ver qué pasaría' }).click()
  const box = page.locator('div.rounded-lg.shadow').filter({ hasText: 'Vista previa — todavía no se ha cambiado nada' })
  await box.getByRole('button', { name: 'Integrar', exact: true }).click()
  const start = saved(page, /\/platform\/integrate\/start$/)
  await page
    .getByRole('dialog', { name: /^¿Integrar «/ })
    .getByRole('button', { name: 'Integrar', exact: true })
    .click()
  expect((await start).status()).toBeLessThan(300)
  await finishIntegration(page)
  await expect(page.getByText(`Listo: «${S.name}» dentro de «${D.name}»`)).toBeVisible()
  await expectHealthy(page, w)

  // El origen: «Entraron»
  const origin = await page.context().newPage()
  const w2 = await enterWith(origin, S.admin.token, S.admin.user)
  await origin.goto('/#/verificacion')
  await settle(origin, 800)
  await origin.getByRole('tab', { name: /^Entraron/ }).click()
  const entered = origin.getByRole('region', { name: 'Entraron' })
  await expect(entered.getByText('Misma Dir Uno Qa', { exact: false })).toBeVisible()
  await expect(entered.getByText('Con su mismo líder').first()).toBeVisible()
  await shot(origin, 'p25-origen-entraron')
  await expectHealthy(origin, w2)
})
