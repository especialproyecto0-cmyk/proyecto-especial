import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { getOk } from '../lib/api.mjs'
import { enterAs, settle, expectHealthy, resetWatch, ficha } from './lib.mjs'

// Inicio (pendientes y llamadas), Buscar y cumpleaños, el link de una pantalla y el botón de volver
// arriba, usados como lo haría el Admin. Solo se mira: nada se guarda.

const sumOf = (labels) => labels.reduce((s, l) => s + Number(l.match(/cumplen? (\d+)/)?.[1] ?? 0), 0)

test.describe('Inicio y Buscar', () => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')

  test('[ini-pend] cada pendiente de Inicio lleva a donde se resuelve', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/inicio')
    await settle(page)
    const box = page.getByRole('heading', { name: 'Pendientes' }).locator('xpath=following-sibling::*[1]')
    const items = box.getByRole('button')
    const count = await items.count()
    if (!count) {
      await expect(page.getByText('Nada pendiente por ahora.')).toBeVisible()
      return
    }
    const where = { fotos: /#\/fotos/, pedagog: /#\/pedagogia/, censo: /#\/censo/, digit: /#\/cargas/, llam: /#\/llamadas/, corregir: /#\/verificacion/ }
    for (let i = 0; i < count; i++) {
      const button = box.getByRole('button').nth(i)
      const label = (await button.innerText()).toLowerCase()
      await button.click()
      await settle(page, 300)
      const expected = Object.entries(where).find(([word]) => label.includes(word))?.[1]
      if (expected) expect(page.url(), `«${label.split('\n')[0]}» lleva a su pantalla`).toMatch(expected)
      else expect(page.url(), `«${label.split('\n')[0]}» sale de Inicio`).not.toMatch(/#\/inicio/)
      await expectHealthy(page, w)
      resetWatch(w)
      await page.goto('/#/inicio')
      await settle(page)
    }
  })

  test('[ini-llam] la tarjeta de Llamadas de Inicio cuadra con el historial', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    // El historial va por páginas: el total de todas y el de las confirmadas (punto 58)
    const all = (await getOk('/calls?limit=1', 'admin')).total
    const confirmed = (await getOk('/calls?limit=1&result=confirmado', 'admin')).total
    await page.goto('/#/inicio')
    await settle(page)
    const card = page.getByRole('heading', { name: 'Llamadas', level: 3 }).locator('xpath=..')
    await expect(card).toBeVisible()
    const text = (await card.innerText()).replace(/\s+/g, ' ')
    expect(text, 'cuántas llamadas se hicieron').toContain(`${all} llamadas hechas`)
    expect(text, 'cuántos confirmaron').toMatch(new RegExp(`${confirmed} confirmados?`))
    await expectHealthy(page, w)
  })

  test('[bus-cal] el calendario de cumpleaños cambia de mes y sus números cuadran', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/buscar')
    await settle(page)
    const cal = page.getByRole('region', { name: 'Cumpleaños' })
    for (let step = 0; step < 3; step++) {
      const month = await cal.getByRole('heading', { level: 4 }).first().innerText()
      const days = await cal.getByRole('button', { name: /^\d+ de \w+: cumplen? \d+/ }).evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') ?? b.textContent))
      const all = Number((await cal.getByRole('button', { name: /^Todos \d+/ }).innerText()).match(/\d+/)[0])
      expect(sumOf(days), `${month}: los días suman lo de «Todos»`).toBe(all)
      await cal.getByRole('button', { name: 'Mes siguiente' }).click()
      await expect(cal.getByRole('heading', { level: 4 }).first(), 'pasa al mes siguiente').not.toHaveText(month)
    }
    await cal.getByRole('button', { name: 'Mes anterior' }).click()
    await expectHealthy(page, w)
  })

  test('[bus-det] tocar un día de cumpleaños muestra quiénes, con su teléfono y su ficha', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/buscar')
    await settle(page)
    const cal = page.getByRole('region', { name: 'Cumpleaños' })
    let day = cal.getByRole('button', { name: /^\d+ de \w+: cumplen? \d+/ }).first()
    for (let i = 0; i < 3 && !(await day.count()); i++) {
      await cal.getByRole('button', { name: 'Mes siguiente' }).click()
      day = cal.getByRole('button', { name: /^\d+ de \w+: cumplen? \d+/ }).first()
    }
    test.skip(!(await day.count()), 'nadie cumple años en los próximos meses')
    const label = await day.getAttribute('aria-label')
    await day.click()
    const date = label.split(':')[0]
    const list = cal.getByRole('region', { name: new RegExp(date, 'i') }).or(cal.getByRole('region').filter({ hasText: date })).first()
    await expect(list).toBeVisible()
    const people = list.getByRole('listitem')
    expect(await people.count(), `${label}`).toBe(Number(label.match(/(\d+)$/)[1]))
    const first = people.first()
    const call = first.getByRole('link', { name: /^Llamar a / })
    if (await call.count()) await expect(call).toHaveAttribute('href', /^tel:\d+/)
    const name = (await first.getByRole('button').first().innerText()).split('\n')[0].trim()
    await first.getByRole('button').first().click()
    // El detalle: su celular para llamar o escribirle, y el botón para ver la ficha completa
    const detail = page.getByRole('button', { name: 'Ver ficha completa' }).locator('xpath=ancestor::div[.//text()[contains(., "Cédula")]][1]')
    await expect(detail.getByText(name).first()).toBeVisible()
    await expect(detail.getByText(/^Celular:/)).toBeVisible()
    await expect(detail.getByRole('link', { name: /Llamar/ })).toHaveAttribute('href', /^tel:\d+/)
    await page.getByRole('button', { name: 'Ver ficha completa' }).click()
    await expect(ficha(page).getByRole('heading', { name, level: 3 })).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[ent-link] el link de una pantalla abierto en otra pestaña muestra lo mismo', async ({ page, context }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/informes?informe=directorio')
    await settle(page, 800)
    await page.getByLabel('Ordenar por', { exact: true }).selectOption('cedula')
    await settle(page, 400)
    const url = page.url()
    expect(url, 'el orden queda en el link').toContain('orden=cedula')
    const other = await context.newPage()
    const w2 = await enterAs(other, 'admin')
    await other.goto(url)
    await settle(other, 800)
    await expect(other.getByLabel('Ordenar por', { exact: true })).toHaveValue('cedula')
    await expect(other.getByRole('heading', { level: 2 }).first()).toHaveText(await page.getByRole('heading', { level: 2 }).first().innerText())
    await expectHealthy(page, w)
    await expectHealthy(other, w2)
  })

  test('[ent-arriba] en una lista larga sale el botón de volver arriba y funciona', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/organizacion/afiliados')
    await settle(page)
    const tall = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight * 2.5)
    test.skip(!tall, 'la lista de prueba no es tan larga')
    const up = page.getByRole('button', { name: 'Volver arriba' })
    await expect(up).toBeHidden()
    await page.mouse.wheel(0, 100000)
    await expect(up).toBeVisible()
    await up.click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(10)
    await expectHealthy(page, w)
  })
})
