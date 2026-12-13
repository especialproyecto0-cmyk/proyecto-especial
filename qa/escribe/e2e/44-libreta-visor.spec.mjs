import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import { RUN, downloaded, enterAs, expectHealthy, makeCoordinator, makeLeader, ok, shot } from '../lib.mjs'

// «Mi libreta» del Visor: una nota privada con recordatorio desde la ficha, una
// reunión armada con «Líderes de…» de dos coordinadores, pasar lista (también
// sin señal, con alguien de fuera de EVE), el Excel y el PDF, y en la ficha a
// cuáles reuniones fue. Nadie más ve la libreta.

const colombiaToday = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10)

test('[lib-anotar] [lib-numero] [lib-privada] [lib-reunion] [lib-lista] [lib-sinsenal] [lib-pc] [lib-ficha] Mi libreta: notas, reunión por grupos y pasar lista sin señal', async ({
  page,
}) => {
  // Dos coordinadores con 2 y 1 líderes
  const c1 = await makeCoordinator(44, 1, { firstName: 'COORD LIBRETA UNO' })
  const c2 = await makeCoordinator(44, 2, { firstName: 'COORD LIBRETA DOS' })
  const l1 = await makeLeader(44, 11, c1.cedula, { firstName: 'LIDER LIBRETA ANA' })
  await makeLeader(44, 12, c1.cedula, { firstName: 'LIDER LIBRETA BETO' })
  await makeLeader(44, 21, c2.cedula, { firstName: 'LIDER LIBRETA CARO' })
  const w = await enterAs(page, 'viewer')
  await page.setViewportSize({ width: 390, height: 844 })

  // Anotar desde la ficha, con recordatorio para hoy
  await page.goto(`/#/libreta?ficha=${l1.cedula}`)
  await settle(page, 800)
  await page.getByRole('button', { name: /Anotar/ }).click()
  const sheet = page.getByRole('dialog', { name: /^Anotar sobre LIDER LIBRETA ANA/i })
  await sheet.getByRole('textbox').fill(`Pidió transporte para 20 personas (${RUN})`)
  await sheet.getByRole('button', { name: 'Escoger fecha' }).click()
  await sheet.locator('input[type="date"]').fill(colombiaToday())
  await expect(sheet.getByText('Te sale en «Para hoy» hoy mismo.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Guardar nota' }).click()
  await expect(sheet).toBeHidden()
  const mine = page.getByRole('region', { name: 'Mis notas y reuniones' })
  await expect(mine.getByText(`Pidió transporte para 20 personas (${RUN})`)).toBeVisible()
  await expect(mine.getByText('Recordar: hoy')).toBeVisible()
  await page.keyboard.press('Escape')

  // En «Para hoy», con «Listo»
  await page.goto('/#/libreta')
  await settle(page, 800)
  const today = page.getByRole('region', { name: 'Para hoy' })
  await expect(today.getByText(`Pidió transporte para 20 personas (${RUN})`)).toBeVisible()
  await shot(page, 'libreta-celular')
  // [lib-numero] El número de lo de hoy y lo atrasado junto a «Mi libreta» (en el celular, un punto rojo en el menú)
  const due = (await request('GET', '/notebook/today', { role: 'viewer' })).data.remindersDue
  expect(due, 'cuenta el recordatorio de hoy').toBeGreaterThanOrEqual(1)
  await page.getByRole('button', { name: 'Abrir menú (hay cosas pendientes)' }).click()
  await page.getByRole('button', { name: `Mi libreta ${due}`, exact: true }).click()
  await settle(page, 500)

  // Privada: el Admin y el Supervisor no la ven
  for (const role of ['admin', 'supervisor']) {
    const r = await request('GET', '/notebook/notes', { role })
    if (r.status !== 401) expect(r.status, `${role} no ve la libreta`).toBe(403)
  }

  // Nueva reunión: «Líderes de…» los dos coordinadores (con ellos): 5 en la lista
  await page.getByRole('navigation', { name: 'Agregar' }).getByRole('button', { name: '+ Reunión' }).click()
  await page.getByLabel('Nombre de la reunión').fill(`Reunión QA ${RUN}`)
  await page.getByLabel('Lugar').fill('Sonalis')
  await page.getByRole('button', { name: '+ Líderes de…' }).click()
  const pick = page.getByRole('dialog', { name: 'Líderes de…' })
  for (const c of [c1, c2]) {
    await pick.getByLabel('Buscar coordinador').fill(c.cedula)
    await pick.getByRole('button', { name: new RegExp(`^${c.firstName}`, 'i') }).click()
  }
  await pick.getByRole('button', { name: 'Listo' }).click()
  await expect(page.getByText('En la lista: 5')).toBeVisible()
  await expect(page.getByText('2 coordinadores y 3 líderes')).toBeVisible()
  await page.getByRole('button', { name: 'Crear y pasar lista' }).click()

  // Pasar lista: por coordinador, Faltan/Llegaron
  await expect(page.getByRole('heading', { name: `Reunión QA ${RUN}` })).toBeVisible()
  await page.getByRole('button', { name: /^LIDER LIBRETA ANA .*toca para marcar que llegó/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'llegaron' })).toContainText('1 de 5 llegaron')
  await page.getByRole('button', { name: /^COORD LIBRETA UNO .* · 1\/3$/ }).click()
  await expect(page.getByRole('tab', { name: 'Faltan · 2' })).toBeVisible()
  await page.getByRole('button', { name: /^Todos · 1\/5$/ }).click()
  await shot(page, 'libreta-pasar-lista')

  // Sin señal: marcar y anotar a alguien de fuera de EVE; con señal se sube solo
  const id = Number(new URL(page.url()).hash.match(/reunion=(\d+)/)[1])
  // Lo de antes ya subió
  await expect(page.getByText('✓ Al día')).toBeVisible()
  await page.context().setOffline(true)
  await expect(page.getByText('📴 Sin señal')).toBeVisible()
  await page.getByRole('button', { name: /^LIDER LIBRETA CARO .*toca para marcar que llegó/ }).click()
  await page.getByRole('button', { name: '+ Llegó alguien' }).click()
  const guest = page.getByRole('dialog', { name: 'Llegó alguien que no está en la campaña' })
  await guest.getByLabel('Nombre').fill(`María Fernanda QA ${RUN}`)
  await guest.getByLabel('Celular (opcional)').fill('301 444 7788')
  await guest.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('por subir').first()).toBeVisible()
  const offline = await ok('GET', `/notebook/meetings/${id}`, 'viewer')
  expect(offline.attendees.filter((a) => a.arrivedAt)).toHaveLength(1)
  await shot(page, 'libreta-sin-senal')
  await page.context().setOffline(false)
  await expect(page.getByText('✓ Al día')).toBeVisible({ timeout: 30_000 })
  const online = await ok('GET', `/notebook/meetings/${id}`, 'viewer')
  expect(online.attendees.filter((a) => a.arrivedAt).map((a) => a.name)).toEqual(
    expect.arrayContaining([`LIDER LIBRETA ANA QA ${RUN}`, `LIDER LIBRETA CARO QA ${RUN}`]),
  )
  expect(online.guests.map((g) => g.name)).toEqual([`María Fernanda QA ${RUN}`])

  // En el computador: la tabla, el detalle, el Excel y el PDF
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto('/#/libreta?ver=reuniones')
  await settle(page, 800)
  await page.getByRole('button', { name: `Reunión QA ${RUN}` }).click()
  const aside = page.getByRole('complementary', { name: 'La reunión escogida' })
  await expect(aside.getByText(`Reunión QA ${RUN}`)).toBeVisible()
  const excel = await downloaded(page, () => aside.getByRole('button', { name: '⬇ Bajar Excel' }).click())
  expect(excel.name).toMatch(/^Reunion QA .+\.xlsx$/)
  const pdf = await downloaded(page, () => aside.getByRole('button', { name: '⬇ Bajar PDF' }).click())
  expect(pdf.name).toMatch(/\.pdf$/)
  expect(pdf.bytes.subarray(0, 4).toString()).toBe('%PDF')
  await shot(page, 'libreta-computador')

  // En la ficha: a cuál reunión fue (la reunión es de más tarde hoy: cuenta como que fue)
  await page.goto(`/#/libreta?ver=reuniones&ficha=${l1.cedula}`)
  await settle(page, 800)
  const meetingsBox = page.getByRole('region', { name: 'Mis notas y reuniones' }).getByRole('group', { name: 'Mis reuniones con esta persona' })
  await expect(meetingsBox.getByText('1 de 1')).toBeVisible()
  await expect(meetingsBox.getByRole('listitem', { name: new RegExp(`^Reunión QA ${RUN}.*: fue$`) })).toBeVisible()
  await expectHealthy(page, w)

  // Dejarlo como estaba
  await ok('DELETE', `/notebook/meetings/${id}`, 'viewer')
  for (const n of (await ok('GET', `/notebook/notes?search=${RUN}`, 'viewer')).rows) await ok('DELETE', `/notebook/notes/${n.id}`, 'viewer')
})

