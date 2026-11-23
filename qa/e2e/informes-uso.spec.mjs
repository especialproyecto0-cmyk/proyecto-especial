import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { getOk } from '../lib/api.mjs'
import { enterAs, settle, expectHealthy, resetWatch, preview, previewReady, watchPrintAndShare } from './lib.mjs'

// Informes usados como lo haría el Admin: buscar un informe, el asistente, los recientes, el orden,
// la vista previa (papel, columnas, memoria, Excel, imprimir, descargar, sin datos) y cada informe
// con sus propias opciones. Solo se mira: armar, ver y descargar no guarda nada en el servidor.

const desktop = (info) => info.project.name === 'computador'
const main = (page) => page.locator('main')
const rows = (page) => page.locator('main table tbody tr')
const today = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10)

async function openReport(page, slug, ms = 800) {
  await page.goto(`/#/informes?informe=${slug}`)
  await settle(page, ms)
}

// Ver PDF o Ver Excel, esperar a que se arme y devolver la vista previa
async function openPreview(page, kind) {
  await main(page).getByRole('button', { name: new RegExp(`^Ver ${kind}`) }).first().click()
  return previewReady(page)
}

// Las filas que salen en la vista previa del Excel (la primera es el encabezado)
async function excelRows(page) {
  const dialog = await openPreview(page, 'Excel')
  const data = await dialog.locator('table').first().evaluate((t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim())))
  await closePreview(page)
  return data
}

// La suma de una columna del Excel (sin la fila de totales)
function columnSum(data, header) {
  const col = data[0].findIndex((h) => header.test(h))
  return data
    .slice(1)
    .filter((r) => !/^total/i.test(r.join(' ').trim()) && !r.some((c) => /^TOTAL/i.test(c)))
    .reduce((s, r) => s + Number(String(r[col] ?? '').replace(/[^\d]/g, '') || 0), 0)
}

async function closePreview(page) {
  await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
  await expect(preview(page)).toBeHidden()
}

// La línea de la vista previa: «2 hojas · carta vertical» o «Excel · 72 filas»
const metaOf = async (dialog) => (await dialog.innerText()).split('\n').slice(0, 6).join(' · ')

// Marca en una lista de casillas de coordinadores o líderes las primeras n
async function pick(page, n) {
  const boxes = main(page).getByRole('checkbox', { name: / CC \d+/ })
  for (let i = 0; i < n && i < (await boxes.count()); i++) await boxes.nth(i).check()
}

// General de Afiliados (punto 68): marca a todos los coordinadores y espera a que llegue su gente. La base de
// prueba no pasa de 50 mil afiliados, así que no sale la ventana de aviso.
async function allCoordinators(page) {
  await main(page).getByRole('button', { name: /^Seleccionar todos/ }).first().click()
  await expect(main(page).getByText(/coordinador(es)?, listos\./)).toBeVisible({ timeout: 30_000 })
}

