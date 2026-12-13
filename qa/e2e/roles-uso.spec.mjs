import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { session } from '../lib/api.mjs'
import { enterAs, settle, expectHealthy, resetWatch, ficha } from './lib.mjs'

// Los paneles de cada rol usados como lo haría esa persona: el coordinador (filtros, cambiar de rol,
// lo que no entró), el líder, los pedagogos (ubicación, mapa, tarjetas), el Supervisor y el Visor
// (qué ven y qué no). Solo se mira: nada se guarda.

const has = (role) => CONFIGURED_ROLES.includes(role)
const phone = (info) => info.project.name !== 'computador'
const nav = (page) => page.getByRole('navigation').first()

async function openMenu(page) {
  const burger = page.getByRole('button', { name: 'Abrir menú' })
  if (await burger.isVisible().catch(() => false)) await burger.click()
}

test.describe('Coordinador', () => {
  test.skip(!has('coordinator'), 'sin usuario Coordinador')

  test('[coo-filtros] en «Mis Líderes», los filtros y el buscador cambian la lista', async ({ page }) => {
    const w = await enterAs(page, 'coordinator')
    await page.goto('/')
    await settle(page, 800)
    const tab = page.getByRole('tab', { name: 'Mis Líderes' })
    test.skip(!(await tab.count()), 'el Admin no le habilitó «Mis Líderes» al coordinador de prueba')
    await tab.click()
    await settle(page, 500)
    // Cada líder es una fila que se abre (la lista dice el nombre y cómo va; la cédula y el celular, al abrirlo)
    const leaders = page.getByRole('list', { name: 'Tus líderes' }).getByRole('button', { expanded: false })
    const all = Number((await page.getByRole('button', { name: /^Todos \d+/ }).innerText()).match(/\d+/)[0])
    await expect(leaders).toHaveCount(all)
    for (const chip of await page.getByRole('button', { name: /^(Completos|A medias|Sin empezar|Sin afiliados) \d+/ }).all()) {
      const label = await chip.innerText()
      await chip.click()
      await expect(leaders, `«${label}»`).toHaveCount(Number(label.match(/(\d+)\s*$/)[1]))
    }
    await page.getByRole('button', { name: /^Todos \d+/ }).click()
    const firstName = (await leaders.first().locator('p').first().innerText()).trim()
    await page.getByPlaceholder(/Buscar líder/).fill(firstName.split(' ')[0])
    await expect(leaders.first()).toContainText(firstName)
    // Abierto: la cédula y, si tiene celular, «Llamar»
    await leaders.first().click()
    await expect(page.getByRole('list', { name: 'Tus líderes' }).getByText(/^CC /).first()).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[coo-noentro] «Lo que no entró» trae cada registro con su motivo y fecha, o dice que todo entró', async ({ page }) => {
    const w = await enterAs(page, 'coordinator')
    await page.goto('/')
    await settle(page, 800)
    const tab = page.getByRole('tab', { name: 'Lo que no entró' })
    test.skip(!(await tab.count()), 'el Admin no le muestra «lo que no entró» al coordinador de prueba')
    await tab.click()
    await settle(page, 500)
    const empty = page.getByText(/Todo lo que has enviado ha entrado/)
    if (await empty.count()) {
      test.info().annotations.push({ type: 'sin datos', description: 'el coordinador de prueba no tiene registros que no entraron: se revisó el aviso' })
      await expect(empty).toBeVisible()
    } else {
      const again = page.getByRole('button', { name: /Digitar otra vez/ }).first()
      await expect(page.getByText(/\d{1,2} (de )?\w+|\d{1,2}\/\d{1,2}/).first(), 'la fecha').toBeVisible()
      await again.click()
      await settle(page, 400)
      await expect(page.getByRole('tab', { name: 'Digitar', selected: true }), 'lleva a digitar con su líder').toBeVisible()
    }
    await expectHealthy(page, w)
  })

  test('[coo-rol] si el coordinador también es líder, pasa al panel de líder y vuelve', async ({ page }) => {
    const s = await session('coordinator')
    test.skip(!s.user.otherRole, 'el coordinador de prueba no es también líder')
    const w = await enterAs(page, 'coordinator')
    await page.goto('/')
    await settle(page, 800)
    await page.getByRole('button', { name: /Cambiar a|Ver como|Pasar a/ }).first().click()
    await settle(page, 800)
    await expect(page.getByRole('heading', { name: 'Mis Afiliados' })).toBeVisible()
    await page.getByRole('button', { name: /Cambiar a|Ver como|Pasar a/ }).first().click()
    await settle(page, 800)
    await expect(page.getByRole('tablist', { name: 'Qué ver' })).toBeVisible()
    await expectHealthy(page, w)
  })
})

