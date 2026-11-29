import { expect, test } from '@playwright/test'
import { settle } from '../../e2e/lib.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { request } from '../../lib/api.mjs'
import { RUN, enterAs, expectHealthy, fullName, getOk, loginAs, makeCoordinator, makeLeader, ok, saved, shot } from '../lib.mjs'

// Lo de campo que cambia datos: el mapa (puesto cubierto), el llamador, los pedagogos.

test('[map-cubierto] En la ficha de un puesto, «Cubierto» queda con quién y cuándo, y cambia el resumen', async ({ page }) => {
  const data = await getOk('/map/voting-places', 'admin')
  const places = data.places ?? data
  const before = places.filter((p) => p.covered).length
  const w = await enterAs(page, 'admin')
  await page.goto('/#/mapa')
  await settle(page, 2000)
  // En el celular, la lista es la «Lista» (punto 55)
  const listTab = page.getByRole('button', { name: /^Lista · / })
  if (await listTab.isVisible()) await listTab.click()
  const side = page.locator('main aside').first()
  const placeButtons = side.getByRole('button', { name: /\d+ afiliados?/ })
  test.skip(!(await placeButtons.count()), 'no hay puestos ubicados en el mapa')
  const name = (await placeButtons.first().innerText()).split('\n')[0].trim()
  await placeButtons.first().click()
  const sheet = page.getByRole('region', { name: `Puesto ${name}` })
  const box = sheet.getByRole('switch', { name: `Cubierto: ${name}` })
  const was = (await box.getAttribute('aria-checked')) === 'true'
  const done = saved(page, new RegExp(`/map/voting-places/.+/covered$`), 'PATCH')
  await box.click()
  expect((await done).status()).toBeLessThan(300)
  // El interruptor cambia cuando responde el servidor, y dice quién y cuándo
  await expect(box).toHaveAttribute('aria-checked', String(!was))
  await expect(sheet.getByText(new RegExp(`^Lo ${was ? 'quitó' : 'marcó'} .+ · hace un momento$`))).toBeVisible()
  const after = await getOk('/map/voting-places', 'admin')
  const now = (after.places ?? after).filter((p) => p.covered).length
  expect(Math.abs(now - before), 'la cobertura cambia en uno').toBe(1)
  await sheet.getByRole('button', { name: /^Volver/ }).click()
  await expect(page.getByText(`${now}/${(after.places ?? after).length}`).first()).toBeVisible()
  await expectHealthy(page, w)
})

test('[llm-registrar] El llamador registra el resultado de una llamada y el Admin la ve', async ({ page, browser }) => {
  const first = await getOk('/calls/affiliates/page?limit=1', 'llamador')
  const a = first?.rows?.[0]
  test.skip(!a, 'el llamador no tiene afiliados para llamar')
  const note = `Llamada de prueba ${RUN}`
  const w = await enterAs(page, 'llamador')
  await page.goto('/')
  await settle(page, 800)
  await page.getByPlaceholder('Buscar por nombre, cédula, celular o barrio...').fill(a.personCedula)
  await page
    .getByRole('button', { name: new RegExp(`CC ${a.personCedula}`) })
    .first()
    .click()
  await page
    .locator('select')
    .filter({ has: page.locator('option', { hasText: '— Elegir resultado —' }) })
    .selectOption('confirmado')
  await page.getByPlaceholder('Nota (opcional)').fill(note)
  const done = saved(page, /\/calls$/)
  await page.getByRole('button', { name: 'Registrar llamada' }).click()
  expect((await done).status()).toBeLessThan(300)
  await expectHealthy(page, w)

  // El Admin la ve en Llamadas y en la ficha
  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: page.url().split('/#')[0] })
  const ap = await admin.newPage()
  const aw = await enterAs(ap, 'admin')
  await ap.goto(`/#/llamadas?ficha=${a.personCedula}`)
  await settle(ap, 1000)
  await expect(ap.getByText(note).first()).toBeVisible()
  await expect(ap.getByText('Confirmado — sí apoya', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await expectHealthy(ap, aw)
  await admin.close()
})