test.describe('Informes: buscar, asistente, recientes y orden', () => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')

  test('[inf-buscar] buscar un informe lo encuentra aunque no se escriba igual', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/informes')
    await settle(page)
    const search = page.getByPlaceholder(/Buscar un informe/)
    for (const [word, expected] of [
      ['cumpleanos', 'Cumpleaños y Edades'],
      ['CENSO', 'Afiliados que no aparecen en el censo|No encontrados'],
      ['cruces', 'Cruces'],
      ['lider', 'Por Líder'],
    ]) {
      await search.fill(word)
      await expect(main(page).getByRole('button', { name: new RegExp(expected) }).first(), `«${word}»`).toBeVisible()
    }
    await search.fill('')
    await expectHealthy(page, w)
  })

  test('[inf-asistente] «¿Qué informe necesito?» siempre sugiere al menos un informe', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/informes')
    await settle(page)
    for (const who of ['Toda la campaña', 'Por coordinador', 'Por líder']) {
      await main(page).getByRole('button', { name: who, exact: true }).first().click()
      for (const what of ['Cuántos hay', 'Quiénes son (listado)', 'En qué puestos votan', 'Qué hay que corregir']) {
        await main(page).getByRole('button', { name: what, exact: true }).click()
        const suggested = page.getByText(/^Te sirven?:/).locator('xpath=following-sibling::*').getByRole('button')
        expect(await suggested.count(), `${who} · ${what}`).toBeGreaterThan(0)
      }
    }
    // Tocar una sugerencia abre ese informe
    const first = page.getByText(/^Te sirven?:/).locator('xpath=following-sibling::*').getByRole('button').first()
    const name = (await first.innerText()).split('\n')[0]
    await first.click()
    await settle(page, 600)
    await expect(main(page).getByText(name, { exact: true }).first()).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[inf-recientes] los dos últimos informes abiertos salen como recientes', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/informes')
    await settle(page)
    for (const name of ['Directorio de Coordinadores y Líderes', 'Cruces']) {
      await page.getByPlaceholder(/Buscar un informe/).fill(name.split(' ')[0])
      await main(page).getByRole('button', { name: new RegExp(`^${name}`) }).first().click()
      await settle(page, 400)
      await page.getByPlaceholder(/Buscar un informe/).fill('')
    }
    await page.goto('/#/inicio')
    await page.goto('/#/informes')
    await settle(page)
    const recent = page.getByText('Usados recientemente').locator('xpath=following-sibling::*[1]')
    await expect(recent.getByRole('button', { name: /Directorio/ })).toBeVisible()
    await expect(recent.getByRole('button', { name: /Cruces/ })).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[inf-orden] el orden elegido sale igual en la pantalla, el PDF y el Excel', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'directorio')
    await page.getByLabel('Ordenar por', { exact: true }).selectOption('cedula')
    await page.getByRole('group', { name: 'Sentido de Ordenar por' }).getByRole('button').last().click()
    await settle(page, 400)
    const cedulas = await rows(page).evaluateAll((rs) => rs.map((r) => (r.innerText.match(/\b\d{6,10}\b/) ?? [''])[0]))
    expect(cedulas.filter(Boolean), 'de mayor a menor cédula').toEqual([...cedulas.filter(Boolean)].sort().reverse())
    // Tocar un encabezado también ordena
    const header = page.locator('main table thead th, main table thead td').filter({ hasText: /^Nombre|Apellido/ }).first()
    if (await header.count()) {
      await header.click()
      await settle(page, 300)
    }
    const firstOnScreen = (await rows(page).first().innerText()).match(/\b\d{6,10}\b/)?.[0]
    if (desktop(test.info()) && firstOnScreen) {
      const excel = await openPreview(page, 'Excel')
      await expect(excel.locator('table tbody tr').first(), 'el Excel arranca igual que la pantalla').toContainText(firstOnScreen)
      await closePreview(page)
    }
    await expectHealthy(page, w)
  })

  test('[inf-liviano] [inf-de-quien] Informes abre con solo lo que cuenta; un listado trae solo la gente de lo marcado', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const asked = []
    page.on('request', (r) => r.url().includes('/affiliates/report-data') && asked.push(r.url().replace(/^.*\/affiliates/, '/affiliates')))
    const all = (await getOk('/affiliates/report-data?v=2', 'admin')).rows.length
    // Al abrir: Totales de la Campaña, con las 7 columnas que necesita (punto 58)
    await page.goto('/#/informes')
    await settle(page, 1200)
    await expect(rows(page).first(), 'el total de afiliados').toContainText(String(all))
    expect(asked.length, 'pidió los datos').toBeGreaterThan(0)
    expect(asked.every((u) => u.includes('set=resumen')), `solo lo que cuenta: ${asked.join(', ')}`).toBe(true)
    // Un listado con nombres y celulares (punto 68): primero de quién. Al abrir no baja a nadie; al marcar un
    // coordinador, solo su gente, con todas las columnas
    const before = asked.length
    await openReport(page, 'general-de-afiliados')
    await expect(main(page).getByText('Marca al menos un coordinador para armar el listado.')).toBeVisible()
    expect(asked.slice(before), 'al abrir no baja a nadie').toEqual([])
    await expect(main(page).getByRole('button', { name: 'Ver Excel' })).toBeDisabled()
    await pick(page, 1)
    await expect(main(page).getByText(/ de 1 coordinador, listos\./)).toBeVisible()
    const mine = asked.slice(before)
    expect(mine.length, 'pidió la gente del marcado').toBeGreaterThan(0)
    expect(
      mine.every((u) => /[?&]coordinators=\d+$/.test(u)),
      `solo la de ese coordinador y con todas las columnas: ${mine.join(', ').replace(/\d{6,}/g, '…')}`,
    ).toBe(true)
    await expect(main(page).getByRole('button', { name: 'Ver Excel' })).toBeEnabled()
    // Planillas sin nadie marcado: pide marcar, y la lista de líderes espera al coordinador
    const beforeRoster = asked.length
    await openReport(page, 'planillas')
    await expect(main(page).getByText('Marca al menos un coordinador para armar el listado.')).toBeVisible()
    await expect(main(page).getByText('Marca primero un coordinador.')).toBeVisible()
    expect(asked.slice(beforeRoster), 'Planillas tampoco baja a nadie al abrir').toEqual([])
    await expectHealthy(page, w)
  })

  test('[inf-rapido] un informe abierto otra vez sale enseguida y Exportar trae lo de ese momento', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const asked = []
    page.on('request', (r) => r.url().includes('/affiliates/report-data') && asked.push(r.url().replace(/^.*\/affiliates/, '/affiliates')))
    await openReport(page, 'general-de-afiliados')
    await page.goto('/#/inicio')
    await settle(page, 300)
    const started = Date.now()
    await openReport(page, 'general-de-afiliados', 300)
    expect(Date.now() - started, 'la segunda vez sale enseguida').toBeLessThan(8000)
    expect(asked.every((u) => u.includes('v=2')), 'Informes pide el formato liviano').toBe(true)
    const before = asked.length
    await page.goto('/#/cargas/exportar')
    await settle(page)
    await main(page).getByRole('button', { name: 'Ver Excel' }).nth(2).click()
    await expect.poll(() => asked.slice(before).some((u) => u.includes('fresh=1')), { message: 'Exportar pide lo de este momento' }).toBe(true)
    await previewReady(page)
    await closePreview(page)
    await expectHealthy(page, w)
  })
})