test.describe('Líder', () => {
  test.skip(!has('leader'), 'sin usuario Líder')

  test('[lid-puesto] [lid-lista] el afiliado que no se ha cruzado dice «pendiente de cruce»; los filtros cuadran', async ({ page }) => {
    const w = await enterAs(page, 'leader')
    await page.goto('/')
    await settle(page, 800)
    const pending = page.getByText('Pendiente de cruce')
    if (await pending.count()) await expect(pending.first()).toBeVisible()
    else test.info().annotations.push({ type: 'sin datos', description: 'el líder de prueba no tiene afiliados sin cruzar' })
    // Los filtros: cada uno deja los que dice
    const cards = page.getByText(/^CC \d+$/)
    const all = Number((await page.getByRole('button', { name: /^Todos \d+/ }).innerText()).match(/\d+/)[0])
    await expect(cards).toHaveCount(all)
    let sum = 0
    for (const chip of await page.getByRole('button', { name: /^(Sin foto|Por validar|Rechazados|Validados) \d+/ }).all()) {
      const label = await chip.innerText()
      const n = Number(label.match(/(\d+)\s*$/)[1])
      await chip.click()
      await expect(cards, `«${label}»`).toHaveCount(n)
      sum += n
    }
    expect(sum, 'los filtros suman todos').toBe(all)
    await expectHealthy(page, w)
  })
})

test.describe('Pedagogos', () => {
  test('[pdg-ubic] con la ubicación exigida: sin permiso explica qué hacer; con permiso entra', async ({ browser }, info) => {
    test.skip(!has('pedagogo'), 'sin usuario Pedagogo')
    test.skip(!phone(info), 'se prueba en el celular')
    const s = await session('pedagogo')
    const device = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: info.project.use.baseURL }
    // Sin permiso de ubicación
    const denied = await browser.newContext({ ...device, permissions: [] })
    const p1 = await denied.newPage()
    await enterAs(p1, 'pedagogo')
    await p1.goto('/')
    await settle(p1, 1200)
    const needs = p1.getByText('Se necesita tu ubicación')
    if (await needs.count()) {
      // Pide el permiso; si ya se negó, dice cómo activarlo y deja reintentar
      await expect(p1.getByRole('button', { name: /^(Activar ubicación|Reintentar)$/ })).toBeVisible()
      await expect(p1.getByText(/Toca el candado|configuración de tu navegador/).first()).toBeVisible()
    } else test.info().annotations.push({ type: 'sin datos', description: 'la campaña de prueba no exige ubicación a los pedagogos' })
    await denied.close()
    // Con permiso: su panel
    const granted = await browser.newContext({ ...device, permissions: ['geolocation'], geolocation: { latitude: 10.9685, longitude: -74.7813 } })
    const p2 = await granted.newPage()
    const w = await enterAs(p2, 'pedagogo')
    await p2.goto('/')
    await settle(p2, 1200)
    await expect(p2.getByText(/Pedagogía — Líderes/)).toBeVisible()
    await expectHealthy(p2, w)
    await granted.close()
    void s
  })

  test('[pdg-mapa] el pedagogo ve sus líderes en el mapa con un orden sugerido', async ({ page }) => {
    test.skip(!has('pedagogo'), 'sin usuario Pedagogo')
    const w = await enterAs(page, 'pedagogo')
    await page.goto('/')
    await settle(page, 1000)
    // Los filtros por resultado de la visita cuadran con la lista
    const all = Number((await page.getByRole('button', { name: /^Todos \d+/ }).innerText()).match(/\d+/)[0])
    const leaders = page.locator('main').getByRole('button', { name: / CC \d+ / })
    await expect(leaders).toHaveCount(all)
    await page.getByRole('button', { name: 'Ver mapa' }).click()
    await settle(page, 1500)
    await expect(page.getByText(/orden|sugerid|ruta/i).first()).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[pda-contacto] [pda-rondas] el pedagogo de afiliados abre un líder: tarjetas con dirección y celular para llamar', async ({ page }) => {
    test.skip(!has('pedagogo_afiliados'), 'sin usuario Pedagogo de Afiliados')
    const w = await enterAs(page, 'pedagogo_afiliados')
    await page.goto('/')
    await settle(page, 1000)
    const coords = page.locator('main').getByRole('button', { name: /^Coordinador: / })
    test.skip(!(await coords.count()), 'el pedagogo de prueba no tiene líderes asignados en la ronda')
    await coords.first().click()
    const leader = page.locator('main').getByRole('button', { name: /^(?!Coordinador:).* CC \d+ .*Tel:/ }).first()
    await leader.click()
    await settle(page, 1000)
    const calls = page.locator('main a[href^="tel:"]')
    expect(await calls.count(), 'los afiliados con celular tienen el botón para llamar').toBeGreaterThan(0)
    await expect(calls.first()).toHaveAttribute('href', /^tel:\d{7,}/)
    await expect(page.locator('main').getByText(/CALLE|CARRERA|Dir/).first(), 'la dirección').toBeVisible()
    // Las rondas: con foto, sin foto y para eliminar
    for (const chip of await page.getByRole('button', { name: /^(Con foto|Sin foto|Para eliminar)/ }).all()) await chip.click()
    await expectHealthy(page, w)
  })
})