test('[lib-agregar] [lib-todos-coord] [lib-caras] [lib-sus-lideres] [lib-filtros] Mi libreta: agregar gente dentro de la reunión, la ficha y los filtros', async ({
  page,
}) => {
  // Dos coordinadores: el de la reunión (2 líderes) y el que se agrega después (1 líder)
  const c3 = await makeCoordinator(44, 3, { firstName: 'COORD LIBRETA TRES' })
  const l31 = await makeLeader(44, 31, c3.cedula, { firstName: 'LIDER LIBRETA DANI' })
  await makeLeader(44, 32, c3.cedula, { firstName: 'LIDER LIBRETA EVA' })
  const c4 = await makeCoordinator(44, 4, { firstName: 'COORD LIBRETA CUATRO' })
  await makeLeader(44, 41, c4.cedula, { firstName: 'LIDER LIBRETA FER' })
  const name = `Reunión agregar ${RUN}`
  const created = await ok('POST', '/notebook/meetings', 'viewer', {
    name,
    place: 'Sede QA',
    startsAt: new Date(Date.now() - 3600e3).toISOString(),
    groups: { leadersOf: [c3.cedula], withCoordinator: true },
  })
  const id = created.meeting.id
  const note = await ok('POST', '/notebook/notes', 'viewer', {
    text: `Para recordar hoy (${RUN})`,
    personCedula: l31.cedula,
    remindOn: colombiaToday(),
  })
  const w = await enterAs(page, 'viewer')
  await page.setViewportSize({ width: 390, height: 844 })

  // Las caras: el servidor las da solo al Visor y de a 100
  const faces = await ok('POST', '/notebook/faces', 'viewer', { cedulas: [c3.cedula, l31.cedula] })
  expect(Array.isArray(faces.faces)).toBe(true)
  const notMine = await request('POST', '/notebook/faces', { role: 'admin', body: { cedulas: [c3.cedula] } })
  if (notMine.status !== 401) expect(notMine.status).toBe(403)

  // Pasar lista: chulito al coordinador y a un líder
  await page.goto(`/#/libreta?reunion=${id}`)
  await settle(page, 800)
  await page.getByRole('button', { name: /^COORD LIBRETA TRES .*toca para marcar que llegó/ }).click()
  await page.getByRole('button', { name: /^LIDER LIBRETA DANI .*toca para marcar que llegó/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'llegaron' })).toContainText('2 de 3 llegaron')

  // «+ Agregar»: los líderes del otro coordinador, con él; los chulitos no cambian
  await page.getByRole('button', { name: '+ Agregar' }).click()
  const add = page.getByRole('dialog', { name: 'Agregar a la lista' })
  await add.getByRole('button', { name: '+ Líderes de…' }).click()
  const pick = page.getByRole('dialog', { name: 'Líderes de…' })
  await pick.getByLabel('Buscar coordinador').fill(c4.cedula)
  await pick.getByRole('button', { name: /^COORD LIBRETA CUATRO/i }).click()
  await pick.getByRole('button', { name: 'Listo' }).click()
  await expect(add.getByRole('status')).toContainText('Se agregan 2: 1 coordinador y 1 líder')
  await shot(page, 'libreta-agregar')
  await add.getByRole('button', { name: 'Agregar 2 a la lista' }).click()
  await expect(add).toBeHidden()
  await expect(page.getByText('Se agregaron 2 personas a la lista, sin chulito.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'llegaron' })).toContainText('2 de 5 llegaron')
  await expect(page.getByText('2 nuevos')).toBeVisible()

  // «Todos los coordinadores»: los que ya están no se repiten (no se agrega, solo se mira)
  await page.getByRole('button', { name: '+ Agregar' }).click()
  await add.getByRole('button', { name: '+ Coordinadores' }).click()
  await page.getByRole('dialog', { name: 'Coordinadores' }).getByRole('button', { name: /Todos los coordinadores/ }).click()
  await expect(add.getByRole('status')).toContainText('2 ya estaban en la lista')
  await page.keyboard.press('Escape')
  await expect(add).toBeHidden()

  // «Quitar este grupo»: se van los dos nuevos (no han llegado)
  await page.getByRole('button', { name: 'Quitar este grupo (los que no han llegado)' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Quitar de la lista' }).click()
  await expect(page.getByText('Se quitaron 2 personas de la lista.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'llegaron' })).toContainText('2 de 3 llegaron')
  await expect(page.getByText('✓ Al día')).toBeVisible({ timeout: 30_000 })

  // La ficha del coordinador: sus líderes en tus reuniones
  await page.goto(`/#/libreta?ficha=${c3.cedula}`)
  await settle(page, 800)
  const leaders = page.getByRole('group', { name: 'Sus líderes en tus reuniones' })
  await expect(leaders).toContainText('De sus 2 líderes: 1 han ido al menos a una · 1 nunca')
  await expect(leaders.getByRole('button', { name: /^LIDER LIBRETA EVA .*Nunca ha ido · 0 de 1/ })).toBeVisible()
  await leaders.getByRole('button', { name: /^Todos · 2/ }).click()
  await expect(leaders.getByRole('button', { name: /^LIDER LIBRETA DANI .*Fue a 1 de 1/ })).toBeVisible()
  await shot(page, 'libreta-ficha-coordinador')
  await page.keyboard.press('Escape')

  // Filtros: Reuniones de hoy y con ese coordinador; no está en «Próximas»
  await page.goto(`/#/libreta?ver=reuniones&cuando=today&con=${c3.cedula}&cn=COORD`)
  await settle(page, 800)
  await expect(page.getByRole('button', { name: name }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Quitar el filtro: Con COORD' })).toBeVisible()
  await page.getByRole('group', { name: 'Cuándo' }).getByRole('button', { name: /^Próximas/ }).click()
  await expect(page.getByRole('button', { name: name })).toHaveCount(0)
  // Notas: «Por recordar» la trae; «Sobre coordinadores», no
  await page.goto('/#/libreta?estado=pending')
  await settle(page, 800)
  await expect(page.getByText(`Para recordar hoy (${RUN})`).first()).toBeVisible()
  await expect(page.getByText(/^\d+ notas? · las más nuevas primero$/)).toBeVisible()
  await page.goto('/#/libreta?estado=pending&sobre=coordinator')
  await settle(page, 800)
  await expect(page.getByText('Ninguna nota con esos filtros.')).toBeVisible()
  await shot(page, 'libreta-filtros')
  await expectHealthy(page, w)

  // Dejarlo como estaba
  await ok('DELETE', `/notebook/meetings/${id}`, 'viewer')
  await ok('DELETE', `/notebook/notes/${note.id}`, 'viewer')
})

// En el celular: una nota con un enlace largo no ensancha la página, y la reunión se borra desde ahí
test('[lib-borrar] En el celular: el texto largo no se sale de la pantalla y «Borrar esta reunión» dentro de la reunión', async ({ page }) => {
  const c = await makeCoordinator(44, 5, { firstName: 'COORD LIBRETA BORRAR' })
  await makeLeader(44, 51, c.cedula, { firstName: 'LIDER LIBRETA BORRAR' })
  const note = await ok('POST', '/notebook/notes', 'viewer', {
    text: `Ver el grupo https://www.facebook.com/groups/lideresdelsurbarranquilla/permalink/1234567890123456789 (${RUN})`,
  })
  const meeting = await ok('POST', '/notebook/meetings', 'viewer', {
    name: `Reunión para borrar ${RUN}`,
    place: 'Sonalis',
    startsAt: new Date().toISOString(),
    groups: { leadersOf: [c.cedula] },
  })
  const w = await enterAs(page, 'viewer')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/#/libreta', `/#/libreta?reunion=${meeting.meeting.id}`]) {
    await page.goto(path)
    await settle(page, 1000)
    const width = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth }))
    expect(width.page, `${path}: la página no es más ancha que la pantalla`).toBeLessThanOrEqual(width.screen)
  }
  await page.getByRole('button', { name: 'Borrar esta reunión' }).click()
  await page.getByRole('dialog', { name: '¿Borrar esta reunión?' }).getByRole('button', { name: 'Borrar reunión' }).click()
  await expect(page.getByRole('heading', { name: 'Mi libreta' })).toBeVisible()
  const left = await ok('GET', `/notebook/meetings?search=${RUN}`, 'viewer')
  expect(left.rows.map((m) => m.id)).not.toContain(meeting.meeting.id)
  await expectHealthy(page, w)
  await ok('DELETE', `/notebook/notes/${note.id}`, 'viewer')
})

// En el celular con la red lenta: pasar de «Lista» a «Por persona» (y al revés) no rompe la pantalla
test('[lib-vista] Notas: «Lista» y «Por persona» abren aunque la red vaya lenta', async ({ page }) => {
  const note = await ok('POST', '/notebook/notes', 'viewer', { text: `Nota para cambiar de vista (${RUN})` })
  const w = await enterAs(page, 'viewer')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route(/\/api\/notebook\/notes/, async (route) => {
    await new Promise((r) => setTimeout(r, 700))
    await route.continue().catch(() => {})
  })
  await page.goto('/#/libreta')
  await settle(page, 1500)
  for (const view of ['Por persona', 'Lista', 'Por persona', 'Lista']) {
    await page.getByRole('button', { name: view, exact: true }).click()
    await settle(page, 1200)
    await expect(page.getByText('No se pudo abrir esta pantalla')).toHaveCount(0)
    if (view === 'Lista') await expect(page.getByText(`Nota para cambiar de vista (${RUN})`).first()).toBeVisible()
    else await expect(page.getByRole('button', { name: /^Notas sueltas/ })).toBeVisible()
  }
  await page.unroute(/\/api\/notebook\/notes/)
  await expectHealthy(page, w)
  await ok('DELETE', `/notebook/notes/${note.id}`, 'viewer')
})