test.describe('Informes: la vista previa', () => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  test.beforeEach(({}, info) => test.skip(!desktop(info), 'la vista previa se prueba en el computador (en el celular, aparte)'))

  test('[vp-papel] [vp-memoria] cambiar papel, orientación y letra rehace el PDF y se recuerda', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'directorio')
    let dialog = await openPreview(page, 'PDF')
    for (const [group, option] of [
      ['Papel', /^Oficio/],
      ['Orientación', /^Horizontal/],
      ['Letra', /^A\+/],
    ]) {
      await dialog.getByRole('group', { name: group }).getByRole('button', { name: option }).click()
      await expect(dialog.getByRole('group', { name: group }).getByRole('button', { name: option })).toHaveAttribute('aria-pressed', 'true')
      await expect(dialog.getByText('Preparando…')).toBeHidden({ timeout: 60_000 })
    }
    await expect(dialog, 'la línea del PDF dice el papel elegido').toContainText(/oficio/i)
    await expect(dialog).toContainText(/horizontal/i)
    await closePreview(page)
    // Cerrar y volver a abrir el mismo informe: recuerda lo elegido
    await page.goto('/#/inicio')
    await openReport(page, 'directorio')
    dialog = await openPreview(page, 'PDF')
    await expect(dialog.getByRole('group', { name: 'Papel' }).getByRole('button', { name: 'Oficio', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByRole('group', { name: 'Orientación' }).getByRole('button', { name: 'Horizontal', exact: true })).toHaveAttribute('aria-pressed', 'true')
    // Lo deja como estaba (es del navegador de la prueba, no del servidor)
    await dialog.getByRole('group', { name: 'Papel' }).getByRole('button', { name: 'Carta', exact: true }).click()
    await dialog.getByRole('group', { name: 'Orientación' }).getByRole('button', { name: 'Vertical', exact: true }).click()
    await dialog.getByRole('group', { name: 'Letra' }).getByRole('button', { name: /^A Letra/ }).click()
    await closePreview(page)
    await expectHealthy(page, w)
  })

  test('[vp-columnas] ocultar una columna y mover otra; la # no se puede quitar', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'general-de-afiliados')
    await allCoordinators(page)
    const dialog = await openPreview(page, 'Excel')
    await dialog.getByRole('button', { name: /^Columnas \(/ }).click()
    const picker = dialog.getByText('Columnas que salen').locator('xpath=ancestor::div[1]/..')
    const boxes = picker.getByRole('checkbox')
    const names = await boxes.evaluateAll((bs) => bs.map((b) => b.closest('label')?.innerText.trim() ?? ''))
    expect(names, 'la # no está entre las que se pueden quitar').not.toContain('#')
    const hidden = names[1]
    await boxes.nth(1).uncheck()
    const moved = names[3]
    await picker.getByRole('button', { name: `Subir ${moved}` }).click()
    await dialog.getByRole('button', { name: 'Cerrar columnas' }).click()
    await expect(dialog.getByText('Preparando…')).toBeHidden({ timeout: 60_000 })
    const headers = (await dialog.locator('table thead, table tr').first().innerText()).split(/\t|\n/).map((h) => h.trim()).filter(Boolean)
    expect(headers, `sin «${hidden}»`).not.toContain(hidden)
    if (headers.includes(moved) && headers.includes(names[2])) expect(headers.indexOf(moved), `«${moved}» subió`).toBeLessThan(headers.indexOf(names[2]))
    // Restablecer deja todo como antes
    await dialog.getByRole('button', { name: /^Columnas \(/ }).click()
    const reset = picker.getByRole('button', { name: /Restablecer/ })
    if (await reset.count()) await reset.click()
    await closePreview(page)
    await expectHealthy(page, w)
  })

  test('[vp-excel] [vp-descargar] Ver Excel muestra hojas y filas; descargar lleva la fecha en el nombre', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'directorio')
    let dialog = await openPreview(page, 'Excel')
    await expect(dialog, 'dice cuántas filas').toContainText(/Excel · .*\d+ filas/)
    let [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Descargar Excel' }).click()])
    expect(download.suggestedFilename(), 'el Excel lleva la fecha').toMatch(new RegExp(`${today()}.*\\.xlsx$`))
    await closePreview(page)
    dialog = await openPreview(page, 'PDF')
    ;[download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Descargar PDF' }).click()])
    expect(download.suggestedFilename(), 'el PDF lleva la fecha').toMatch(new RegExp(`${today()}.*\\.pdf$`))
    await closePreview(page)
    await expectHealthy(page, w)
  })

  test('[vp-imprimir] en el computador, Imprimir manda el PDF a la impresión del navegador', async ({ page }) => {
    await watchPrintAndShare(page)
    const w = await enterAs(page, 'admin')
    await openReport(page, 'directorio')
    const dialog = await openPreview(page, 'PDF')
    await dialog.getByRole('button', { name: /Imprimir/ }).click()
    // La app manda el PDF a un marco oculto y desde ahí abre la impresión del navegador
    await expect(page.locator('iframe[src^="blob:"]'), 'se mandó el PDF a imprimir').toHaveCount(1)
    await closePreview(page)
    await expectHealthy(page, w)
  })

  test('[vp-vacio] un informe con un filtro que no trae nada dice que no hay datos', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'directorio')
    await page.getByPlaceholder('Nombre o cédula...').fill('zzzz sin nadie así')
    await settle(page, 300)
    const button = main(page).getByRole('button', { name: /^Ver PDF/ }).first()
    if (await button.isEnabled()) {
      await button.click()
      await expect(preview(page).getByText('No hay datos con esta selección')).toBeVisible()
      await closePreview(page)
    } else {
      // Sin nada que mostrar, no deja armar el PDF y lo dice en la pantalla
      await expect(main(page).getByText(/Nadie coincide|No hay|Ning[uú]n|sin resultados|No se encontr/i).first()).toBeVisible()
    }
    await expectHealthy(page, w)
  })

  test('[fmt-dia] la «Planilla Día D» sale en carta vertical con cédula, nombre, puesto y mesa', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/informes')
    await settle(page)
    await main(page).getByRole('button', { name: /^Planilla Día D/ }).click()
    await settle(page, 800)
    // El formato trae orden, columnas y papel; de quién se elige cada vez (punto 68: primero el coordinador)
    await pick(page, 1)
    await expect(main(page).getByText(/afiliados en \d+ líder/)).toBeVisible({ timeout: 30_000 })
    let dialog = await openPreview(page, 'PDF')
    await expect(dialog).toContainText(/carta vertical/i)
    await closePreview(page)
    dialog = await openPreview(page, 'Excel')
    const head = (await dialog.locator('table tr').first().innerText()).toUpperCase()
    for (const col of ['CEDULA', 'NOMBRE', 'PUESTO', 'MESA']) expect(head, `la columna ${col}`).toMatch(new RegExp(col.replace('E', '[EÉ]')))
    await closePreview(page)
    await expectHealthy(page, w)
  })
})

