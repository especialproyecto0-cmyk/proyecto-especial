import { test, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { get, getOk } from '../lib/api.mjs'
import { enterAs, settle, expectHealthy, resetWatch, ficha } from './lib.mjs'

// Revisión de fotos, Comparar base externa, Gráficas, Pedagogía, Llamadas, Transporte y el Mapa,
// usados como lo haría el Admin: filtros, pestañas, cifras que cuadran entre sí y con el servidor.
// Solo se mira: nada se guarda (comparar una base externa no guarda nada).

const XLSX = createRequire(new URL('../../backend-eve/package.json', import.meta.url))('xlsx')
const desktop = (info) => info.project.name === 'computador'
const num = (text) => Number(String(text).replace(/[^\d]/g, ''))

test.describe('Pantallas de campo y validación (Admin)', () => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')

  test('[fot-filtros] los filtros de Revisión de fotos cambian la lista y los contadores cuadran', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/fotos')
    await settle(page)
    const coords = page.getByRole('button', { name: /^▸ Coordinador: / })
    const all = num(await page.getByRole('button', { name: /^Todos \d+/ }).innerText())
    await expect(coords).toHaveCount(all)
    let sum = 0
    for (const chip of [/^Con fotos por validar \d+/, /^Al día \d+/]) {
      const button = page.getByRole('button', { name: chip })
      const n = num(await button.innerText())
      await button.click()
      await expect(coords, `«${await button.innerText()}»`).toHaveCount(n)
      sum += n
    }
    expect(sum, '«Con fotos por validar» y «Al día» suman todos').toBe(all)
    await page.getByRole('button', { name: /^Todos \d+/ }).click()
    // Abierto un coordinador: el orden «Más por validar primero» pone primero al que más tiene
    await coords.first().click()
    const order = page.locator('main select').first()
    await order.selectOption({ label: 'Más por validar primero' })
    const leaders = page.getByRole('button', { name: /^▸ Líder: / })
    const pending = (await leaders.allInnerTexts()).map((t) => Number(t.match(/(\d+) por validar/)?.[1] ?? 0))
    expect(pending, 'de más a menos por validar').toEqual([...pending].sort((a, b) => b - a))
    // Lo de cada líder suma lo del coordinador
    const counters = await leaders.allInnerTexts()
    const total = (re) => counters.reduce((s, t) => s + Number(t.match(re)?.[1] ?? 0), 0)
    const head = await coords.first().innerText()
    if (/(\d+) por validar/.test(head)) expect(total(/(\d+) por validar/), 'por validar del coordinador').toBe(Number(head.match(/(\d+) por validar/)[1]))
    await expectHealthy(page, w)
  })

  test('[ext-detalle] [ext-nada] comparar una lista externa: las cifras suman el total y no cambia ningún afiliado', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    // Al día (fresh=1), igual que «después»: sin eso puede venir lo armado hace un rato para Informes
    const affiliates = await getOk('/affiliates/report-data?v=2&fresh=1', 'admin')
    const before = affiliates.rows.length
    const ours = affiliates.rows.slice(0, 8).map((r) => r[affiliates.columns.indexOf('cedula')] ?? r[0])
    const strangers = ['9990000001', '9990000002', '9990000003', '9990000004']
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['CEDULA'], ...[...ours, ...strangers].map((c) => [c])]), 'Lista')
    const file = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
    await page.goto('/#/comparar')
    await settle(page)
    await page.locator('input[type=file]').setInputFiles({ name: 'lista-externa.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: file })
    await page.getByRole('button', { name: 'Comparar', exact: true }).click()
    const listed = page.getByText('Cédulas en la lista').locator('xpath=preceding-sibling::p[1]')
    await expect(listed).toHaveText(String(ours.length + strangers.length))
    const match = num(await page.getByText('Coinciden con un afiliado').locator('xpath=preceding-sibling::p[1]').innerText())
    const none = num(await page.getByText('No coinciden', { exact: true }).locator('xpath=preceding-sibling::p[1]').innerText())
    expect(match, 'coinciden las cédulas de nuestros afiliados').toBe(ours.length)
    expect(none, 'no coinciden las inventadas').toBe(strangers.length)
    // La tabla por líder está en su pestaña
    await page.getByRole('tab', { name: /^Por líder · / }).click()
    const ranking = page.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Coincidencias' }) })
    const byLeader = await ranking.evaluate((table) => {
      const col = [...table.tHead.rows[0].cells].findIndex((c) => c.textContent.trim() === 'Coincidencias')
      return [...table.tBodies[0].rows].map((r) => Number(r.cells[col]?.textContent ?? 0))
    })
    expect(byLeader.reduce((s, n) => s + n, 0), 'lo de cada líder suma las coincidencias').toBe(match)
    // Comparar no crea ni cambia afiliados
    const after = (await getOk('/affiliates/report-data?v=2&fresh=1', 'admin')).rows.length
    expect(after, 'los afiliados siguen siendo los mismos').toBe(before)
    await expectHealthy(page, w)
  })

  // Punto 43 del contexto: el resultado en tres pestañas, con buscador, la ficha de cada nombre y, en «No
  // coinciden», los que están en la campaña con otro rol. Solo mira: comparar no guarda nada.
  test('[ext-buscar] [ext-ficha] [ext-otro-rol] el resultado se busca, cada nombre abre su ficha y marca a los que están con otro rol', async ({
    page,
  }) => {
    const w = await enterAs(page, 'admin')
    const affiliates = await getOk('/affiliates/report-data?v=2&fresh=1', 'admin')
    const col = affiliates.columns.indexOf('cedula')
    const mine = new Set(affiliates.rows.map((r) => String(r[col] ?? r[0])))
    const ours = [...mine].slice(0, 60)
    test.skip(ours.length < 51, 'la campaña de prueba tiene menos de 51 afiliados')
    const coordinator = (await getOk('/coordinators', 'admin')).map((c) => c.personCedula).find((c) => c && !mine.has(c))
    const strangers = ['9990000011', '9990000012']
    const list = [...ours, ...(coordinator ? [coordinator] : []), ...strangers]
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['CEDULA'], ...list.map((c) => [c])]), 'Lista')
    const file = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
    await page.goto('/#/comparar')
    await settle(page)
    await page.locator('input[type=file]').setInputFiles({ name: 'lista-externa.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: file })
    await page.getByRole('button', { name: 'Comparar', exact: true }).click()
    await expect(page.getByRole('tab', { name: `Coinciden · ${ours.length}` })).toHaveAttribute('aria-selected', 'true')

    // De a 50, y el buscador busca en todo el resultado
    await expect(page.getByText(`1–50 de ${ours.length}`)).toBeVisible()
    const search = page.getByLabel('Buscar por nombre o cédula')
    const target = ours[ours.length - 1] // está en la segunda página
    await search.fill(target)
    await expect(page.getByText('1–1 de 1')).toBeVisible()
    const row = desktop(test.info()) ? page.locator('table tbody tr').first() : page.locator('ul li').filter({ hasText: `CC ${target}` })
    const name = (await row.getByRole('button').first().innerText()).trim()

    // El nombre abre la ficha encima; al cerrarla sigue la búsqueda
    await row.getByRole('button', { name, exact: true }).click()
    await expect(ficha(page).getByRole('heading', { name, level: 3 })).toBeVisible()
    await ficha(page).getByRole('button', { name: 'Cerrar' }).first().click()
    await expect(search).toHaveValue(target)
    await expect(page.getByText('1–1 de 1')).toBeVisible()

    // «Ver su gente» de un líder deja la lista solo con los suyos
    await search.fill('')
    await page.getByRole('tab', { name: /^Por líder · / }).click()
    const first = page.locator('table tbody tr').first()
    const count = num(await first.locator('td').nth(2).innerText())
    await first.getByRole('button', { name: /^Ver la gente de / }).click()
    await expect(page.getByText(/^Solo la gente de/)).toBeVisible()
    await expect(page.getByText(new RegExp(`de ${count.toLocaleString('es-CO')}$`))).toBeVisible()

    // «No coinciden»: los de fuera, y el coordinador marcado con su ficha
    await page.getByRole('tab', { name: /^No coinciden · / }).click()
    await expect(page.getByText('No está en tu campaña')).toHaveCount(strangers.length)
    if (coordinator) {
      const line = page.locator('li').filter({ hasText: coordinator })
      await expect(line.getByText(/^Está en tu campaña como Coordinador/)).toBeVisible()
      await line.getByTitle('Ver ficha').click()
      await expect(ficha(page)).toBeVisible()
      await ficha(page).getByRole('button', { name: 'Cerrar' }).first().click()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'sin correrse a los lados').toBe(true)
    await expectHealthy(page, w)
  })

  test('[gra-cuadre] [gra-ficha] las cifras de Gráficas coinciden con Informes y un nombre abre su ficha', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const totals = await getOk('/affiliates/report-data?v=2', 'admin')
    await page.goto('/#/graficas')
    await settle(page, 1200)
    const panorama = page.getByRole('heading', { name: 'Panorama general' }).locator('xpath=..')
    await expect(panorama).toContainText(new RegExp(`afiliados\\s*${totals.rows.length}`))
    // Totales de la Campaña (Informes) dice lo mismo
    const p2 = await page.context().newPage()
    const w2 = await enterAs(p2, 'admin')
    await p2.goto('/#/informes?informe=totales-campana')
    await settle(p2, 1200)
    const first = p2.locator('main table tbody tr').first()
    await expect(first, 'el total de afiliados en Informes').toContainText(String(totals.rows.length))
    await expectHealthy(p2, w2)
    await p2.close()
    // Tocar un coordinador del gráfico abre su ficha
    const coordinators = await getOk('/coordinators', 'admin')
    const name = `${coordinators[0].person.firstName} ${coordinators[0].person.lastName}`
    await page.getByRole('button', { name: new RegExp(`^${name}\\s+\\d+$`) }).first().click()
    await expect(ficha(page).getByRole('heading', { name, level: 3 })).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[gra-local] [gra-filtros] «Localidad principal por Coordinador» se despliega y los filtros cambian las cifras', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/graficas')
    await settle(page, 1200)
    const section = page.getByRole('heading', { name: 'Localidad principal por Coordinador' }).locator('xpath=..')
    const localities = section.getByRole('button', { name: /\d+ coordinador/ })
    test.skip(!(await localities.count()), 'sin afiliados cruzados con el censo, no hay localidades')
    const label = await localities.first().innerText()
    const coordinators = Number(label.match(/(\d+) coordinador/)[1])
    await localities.first().click()
    const opened = section.getByRole('button').filter({ hasNotText: /coordinador(es)?$/ })
    await expect(opened, `al abrir «${label.split('\n')[0]}» salen sus coordinadores`).toHaveCount(coordinators)
    // Filtrar por un coordinador: el panorama pasa a sus afiliados
    const total = async () => num((await page.getByRole('heading', { name: 'Panorama general' }).locator('xpath=..').innerText()).match(/afiliados\s*(\d+)/)?.[1])
    const all = await total()
    const coordSelect = page.locator('main select').nth(1)
    const option = (await coordSelect.locator('option').allInnerTexts()).find((o) => o !== 'Todos')
    await coordSelect.selectOption({ label: option })
    await settle(page, 600)
    expect(await total(), `con «${option}» el panorama baja`).toBeLessThan(all)
    await coordSelect.selectOption({ label: 'Todos' })
    await settle(page, 600)
    expect(await total(), 'con «Todos» vuelve').toBe(all)
    await expectHealthy(page, w)
  })

  test('[ped-marcados] [ped-afil] Pedagogía: marcados, pendientes y cada pestaña de afiliados cargan con sus cifras', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const flagged = await getOk('/pedagogy/flagged', 'admin')
    const revisit = await getOk('/pedagogy/revisit', 'admin')
    const count = (x) => (Array.isArray(x) ? x.length : (x.items?.length ?? x.total ?? 0))
    await page.goto('/#/pedagogia/lideres')
    await settle(page)
    await page.getByRole('tab', { name: 'Marcados para eliminar' }).click()
    await settle(page, 400)
    await expect(page.getByText(/^\d+ líderes?$/).first(), 'marcados para eliminar').toHaveText(new RegExp(`^${count(flagged)} líder`))
    await page.getByRole('tab', { name: /^Pendientes por volver a ver/ }).click()
    await settle(page, 400)
    await expect(page.getByText(/^\d+ líderes?$/).first(), 'para volver a ver').toHaveText(new RegExp(`^${count(revisit)} líder`))
    if (count(revisit)) await expect(page.getByText('Volver a verlo').first()).toBeVisible()
    // «Todas las visitas» muestra el historial completo
    await page.getByRole('radio', { name: 'Todas las visitas' }).check()
    await settle(page, 300)
    await expectHealthy(page, w)
    for (const tab of ['Rondas', 'Asignaciones', 'Sugerido', 'Progreso', 'Mapa', 'Marcados para eliminar', 'Historial']) {
      resetWatch(w)
      await page.goto('/#/pedagogia/afiliados')
      await settle(page)
      await page.getByRole('tab', { name: tab, exact: true }).click()
      await settle(page, tab === 'Mapa' ? 1500 : 500)
      await test.step(`Afiliados › ${tab}`, () => expectHealthy(page, w))
    }
    // Marcados para eliminar: los que marcaron los pedagogos, con su motivo
    await page.goto('/#/pedagogia/afiliados')
    await settle(page)
    await page.getByRole('tab', { name: 'Marcados para eliminar', exact: true }).click()
    await settle(page, 600)
    const marked = await get('/affiliate-pedagogy/flagged', { role: 'admin' })
    if (marked.status === 200 && count(marked.data)) await expect(page.getByText(/No vive aquí|No se ubicó|No ubicado|Falleció|Otro compromiso/i).first()).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[lla-ficha] [lla-lista] Llamadas: los filtros cambian la lista y un afiliado abre su ficha con la última llamada', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const calls = await getOk('/calls', 'admin')
    const list = Array.isArray(calls) ? calls : (calls.items ?? [])
    test.skip(!list.length, 'la campaña de prueba no tiene llamadas')
    await page.goto('/#/llamadas')
    await settle(page)
    await expect(page.getByText(/^\d+ llamada\(s\)$/)).toHaveText(`${list.length} llamada(s)`)
    const result = page.locator('main select').first()
    await result.selectOption({ label: 'Confirmado — sí apoya' })
    await settle(page, 400)
    const confirmed = list.filter((c) => c.result === 'confirmado').length
    await expect(page.getByText(/^\d+ llamada\(s\)$/), 'solo las confirmadas').toHaveText(`${confirmed} llamada(s)`)
    await result.selectOption({ index: 0 })
    await settle(page, 400)
    const call = list[0]
    const name = call.personName ?? call.affiliateName ?? (await page.locator('main tbody tr').first().getByRole('button').first().innerText())
    await page.locator('main').getByRole('button', { name, exact: true }).first().click()
    const f = ficha(page)
    await expect(f.getByRole('heading', { name, level: 3 })).toBeVisible()
    await expect(f.getByText(/llamad/i).first(), 'la ficha muestra la llamada').toBeVisible()
    await expectHealthy(page, w)
  })

  test('[tra-lider] [tra-sin] Transporte: por líder, el resumen cuadra con la lista y explica lo que falta', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const leaders = await getOk('/leaders', 'admin')
    const leader = leaders.find((l) => l.person?.firstName) ?? leaders[0]
    const name = `${leader.person.firstName} ${leader.person.lastName}`
    await page.goto('/#/transporte/distancia')
    await settle(page)
    await page.getByRole('button', { name: 'Por Líder', exact: true }).click()
    await page.getByPlaceholder('Buscar líder por nombre...').fill(leader.person.firstName)
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).first().click()
    await settle(page, 1500)
    const summary = await page.locator('main').innerText()
    const affiliates = Number(summary.match(/afiliados\s*(\d+)/)[1])
    const parts = ['necesitan transporte', 'no necesitan', 'sin datos suficientes'].map((k) => Number(summary.match(new RegExp(`${k}\\s*(\\d+)`))?.[1] ?? 0))
    expect(parts.reduce((s, n) => s + n, 0), 'necesitan + no necesitan + sin datos = afiliados').toBe(affiliates)
    if (desktop(test.info())) {
      await expect(page.locator('main tbody tr').filter({ has: page.getByRole('button') })).toHaveCount(affiliates)
      // El filtro de estado: «Dirección sin calcular» y «Puesto sin ubicar»
      const state = page.locator('main thead select, main tr select').first()
      for (const option of ['Dirección sin calcular', 'Puesto sin ubicar']) {
        await state.selectOption({ label: option })
        await settle(page, 300)
        const rows = page.locator('main tbody tr').filter({ has: page.getByRole('button') })
        for (const text of await rows.allInnerTexts()) expect(text, `cada fila dice «${option}»`).toContain(option)
      }
    }
    await page.getByRole('button', { name: '1 km', exact: true }).click()
    await expectHealthy(page, w)
  })

  test('[map-prioridad] [map-puesto] [map-sin] [map-excel] el Mapa: colores, filtro, un puesto, los sin ubicar y su Excel', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const places = await getOk('/map/voting-places', 'admin')
    const list = Array.isArray(places) ? places : (places.places ?? [])
    await page.goto('/#/mapa')
    await settle(page, 2000)
    const side = page.locator('main aside, main [role=complementary]').first()
    const located = async () => num(await side.getByText('Ubicados', { exact: true }).locator('xpath=preceding-sibling::p[1]').innerText())
    // Colorear por: la leyenda cambia
    const legend = async () => (await side.innerText()).match(/(Alta ·[^\n]*|Sin fotos[^\n]*|0 %[^\n]*|Hoy[^\n]*|Esta semana[^\n]*)/)?.[0] ?? ''
    // En el celular los filtros van plegados
    const filters = side.getByRole('button', { name: /^Filtros / })
    if (await filters.isVisible()) await filters.click()
    const before = await side.innerText()
    await page.getByRole('combobox', { name: 'Colorear por' }).selectOption({ label: 'Avance de fotos aprobadas' })
    await settle(page, 400)
    expect(await side.innerText(), 'la leyenda cambia con «Colorear por»').not.toBe(before)
    await page.getByRole('combobox', { name: 'Colorear por' }).selectOption({ index: 0 })
    void legend
    // Filtrar por coordinador: las cifras bajan
    const all = await located()
    const coord = side.locator('select').first()
    const option = (await coord.locator('option').allInnerTexts()).find((o) => !/^Todos/.test(o))
    await coord.selectOption({ label: option })
    await settle(page, 800)
    expect(await located(), `con «${option}» se ubican menos`).toBeLessThanOrEqual(all)
    await coord.selectOption({ index: 0 })
    await settle(page, 800)
    // Un puesto: su lista de afiliados
    const placeButtons = side.getByRole('button', { name: /· / })
    if (await placeButtons.count()) {
      const place = (await placeButtons.first().innerText()).split('\n')[0].trim()
      const info = list.find((p) => p.name === place)
      await placeButtons.first().click()
      await settle(page, 1000)
      await expect(page.getByText(new RegExp(`Cargando \\d+ afiliados`))).toHaveCount(0)
      if (info?.count) await expect(page.locator('main').getByText(place).first()).toBeVisible()
    }
    // Sin ubicar: los que no están en el censo o su puesto no tiene coordenadas
    const unlocated = side.getByRole('button', { name: /^Sin ubicar \(\d+\)/ })
    if (await unlocated.count()) {
      const n = num((await unlocated.innerText()).match(/\((\d+)\)/)[1])
      await unlocated.click()
      await expect(side.getByText(/Cédula no encontrada en el censo|Puesto sin coordenadas/).first()).toBeVisible()
      expect(n).toBeGreaterThan(0)
    }
    // El Excel del mapa se descarga con los puestos
    if (desktop(test.info())) {
      const [download] = await Promise.all([page.waitForEvent('download'), side.getByRole('button', { name: 'Exportar Excel' }).click()])
      expect(download.suggestedFilename(), 'el Excel del mapa').toMatch(/\.xlsx$/)
      const path = await download.path()
      const book = XLSX.readFile(path)
      const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]])
      expect(rows.length, 'una fila por puesto').toBeGreaterThan(0)
    }
    await expectHealthy(page, w)
  })
})