const noteForViews = {} // la nota de [pdg-nota], para [ped-lideres]
const jpeg = (i) => ({ name: `foto${i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(FOTOS[i % FOTOS.length], 'base64') })

test('[pdg-nota] [pdg-correccion] El pedagogo deja una nota con fotos y corrige el celular; el Admin la ve', async ({ page, browser }) => {
  const mine = await getOk('/pedagogy/my-leaders', 'pedagogo')
  const leader = (Array.isArray(mine) ? mine : (mine?.leaders ?? []))[0]
  test.skip(!leader, 'el pedagogo no tiene líderes asignados')
  const cedula = leader.personCedula ?? leader.cedula
  const text = `Visita de prueba ${RUN}`
  const w = await enterAs(page, 'pedagogo')
  await page.goto('/')
  await settle(page, 800)
  await page.getByPlaceholder('Buscar líder...').fill(cedula)
  await page
    .getByRole('button', { name: new RegExp(cedula) })
    .first()
    .click()
  await page.locator('input[name=status]').first().check()
  await page.locator('input[name=hasPublicity]').first().check()
  await page.locator('input[name=addressCorrect]').first().check()
  // El celular no es: el correcto, con espacios y +57, queda en el formato de siempre
  await page.locator('input[name=phoneCorrect]').nth(1).check()
  await page.getByText('Sí, sé el número correcto').click()
  await page.getByLabel('Número correcto', { exact: true }).fill('+57 300 765 4321')
  await page.getByLabel('Elegir la foto del líder de la galería').setInputFiles(jpeg(0))
  await page.getByLabel('Elegir la foto de la casa de la galería').setInputFiles(jpeg(1))
  await page.getByPlaceholder('Cómo te fue con este líder...').fill(text)
  await page.getByRole('button', { name: 'Guardar nota' }).click()
  const done = saved(page, /\/pedagogy\/notes$/)
  await page.getByRole('button', { name: 'Enviar', exact: true }).click()
  expect((await done).status()).toBeLessThan(300)
  // Con el historial de visitas apagado (lo de siempre, ver Configuración): no ve lo anotado, solo que quedó y
  // cuántas veces lo visitó él
  const visitsBox = page.getByTestId('mis-visitas')
  await expect(visitsBox.getByText('✓ Listo: la nota quedó guardada.')).toBeVisible({ timeout: 60_000 })
  await expect(visitsBox.getByText(/^Tú lo visitaste \d+ (vez|veces)$/)).toBeVisible()
  await expect(page.getByText(text)).toHaveCount(0)
  await expectHealthy(page, w)

  // En el servidor: la nota, sus dos fotos y el celular en el formato estándar
  // (las fotos se suben después de guardar la nota)
  const noteNow = async () => {
    const notes = await getOk(`/pedagogy/leaders/${cedula}/notes`, 'admin')
    return (notes.notes ?? notes).find((n) => n.notes === text)
  }
  await expect
    .poll(
      async () => {
        const n = await noteNow()
        return n ? [n.leaderPhotoPath, n.housePhotoPath].filter(Boolean).length : -1
      },
      { message: 'la nota con sus dos fotos', timeout: 30_000 },
    )
    .toBe(2)
  expect((await noteNow()).suggestedPhone).toBe('3007654321')

  // El Admin la ve en Pedagogía
  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: page.url().split('/#')[0] })
  const ap = await admin.newPage()
  const aw = await enterAs(ap, 'admin')
  await ap.goto('/#/pedagogia/lideres')
  await settle(ap, 1000)
  await ap
    .getByRole('tab', { name: /^Visitas/ })
    .first()
    .click()
  await ap.getByLabel('Buscar en las visitas').fill(text)
  await expect(ap.getByText(text).first()).toBeVisible()
  // Y la corrección del celular queda para aplicarla, en el formato estándar
  await ap
    .getByRole('tab', { name: /^Correcciones/ })
    .first()
    .click()
  await expect(ap.getByText('3007654321').first()).toBeVisible()
  await expectHealthy(ap, aw)
  noteForViews.text = text
  noteForViews.cedula = cedula
  await admin.close()
})

test('[pda-marcar] El pedagogo de afiliados marca uno para eliminar con un motivo; el Admin lo ve en Marcados', async ({
  page,
  browser,
}) => {
  // En el celular, que es donde trabaja el pedagogo de afiliados
  await page.setViewportSize({ width: 390, height: 844 })
  const w = await enterAs(page, 'pedagogo_afiliados')
  await page.goto('/')
  await settle(page, 1000)
  const coords = page.locator('main').getByRole('button', { name: /^Coordinador: / })
  test.skip(!(await coords.count()), 'el pedagogo de prueba no tiene líderes asignados en la ronda')
  await coords.first().click()
  await page
    .locator('main')
    .getByRole('button', { name: /^(?!Coordinador:).* CC \d+ .*Tel:/ })
    .first()
    .click()
  await settle(page, 1000)
  await page.getByRole('button', { name: '🚩 Marcar para eliminar' }).first().click()
  const form = page.locator('fieldset').filter({ has: page.locator('legend', { hasText: /^Motivo para eliminar a / }) })
  const name = (await form.locator('legend').innerText()).replace('Motivo para eliminar a ', '').trim()
  // n.º 63: la explicación tiene tope (500 letras) en la pantalla y en el servidor
  await form.getByText('Otro', { exact: true }).click()
  const why = form.getByRole('textbox', { name: 'Explica brevemente el motivo' })
  await why.fill('x'.repeat(600))
  await expect(why).toHaveValue('x'.repeat(500))
  await expect(form.getByText('500 de 500 letras')).toBeVisible()
  await why.scrollIntoViewIfNeeded()
  await shot(page, 'pda-marcar-tope-celular')
  await why.fill('')
  const long = await request('PATCH', '/affiliate-pedagogy/affiliates/1/flag', {
    role: 'pedagogo_afiliados',
    body: { roundId: 1, reason: 'otro', comment: 'x'.repeat(501) },
  })
  expect(long.status).toBe(400)
  expect(long.data.message).toBe('La explicación puede tener hasta 500 letras (tiene 501).')
  await form.getByText('Falleció', { exact: true }).click()
  const done = saved(page, /\/affiliate-pedagogy\/affiliates\/\d+\/flag$/, 'PATCH')
  await form.getByRole('button', { name: '🚩 Marcar' }).click()
  expect((await done).status()).toBeLessThan(300)
  await expectHealthy(page, w)

  const admin = await browser.newContext({ viewport: { width: 1366, height: 900 }, baseURL: page.url().split('/#')[0] })
  const ap = await admin.newPage()
  const aw = await enterAs(ap, 'admin')
  await ap.goto('/#/pedagogia/afiliados')
  await settle(ap, 1000)
  await ap
    .getByRole('tab', { name: /^Marcados/ })
    .first()
    .click()
  await settle(ap, 800)
  await expect(ap.getByText(new RegExp(name, 'i')).filter({ visible: true }).first()).toBeVisible()
  await expect(ap.getByText('Falleció').filter({ visible: true }).first()).toBeVisible()
  await expectHealthy(ap, aw)
  await admin.close()
})

test('[ped-asig] Asigna y quita un coordinador a un pedagogo: ve solo esos líderes', async ({ page }) => {
  const p = await ok('POST', '/users/pedagogos', 'admin', { firstName: 'PEDAGOGA', lastName: `ASIGNADA ${RUN}` })
  const c = await makeCoordinator(23, 1)
  const l1 = await makeLeader(23, 2, c.cedula)
  const l2 = await makeLeader(23, 3, c.cedula)
  const login = await loginAs(p.username, p.password)
  const myLeaders = async () => {
    const r = await request('GET', '/pedagogy/my-leaders', { token: login.body.access_token })
    const list = Array.isArray(r.data) ? r.data : (r.data?.leaders ?? [])
    return list.map((x) => x.personCedula ?? x.cedula).sort()
  }
  expect(await myLeaders(), 'sin asignar no ve a nadie').toEqual([])

  const w = await enterAs(page, 'admin')
  await page.goto('/#/pedagogia/lideres')
  await settle(page, 1000)
  const pick = page.getByLabel('Pedagogo', { exact: true })
  const options = await pick.locator('option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]))
  await pick.selectOption(options.find(([, t]) => new RegExp(`PEDAGOGA ASIGNADA ${RUN}`, 'i').test(t))[0])
  await page.getByPlaceholder('Buscar líder o coordinador').fill(fullName(c))
  await page.getByRole('checkbox', { name: new RegExp(`^Todos los líderes de ${fullName(c)}$`, 'i') }).click()
  const done = saved(page, /\/pedagogy\/(leader-)?assignments(\/bulk)?$/)
  await page.getByRole('button', { name: 'Asignar', exact: true }).click()
  expect((await done).status()).toBeLessThan(300)
  await expect.poll(myLeaders, { message: 've los líderes de ese coordinador' }).toEqual([l1.cedula, l2.cedula].sort())

  // Quitarlo: deja de verlos
  await page.getByPlaceholder('Buscar en los asignados').fill(fullName(c))
  await page
    .getByRole('button', { name: /^Quitar / })
    .first()
    .click()
  await page
    .getByRole('dialog', { name: /^¿Quitarle a / })
    .getByRole('button', { name: 'Quitar', exact: true })
    .click()
  await expect.poll(myLeaders, { message: 'ya no ve a nadie' }).toEqual([])
  await expectHealthy(page, w)
})

test('[ped-lideres] Pedagogía › Líderes: Visitas (con el historial), Consultar por Coordinador y Mapa', async ({ page }) => {
  test.skip(!noteForViews.text, 'necesita la nota de [pdg-nota]')
  const w = await enterAs(page, 'admin')
  await page.goto('/#/pedagogia/lideres')
  await settle(page, 1000)
  await page
    .getByRole('tab', { name: /^Visitas/ })
    .first()
    .click()
  await page.getByLabel('Buscar en las visitas').fill(noteForViews.text)
  await expect(page.getByText(noteForViews.text).first()).toBeVisible()
  await page
    .getByRole('tab', { name: /^Consultar por Coordinador/ })
    .first()
    .click()
  await settle(page, 800)
  await page.getByRole('tab', { name: /^Mapa/ }).first().click()
  await settle(page, 1500)
  await expectHealthy(page, w)
})