test.describe('Informes uno por uno', () => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')

  let coordinators = []
  let leaders = []
  test.beforeAll(async () => {
    coordinators = await getOk('/coordinators', 'admin')
    leaders = await getOk('/leaders', 'admin')
  })

  // Lo que todo informe cumple al final: sin errores, y en el computador su PDF se arma
  async function done(page, w) {
    await expectHealthy(page, w)
    if (!desktop(test.info())) return
    resetWatch(w)
    const dialog = await openPreview(page, 'PDF')
    test.info().annotations.push({ type: 'PDF', description: await metaOf(dialog) })
    await closePreview(page)
    await expectHealthy(page, w)
  }

  test('[rep-totales] Totales de la Campaña: completa, por coordinador y por líder', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'totales-campana')
    const view = page.getByRole('group', { name: 'Ver' })
    await view.getByRole('button', { name: 'Por coordinador' }).click()
    await settle(page, 400)
    expect(await main(page).innerText(), 'un renglón por coordinador').toContain(`${coordinators[0].person.firstName}`)
    await view.getByRole('button', { name: 'Por líder' }).click()
    await settle(page, 400)
    expect(await main(page).innerText(), 'un renglón por líder').toContain(`${leaders[0].person.firstName}`)
    await view.getByRole('button', { name: 'Campaña completa' }).click()
    await done(page, w)
  })

  test('[rep-consolidado] Consolidado: atajos, 3 niveles a mano, subtotales y hoja aparte', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'consolidado')
    const presets = page.getByText('Atajos:').locator('xpath=..').getByRole('button')
    const n = await presets.count()
    for (let i = 0; i < Math.min(n, 4); i++) {
      await presets.nth(i).click()
      await expect(presets.nth(i)).toHaveAttribute('aria-pressed', 'true')
      await settle(page, 200)
    }
    await page.getByLabel('Nivel 1').selectOption({ label: 'Coordinador' })
    await page.getByLabel('Nivel 2').selectOption({ label: 'Líder' })
    await page.getByLabel('Nivel 3').selectOption({ label: 'Puesto' })
    await settle(page, 400)
    await page.getByText('Subtotales por grupo').click()
    await page.getByText(/en hoja aparte$/).click()
    await settle(page, 300)
    await done(page, w)
  })

  test('[rep-resumen] Resumen General: al elegir un coordinador salen solo sus líderes', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'resumen-general')
    const coord = coordinators.find((c) => leaders.some((l) => l.coordinatorCedula === c.personCedula))
    const name = `${coord.person.firstName} ${coord.person.lastName}`
    // La lista de líderes espera al coordinador (punto 68)
    await expect(main(page).locator('select').nth(2), 'Líder: escoge primero un coordinador').toBeDisabled()
    await main(page).locator('select').nth(1).selectOption({ label: name })
    await settle(page, 400)
    await expect(main(page).locator('select').nth(2)).toBeEnabled()
    const text = await main(page).locator('table').first().innerText()
    for (const l of leaders.filter((x) => x.coordinatorCedula === coord.personCedula)) expect(text, 'sus líderes').toContain(l.person.firstName)
    for (const l of leaders.filter((x) => x.coordinatorCedula !== coord.personCedula)) expect(text, 'no los de otros').not.toContain(`${l.person.firstName} ${l.person.lastName}`)
    await done(page, w)
  })

  test('[rep-totcoord] Totales por Coordinador: «Coincide en el censo» suma los encontrados', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const stats = await getOk('/census/cross-stats', 'admin')
    await openReport(page, 'totales-por-coordinador')
    const sum = async () => (await rows(page).allInnerTexts()).reduce((s, t) => s + Number(t.trim().split(/\s+/).pop().replace(/\D/g, '') || 0), 0)
    const all = await sum()
    await page.getByRole('radio', { name: 'Coincide en el censo', exact: true }).check()
    await settle(page, 400)
    const found = await sum()
    await page.getByRole('radio', { name: 'No coincide en el censo', exact: true }).check()
    await settle(page, 400)
    const notFound = await sum()
    expect(found + notFound, 'encontrados + no encontrados ≤ todos').toBeLessThanOrEqual(all)
    if (stats?.found != null) expect(found, 'los encontrados del cruce').toBe(stats.found)
    await page.getByRole('radio', { name: 'Todos los afiliados', exact: true }).check()
    await done(page, w)
  })

  test('[rep-porcoord] Por Coordinador: sus líderes, junto o una hoja por coordinador', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'por-coordinador')
    await pick(page, 2)
    await expect(page.getByText('2 seleccionados')).toBeVisible()
    await page.getByRole('radio', { name: /Por coordinador \(hoja\/página aparte\)/ }).check()
    await done(page, w)
  })

  test('[rep-general] Informe General por Coordinador: con uno y con varios', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'general-por-coordinador')
    await pick(page, 1)
    if (desktop(test.info())) {
      const one = await openPreview(page, 'PDF')
      test.info().annotations.push({ type: 'Con uno', description: await metaOf(one) })
      await closePreview(page)
    }
    await pick(page, 3)
    await done(page, w)
  })

  test('[rep-distrib] Distribución por Puesto: por puesto, municipio, zona y localidad suman igual', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'distribucion-por-puesto')
    const header = await main(page).getByText(/afiliados con cruce exitoso/).innerText()
    const crossed = Number(header.match(/^(\d+)/)[1])
    for (const by of ['Por Puesto', 'Por Municipio', 'Por Zona', 'Por Localidad']) {
      await main(page).getByRole('button', { name: by, exact: true }).click()
      await settle(page, 300)
      if (!desktop(test.info())) continue
      const data = await excelRows(page)
      expect(columnSum(data, /^(Cantidad de Afiliados|Afiliados|Cantidad|Total)$/i), `${by}: suma los afiliados cruzados`).toBe(crossed)
    }
    await done(page, w)
  })

  test('[rep-local] Coordinador por Localidad', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'coordinador-por-localidad')
    await pick(page, 2)
    await settle(page, 300)
    if (desktop(test.info())) {
      const data = await excelRows(page)
      expect(data.length, 'el Excel trae filas por localidad').toBeGreaterThan(1)
    }
    await done(page, w)
  })

  test('[rep-puestos] Puestos de votación por Coordinador', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'donde-vota')
    await pick(page, 2)
    await settle(page, 300)
    await expect(main(page).getByText(/COLEGIO DE PRUEBA|puesto/i).first()).toBeVisible()
    await done(page, w)
  })

  test('[rep-genafil] General de Afiliados: los filtros de censo y foto cuadran con los totales', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const stats = await getOk('/census/cross-stats', 'admin')
    await openReport(page, 'general-de-afiliados')
    await allCoordinators(page)
    const censo = main(page).locator('select').nth(1)
    await censo.selectOption({ label: 'No encontrados en el censo' })
    await settle(page, 400)
    if (stats?.notFound != null) await expect(main(page)).toContainText(String(stats.notFound))
    await main(page).locator('select').nth(2).selectOption({ label: 'Aprobadas' })
    await settle(page, 300)
    await censo.selectOption({ label: 'Todos' })
    await main(page).locator('select').nth(2).selectOption({ label: 'Todas' })
    await done(page, w)
  })

  test('[rep-porlider] Por Líder: un líder con su lista de afiliados', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'por-lider')
    await pick(page, 1)
    await settle(page, 300)
    if (desktop(test.info())) {
      const first = (await main(page).getByRole('checkbox', { name: / CC \d+/ }).first().getAttribute('aria-label')) ?? ''
      const leader = leaders.find((l) => first.includes(l.personCedula))
      const data = await excelRows(page)
      const affiliates = (await getOk('/affiliates/report-data?v=2', 'admin')).rows.length
      expect(data.length - 1, 'una fila por afiliado del líder (y no todos)').toBeLessThan(affiliates)
      expect(data.length - 1).toBeGreaterThan(0)
      void leader
    }
    await done(page, w)
  })

  test('[rep-planillas] Detallado de Planillas con filtros', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'planillas')
    // Primero los coordinadores (punto 68): trae su gente y dice cuántos son
    await pick(page, 2)
    await expect(main(page).getByText(/afiliados en \d+ líder/)).toBeVisible({ timeout: 30_000 })
    const censo = main(page).locator('select').filter({ has: page.locator('option', { hasText: /Encontrad/ }) }).first()
    if (await censo.count()) {
      const options = await censo.locator('option').allInnerTexts()
      await censo.selectOption({ label: options.find((o) => /Encontrad/.test(o)) })
      await settle(page, 300)
    }
    await done(page, w)
  })

  test('[rep-directorio] Directorio: coordinadores y líderes, de la A a la Z y por cantidad', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'directorio')
    await expect(rows(page)).toHaveCount(coordinators.length)
    await page.getByRole('group', { name: 'Qué listar' }).getByRole('button', { name: 'Líderes' }).click()
    await settle(page, 300)
    await expect(rows(page)).toHaveCount(leaders.length)
    await page.getByLabel('Ordenar por', { exact: true }).selectOption({ label: 'Afiliados' })
    await settle(page, 300)
    await done(page, w)
  })

  test('[rep-cumple] Cumpleaños y Edades: hoy, 7 días, el mes, otro mes y las edades', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'cumpleanos-y-edades')
    const when = page.getByRole('group', { name: 'Cuándo' })
    for (const label of [/^Hoy/, /^Próximos 7 días/, /^Este mes/, /^El próximo mes/]) {
      const button = when.getByRole('button', { name: label })
      const n = Number((await button.innerText()).match(/(\d+)\s*$/)?.[1] ?? 0)
      await button.click()
      await settle(page, 300)
      if (desktop(test.info())) {
        // La tabla muestra de a 100: «Ver más» hasta que salgan todas
        const more = main(page).getByRole('button', { name: /^Ver más/ })
        while (await more.count()) {
          await more.first().click()
          await settle(page, 200)
        }
        await expect(rows(page), `${await button.innerText()}`).toHaveCount(n)
      }
    }
    await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: 'Edades' }).click()
    await settle(page, 400)
    const range = main(page).getByRole('button', { name: /\d+\s*(a|–|-)\s*\d+|años/ }).first()
    if (await range.count()) {
      await range.click()
      await settle(page, 300)
    }
    await done(page, w)
  })

  test('[rep-cred] [cre-pdf] Credenciales: «Por coordinador (para repartir)» y «Todo junto»', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'credenciales')
    await page.getByRole('radio', { name: /Por coordinador \(hoja\/página aparte\)/ }).check()
    if (desktop(test.info())) {
      const apart = await openPreview(page, 'PDF')
      test.info().annotations.push({ type: 'Por coordinador', description: await metaOf(apart) })
      await closePreview(page)
    }
    await page.getByRole('radio', { name: /Todo junto/ }).check()
    await done(page, w)
  })

  test('[rep-cruces] Cruces: quién se quedó con cada cédula', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const claims = await getOk('/affiliates/claims', 'admin')
    await openReport(page, 'cruces')
    await expect(main(page)).toContainText(`${claims.length} cruce`)
    await main(page).getByRole('button', { name: 'Seleccionar todos' }).first().click()
    if (claims.length && desktop(test.info())) {
      const data = await excelRows(page)
      expect(data.flat().join(' '), 'el Excel trae las cédulas cruzadas').toContain(claims[0].cedula)
    }
    await done(page, w)
  })

  test('[rep-noenc] No encontrados en censo: por coordinador y líder, y una hoja por coordinador', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await openReport(page, 'no-encontrados')
    const coord = main(page).getByLabel('Coordinador', { exact: true })
    const leader = main(page).getByLabel('Líder', { exact: true })
    await expect(leader, 'Líder espera a que se escoja un coordinador').toBeDisabled()
    const options = await coord.locator('option').allInnerTexts()
    if (options.length > 1) {
      // «MARÍA GÓMEZ (58)»: al escogerlo, la lista queda con esos 58
      const count = options[1].match(/\(([\d.]+)\)$/)[1].replace(/\./g, '\\.')
      await coord.selectOption({ index: 1 })
      await settle(page, 300)
      await expect(leader).toBeEnabled()
      await expect(main(page).getByText(new RegExp(`^${count} no encontrados? · de`))).toBeVisible()
      await coord.selectOption({ index: 0 })
      await expect(leader).toBeDisabled()
      if (desktop(test.info())) {
        await main(page).getByLabel('Por coordinador (hoja/página aparte)').check()
        const dialog = await openPreview(page, 'Excel')
        const sheets = options.length - 1
        await expect(dialog.getByText(sheets > 1 ? new RegExp(`^Excel · ${sheets} hojas`) : /^Excel · [\d.]+ filas/)).toBeVisible()
        await closePreview(page)
      }
    }
    await done(page, w)
  })
})