test.describe('Supervisor y Visor', () => {
  test('[rol-sup-menu] [rol-sup-informes] el Supervisor no ve lo que no le toca; en Informes no ve Credenciales y sí guarda formatos', async ({ page }) => {
    test.skip(!has('supervisor'), 'sin usuario Supervisor')
    const w = await enterAs(page, 'supervisor')
    await page.goto('/#/inicio')
    await settle(page)
    await openMenu(page)
    const menu = await nav(page).innerText()
    await nav(page).getByRole('button', { name: /Inicio/ }).click()
    for (const hidden of ['Cargas', 'Digitadores', 'Revisión de fotos', 'Censo', 'Transporte', 'Credenciales', 'Configuración'])
      expect(menu, `el Supervisor no ve «${hidden}»`).not.toContain(hidden)
    // Llamadas sí, pero solo para consultar
    if (menu.includes('Llamadas')) {
      await page.goto('/#/llamadas')
      await settle(page)
      for (const word of [/^Borrar/, /^Subir Excel/, /^Asignar/])
        await expect(page.locator('main').getByRole('button', { name: word }), `Llamadas del Supervisor: sin ${word}`).toHaveCount(0)
    }
    await page.goto('/#/informes')
    await settle(page)
    await page.getByPlaceholder(/Buscar un informe/).fill('credenciales')
    await expect(page.locator('main').getByRole('button', { name: /^Reporte de Credenciales|^Credenciales Quién/ })).toHaveCount(0)
    await page.getByPlaceholder(/Buscar un informe/).fill('')
    await expect(page.getByRole('button', { name: '★ Guardar formato' })).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[rol-vis-menu] [fmt-visor] [ped-visor] el Visor solo consulta: ve Transporte, usa formatos sin guardarlos y Pedagogía sin botones para cambiar', async ({ page }) => {
    test.skip(!has('viewer'), 'sin usuario Visor')
    const w = await enterAs(page, 'viewer')
    await page.goto('/#/inicio')
    await settle(page)
    await openMenu(page)
    await expect(nav(page).getByRole('button', { name: /Transporte/ })).toBeVisible()
    // Desde el menú (en el celular se cierra solo al elegir)
    await nav(page).getByRole('button', { name: /Informes/ }).click()
    await settle(page)
    await expect(page.getByRole('button', { name: '★ Guardar formato' })).toHaveCount(0)
    await page.getByPlaceholder(/Buscar un informe/).fill('A a la Z')
    await page.locator('main').getByRole('button', { name: /^Coordinadores de la A a la Z/ }).click()
    await settle(page, 600)
    expect(page.url(), 'el formato abre su informe').toContain('informe=directorio')
    resetWatch(w)
    for (const sub of ['lideres', 'afiliados']) {
      await page.goto(`/#/pedagogia/${sub}`)
      await settle(page, 800)
      for (const word of ['Asignar', 'Crear', 'Quitar', 'Borrar', 'Eliminar'])
        await expect(page.locator('main').getByRole('button', { name: new RegExp(`^${word}`) }), `Pedagogía ${sub}: sin «${word}»`).toHaveCount(0)
      await expectHealthy(page, w)
    }
    // La ficha, solo de consulta
    await page.goto('/#/organizacion/coordinadores')
    await settle(page)
    await page.locator('main').getByRole('button', { name: /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+( [a-záéíóúñA-ZÁÉÍÓÚÑ]+)+$/ }).first().click()
    await expect(ficha(page).getByText('Ficha de consulta — aquí solo se mira.')).toBeVisible()
    await expect(ficha(page).getByRole('button', { name: /^Editar/ })).toHaveCount(0)
    await expectHealthy(page, w)
  })
})
