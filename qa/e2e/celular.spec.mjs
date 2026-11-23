import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { enterAs, watch, settle, expectHealthy, resetWatch, preview, previewReady, watchPrintAndShare } from './lib.mjs'

// Lo propio del celular: el menú ☰, que el iPhone no agrande la pantalla al tocar un campo,
// Organización en tarjetas, el mapa con el menú encima, sacar un PDF y un Excel y compartirlo, y
// las pantallas con una conexión lenta (como datos móviles). Solo se mira: nada se guarda.

test.beforeEach(({}, info) => test.skip(info.project.name === 'computador', 'esto es del celular'))
const has = (role) => CONFIGURED_ROLES.includes(role)

test.describe('Celular', () => {
  test('[ent-menucel] el menú ☰ se abre, se elige una opción y se cierra solo', async ({ page }) => {
    test.skip(!has('admin'), 'sin usuario Admin')
    const w = await enterAs(page, 'admin')
    await page.goto('/#/inicio')
    await settle(page)
    const nav = page.getByRole('navigation').first()
    const item = nav.getByRole('button', { name: 'Organización' })
    await expect(item, 'el menú empieza cerrado').not.toBeInViewport()
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    await expect(item).toBeInViewport()
    await item.click()
    await expect(item, 'el menú se cierra solo').not.toBeInViewport()
    await expect(page).toHaveURL(/#\/organizacion/)
    await expectHealthy(page, w)
  })

  test('[ent-zoom] los campos van con letra de 16 px o más (así el iPhone no agranda la pantalla)', async ({ page }) => {
    test.skip(!has('admin'), 'sin usuario Admin')
    const small = []
    const check = async (where) => {
      const found = await page.evaluate(() =>
        [...document.querySelectorAll('input, select, textarea')]
          .filter((el) => el.offsetParent !== null && !['checkbox', 'radio', 'range', 'file', 'hidden'].includes(el.type))
          .map((el) => ({ size: parseFloat(getComputedStyle(el).fontSize), name: el.getAttribute('aria-label') || el.placeholder || el.name || el.type }))
          .filter((x) => x.size < 16),
      )
      for (const f of found) small.push(`${where}: «${f.name}» con ${f.size}px`)
    }
    watch(page)
    await page.goto('/')
    await settle(page)
    await check('Entrada')
    await enterAs(page, 'admin')
    for (const [where, hash] of [
      ['Buscar', 'buscar'],
      ['Organización', 'organizacion/afiliados'],
      ['Informes', 'informes?informe=general-de-afiliados'],
      ['Cargas › Manual', 'cargas/manual'],
      ['Digitadores', 'digitadores'],
      ['Llamadas', 'llamadas'],
    ]) {
      await page.goto(`/#/${hash}`)
      await settle(page)
      await check(where)
    }
    expect(small, 'campos que harían que el iPhone agrande la pantalla').toEqual([])
  })

  test('[org-cel] las cuatro pestañas de Organización salen como tarjetas, sin salirse de la pantalla', async ({ page }) => {
    test.skip(!has('admin'), 'sin usuario Admin')
    const w = await enterAs(page, 'admin')
    for (const tab of ['grupos', 'coordinadores', 'lideres', 'afiliados']) {
      resetWatch(w)
      await page.goto(`/#/organizacion/${tab}`)
      await settle(page)
      if (tab !== 'grupos') await expect(page.locator('main table'), `${tab}: en tarjetas, no en tabla`).toBeHidden()
      await test.step(tab, () => expectHealthy(page, w))
    }
  })

  test('[map-cel] el mapa no tapa el menú', async ({ page }) => {
    test.skip(!has('admin'), 'sin usuario Admin')
    const w = await enterAs(page, 'admin')
    await page.goto('/#/mapa')
    await settle(page, 2000)
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    const item = page.getByRole('navigation').first().getByRole('button', { name: 'Inicio' })
    const box = await item.boundingBox()
    const onTop = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('nav') !== null, [box.x + box.width / 2, box.y + box.height / 2])
    expect(onTop, 'el menú queda encima del mapa').toBe(true)
    await item.click()
    await expect(page).toHaveURL(/#\/inicio/)
    await expectHealthy(page, w)
  })

  test('[cel-informes] [vp-compartir] desde el celular se saca un PDF y un Excel, y el PDF se comparte', async ({ page }) => {
    test.skip(!has('admin'), 'sin usuario Admin')
    await watchPrintAndShare(page, { share: true })
    const w = await enterAs(page, 'admin')
    await page.goto('/#/informes?informe=directorio')
    await settle(page, 800)
    await page.locator('main').getByRole('button', { name: /^Ver Excel/ }).first().click()
    let dialog = await previewReady(page)
    await expect(dialog.getByRole('button', { name: 'Descargar Excel' })).toBeVisible()
    await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
    await page.locator('main').getByRole('button', { name: /^Ver PDF/ }).first().click()
    dialog = await previewReady(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, 'la vista previa cabe en la pantalla').toBeLessThanOrEqual(1)
    await dialog.getByRole('button', { name: 'Compartir / Imprimir' }).click()
    await expect.poll(() => page.evaluate(() => window.__qa.shared)).toEqual([expect.stringMatching(/\.pdf \(application\/pdf\)$/)])
    await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
    await expect(preview(page)).toBeHidden()
    await expectHealthy(page, w)
  })

  test('[cel-lento] con una conexión lenta (como datos móviles), las pantallas cargan en un tiempo razonable', async ({ page }) => {
    test.skip(!has('admin'), 'sin usuario Admin')
    test.setTimeout(180_000)
    const w = await enterAs(page, 'admin')
    // La app ya abierta (en la QA local las pantallas vienen del servidor de desarrollo, archivo por
    // archivo: su primera carga no se parece a la del servidor real). Lo que se mide es lo que
    // cada pantalla trae del servidor con datos lentos. Informes también se abre antes: carga el código de todos
    // sus informes, que en desarrollo va archivo por archivo sin comprimir (más de 1 MB, unos 26 s con estos datos
    // lentos); armado para el servidor real son 47 KB.
    await page.goto('/#/informes?informe=directorio')
    await settle(page)
    await page.goto('/#/inicio')
    await settle(page)
    // 3G lenta: 400 ms de demora y unos 400 kbps
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 25_000 })
    const times = []
    for (const [where, hash] of [
      ['Organización', 'organizacion/lideres'],
      ['Inicio', 'inicio'],
      ['Buscar', 'buscar'],
      ['Informes', 'informes?informe=directorio'],
    ]) {
      const started = Date.now()
      await page.goto(`/#/${hash}`)
      await settle(page, 200)
      const s = (Date.now() - started) / 1000
      times.push(`${where} ${s.toFixed(1)} s`)
      expect(s, `${where} carga en menos de 30 s con datos lentos`).toBeLessThan(30)
    }
    test.info().annotations.push({ type: 'Con datos lentos', description: times.join(' · ') })
    await expectHealthy(page, w)
  })
})