// Fichas para imprimir: los líderes de un coordinador, sin foto ni lista de afiliados. Solo mira:
// arma el PDF en la vista previa y la cierra.
test('[inf-fichas] Fichas para imprimir: los líderes de un coordinador, escogiendo qué sale', async ({ page }, info) => {
  test.skip(info.project.name !== 'computador', 'la vista previa se prueba en el computador')
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const w = await enterAs(page, 'admin')
  await page.goto('/#/informes?informe=fichas')
  await settle(page, 800)
  await page.getByRole('button', { name: 'Los líderes de un coordinador', exact: true }).click()
  const select = page.getByLabel('Coordinador')
  const first = await select.locator('option').nth(1).getAttribute('value')
  await select.selectOption(first)
  await page.getByLabel(/^Sus afiliados/).uncheck()
  if (await page.getByLabel('Foto', { exact: true }).count()) await page.getByLabel('Foto', { exact: true }).uncheck()
  await expect(page.getByText(/^Salen \d+ fichas?$/)).toBeVisible()
  await page.getByRole('button', { name: 'Ver las fichas' }).click()
  const dialog = page.getByRole('dialog', { name: 'Vista previa' })
  await expect(dialog).toBeVisible({ timeout: 120_000 })
  await expect(dialog.getByRole('button', { name: /^Qué sale: \d+ de \d+/ })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Descargar PDF' }).last()).toBeEnabled({ timeout: 90_000 })
  await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
  await expectHealthy(page, w)
})

test('[inf-fichas-roles] Fichas para imprimir: sale solo lo marcado, aunque alguien tenga dos roles', async ({ page }, info) => {
  test.skip(info.project.name !== 'computador', 'la vista previa se prueba en el computador')
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')
  const w = await enterAs(page, 'admin')
  await page.goto('/#/informes?informe=fichas')
  await settle(page, 800)
  // Los afiliados de un líder: el líder suele ser afiliado de sí mismo (también es líder)
  await page.getByRole('button', { name: 'Los afiliados de un líder', exact: true }).click()
  const coordinator = page.getByLabel('Coordinador')
  await coordinator.selectOption(await coordinator.locator('option').nth(1).getAttribute('value'))
  const leader = page.getByLabel('Líder')
  const summary = page.getByText(/^Salen \d+ fichas?$|^No hay a quién/)
  const options = await leader.locator('option').count()
  let found = false
  for (let i = 1; i < Math.min(options, 6) && !found; i++) {
    await leader.selectOption(await leader.locator('option').nth(i).getAttribute('value'))
    await expect(summary).toBeVisible({ timeout: 20_000 })
    found = /^Salen/.test(await summary.innerText())
  }
  test.skip(!found, 'los primeros líderes no tienen afiliados')
  await page.getByRole('button', { name: 'Solo los datos' }).click()
  await page.getByRole('button', { name: 'Ver las fichas' }).click()
  const dialog = page.getByRole('dialog', { name: 'Vista previa' })
  await expect(dialog.getByRole('button', { name: 'Descargar PDF' }).last()).toBeEnabled({ timeout: 120_000 })
  // En la vista previa solo están marcados los datos, también para quien es además líder
  await dialog.getByRole('button', { name: /^Qué sale/ }).click()
  const picker = page.getByRole('dialog', { name: 'Qué sale en la ficha' })
  const boxes = picker.getByRole('checkbox')
  await expect(boxes.first()).toBeVisible()
  for (let i = 0; i < (await boxes.count()); i++) {
    const box = boxes.nth(i)
    const label = (await box.locator('xpath=ancestor::label[1]').innerText()).split('\n')[0]
    expect(await box.isChecked(), label).toBe(/^(Datos personales|Dónde vota|Como afiliado)/.test(label))
  }
  await page.keyboard.press('Escape')
  const close = page.getByRole('button', { name: 'Cerrar vista previa' })
  if (await close.count()) await close.click()
  await expectHealthy(page, w)
})
