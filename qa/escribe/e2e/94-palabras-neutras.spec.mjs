import { expect, test } from '@playwright/test'
import { credentialFor } from '../../lib/env.mjs'
import { login, request, session } from '../../lib/api.mjs'
import { settle } from '../../e2e/lib.mjs'
import {
  PRIVATE,
  RUN,
  accountFor,
  enterAs,
  enterWith,
  expectHealthy,
  loginAs,
  makeAffiliate,
  makeCoordinator,
  makeLeader,
  ok,
} from '../lib.mjs'

// Punto 94, fase 1 (docs/adr/0023): palabras neutras para la gente de calle, y la frase, el color y el fondo del
// modo discreto. Con las dos cosas prendidas, en la copia de la QA:
// - el Super Admin ve sus dos líneas («Modo discreto» y «Palabras neutras»), las palabras de listas cerradas,
//   el Revisor sin marcar y «Así lo ve un promotor»;
// - la entrada (sin sesión) dice el nombre y la frase, con el color y el fondo escogidos;
// - el coordinador, su ayudante, el líder y el líder que digita abren sus pantallas y en ninguna aparece «líder»,
//   «coordinador», «campaña», «afiliado», «voto», «elecciones», «puesto de votación», «mesa» ni «EVE»;
// - el Admin sigue viendo las palabras de siempre y, en Configuración, una línea con lo que ve la gente de calle.
// Al final queda como estaba. Abre el panel del Super Admin (sus tarjetas muestran los códigos de seguridad): sin
// capturas, ni videos, ni trazas.
test.use(PRIVATE)
test.describe.configure({ mode: 'serial' })

const FILE = 94
const NAME = 'Agenda QA'
const PHRASE = 'Registro de visitas'
const WORDS = {
  campaign: 'programa',
  coordinator: 'gestor',
  leader: 'promotor',
  affiliate: 'contacto',
  pedagogo: 'visitador',
  votingPlace: 'sede',
  table: 'grupo',
  votes: 'contactos',
  electionDay: 'día de la jornada',
}
const ROLES = ['coordinator', 'ayudante', 'leader', 'digitador', 'llamador', 'pedagogo', 'pedagogo_afiliados', 'encargado_punto']
// Lo que no puede salir en las pantallas de la gente de calle
const FORBIDDEN = [
  ['líder', /l[ií]der/i],
  ['coordinador', /coordinador/i],
  ['campaña', /campa[ñn]a/i],
  ['afiliado', /afiliad/i],
  ['voto', /\bvot(o|os|ar|ante|antes)\b/i],
  ['elecciones', /elecci[oó]n/i],
  ['puesto de votación', /puesto de votaci[oó]n/i],
  ['mesa', /\bmesas?\b/i],
  ['EVE', /\bEVE\b/],
]
const inDays = (days) => new Date(Date.now() + days * 24 * 3600 * 1000).toISOString()
const c = {}

test.beforeAll(async () => {
  const admin = await session('admin')
  c.name = admin.user.campaign.name
  c.discreet = (await request('GET', '/platform/discreet-mode', { role: 'superadmin' })).data
  c.words = (await request('GET', '/platform/neutral-words', { role: 'superadmin' })).data
  await ok('PATCH', '/platform/discreet-mode', 'superadmin', {
    discreet: true,
    discreetName: NAME,
    bare: false,
    phrase: PHRASE,
    color: 'verde',
    background: 'crema',
  })
  await ok('PATCH', '/platform/neutral-words', 'superadmin', { on: true, words: WORDS, roles: ROLES })

  // La gente de la prueba, con nombres que no dicen ninguna de las palabras de siempre
  c.coord = await makeCoordinator(FILE, 1, { firstName: 'NORA', lastName: `PRUEBA ${RUN}` })
  c.leaderA = await makeLeader(FILE, 2, c.coord.cedula, { firstName: 'PABLO', lastName: `PRUEBA ${RUN}` })
  c.leaderB = await makeLeader(FILE, 3, c.coord.cedula, { firstName: 'ROSA', lastName: `PRUEBA ${RUN}` })
  await makeAffiliate(FILE, 4, c.leaderA.cedula, { firstName: 'LUZ', lastName: `PRUEBA ${RUN}` })
  await makeAffiliate(FILE, 5, c.leaderA.cedula, { firstName: 'TOMAS', lastName: `PRUEBA ${RUN}` })
  await ok('PATCH', '/coordinator-access', 'admin', {
    cedulas: [c.coord.cedula],
    set: { showLeaders: true, digitEnabled: true, digitUntil: inDays(10), showRejected: true },
  })
  // Las cuentas nacen después de prender las palabras: su entrada ya las trae
  c.coordAccount = await accountFor('admin', c.coord.cedula, 'coordinator')
  c.leaderAccount = await accountFor('admin', c.leaderA.cedula, 'leader')
  c.digitAccount = await accountFor('admin', c.leaderB.cedula, 'leader')
  await ok('PATCH', '/leader-digit', 'admin', { cedulas: [c.leaderB.cedula], action: 'on', until: 'coordinator' })
  const helpers = await ok('POST', '/coordinator-helpers', 'admin', { coordinator: c.coord.cedula, name: 'Marta Prueba' })
  c.helper = helpers.helpers.find((h) => /Marta/i.test(h.name))
  // Sin la foto obligatoria, para llegar al formulario de digitar (se deja como estaba)
  c.photoRequired = (await ok('GET', '/coordinator-digit/me', c.coordAccount)).photoRequired
  await ok('PATCH', '/coordinator-access/settings', 'admin', { photoRequired: false })
  // Una actividad solo para este gestor, para abrir su pestaña
  c.activity = await ok('POST', '/activities', 'admin', {
    name: `Entrega de mercados ${RUN}`,
    who: 'coordinators',
    scope: 'some',
    coordinators: [c.coord.cedula],
  })
})

test.afterAll(async () => {
  if (c.activity?.id) await request('DELETE', `/activities/${c.activity.id}`, { role: 'admin' })
  if (c.helper?.id) await request('DELETE', `/coordinator-helpers/${c.helper.id}`, { role: 'admin' })
  if (c.leaderB) await request('PATCH', '/leader-digit', { role: 'admin', body: { cedulas: [c.leaderB.cedula], action: 'off' } })
  if (c.photoRequired !== undefined) await ok('PATCH', '/coordinator-access/settings', 'admin', { photoRequired: c.photoRequired })
  if (c.words)
    await ok('PATCH', '/platform/neutral-words', 'superadmin', { on: c.words.on === true, words: c.words.words, roles: c.words.roles })
  if (c.discreet) {
    await ok('PATCH', '/platform/discreet-mode', 'superadmin', {
      discreet: c.discreet.discreet === true,
      discreetName: c.discreet.discreetName,
      bare: c.discreet.bare === true,
      phrase: c.discreet.phrase ?? null,
      color: c.discreet.color ?? 'azul',
      background: c.discreet.background ?? 'gris',
    })
  }
})

// Todo lo que la persona puede leer en la pantalla: el texto, las ayudas de los campos, los nombres para el lector
// de pantalla, las opciones de las listas y el título de la pestaña. Sin el nombre de la campaña ni el de la
// actividad (los pone el cliente).
async function screenWords(page) {
  const text = await page.evaluate(() => {
    const parts = [document.title, document.body.innerText]
    for (const el of document.querySelectorAll('[placeholder], [aria-label], [title], option')) {
      parts.push(el.getAttribute('placeholder') ?? '', el.getAttribute('aria-label') ?? '', el.getAttribute('title') ?? '')
      if (el.tagName === 'OPTION') parts.push(el.textContent ?? '')
    }
    return parts.join('\n')
  })
  return [c.name, c.activity?.name].filter(Boolean).reduce((t, drop) => t.split(drop).join(''), text)
}

// Falla si en la pantalla aparece alguna de las palabras de siempre, diciendo cuál y dónde
async function expectNeutral(page, where) {
  await settle(page, 800)
  const text = await screenWords(page)
  const found = []
  for (const [word, pattern] of FORBIDDEN) {
    const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`)
    for (const m of text.matchAll(global)) {
      const from = Math.max(0, m.index - 40)
      found.push(`«${word}»: …${text.slice(from, m.index + m[0].length + 40).replace(/\s+/g, ' ')}…`)
    }
  }
  expect(found, `${where}: palabras de siempre en la pantalla`).toEqual([])
  return text
}

test('[sup-palabras-neutras] El Super Admin ve las dos líneas, las palabras de listas cerradas y el Revisor sin marcar', async ({
  page,
}) => {
  const w = await enterAs(page, 'superadmin')
  await page.goto('/')
  const discreet = page.getByRole('region', { name: 'Modo discreto' })
  await expect(discreet).toBeVisible()
  await discreet.getByRole('button', { name: 'Cambiar ▾' }).click()
  await expect(page.locator('#discreto-frase')).toHaveValue(PHRASE)
  await expect(discreet.getByRole('radio', { name: 'Verde', exact: true })).toBeChecked()
  await expect(discreet.getByRole('radio', { name: 'Crema', exact: true })).toBeChecked()

  const card = page.getByRole('region', { name: 'Palabras neutras' })
  await expect(card).toContainText('Palabras neutras: prendidas')
  await expect(card).toContainText('«promotores» y «contactos»')
  await card.getByRole('button', { name: 'Cambiar ▾' }).click()
  await expect(card.getByRole('switch', { name: 'Palabras neutras para la gente de calle' })).toHaveAttribute('aria-checked', 'true')
  // Las que tienen opciones van en una lista; las demás, fijas
  await expect(card.locator('#palabra-coordinator')).toHaveValue('gestor')
  await expect(card.locator('#palabra-leader')).toHaveValue('promotor')
  await expect(card.locator('#palabra-leader option')).toHaveText([/promotor/i, /enlace/i, /referente/i])
  await expect(card.locator('output#palabra-affiliate')).toHaveText('Contacto')
  // A quiénes: los de calle marcados, el Revisor no
  await expect(card.getByRole('checkbox', { name: 'Revisor', exact: true })).not.toBeChecked()
  await expect(card.getByRole('checkbox', { name: 'Coordinador', exact: true })).toBeChecked()
  await expect(card.getByRole('checkbox', { name: 'Líder', exact: true })).toBeChecked()
  await expect(card.getByText('Así lo ve un promotor')).toBeVisible()
  await expect(card.getByRole('button', { name: 'Guardar los cambios' })).toBeDisabled()
  await expectHealthy(page, w)
})

test('[sup-discreto-frase] La entrada sin sesión: el nombre, la frase, el color y el fondo escogidos', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(NAME, { exact: true }).first()).toBeVisible()
  await expect(page.getByText(PHRASE, { exact: true })).toBeVisible()
  const colors = await page.evaluate(() => {
    const css = getComputedStyle(document.documentElement)
    return { brand: css.getPropertyValue('--brand-600').trim(), canvas: css.getPropertyValue('--apple-canvas').trim() }
  })
  expect(colors).toEqual({ brand: '#1f7a4d', canvas: '#f6f1e7' })
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', /^#/)
  expect(await page.title()).not.toMatch(/\bEVE\b/)
})

test('[coo-palabras-neutras] El gestor abre todas sus pantallas sin las palabras de siempre', async ({ page }) => {
  const w = await enterWith(page, c.coordAccount.token, c.coordAccount.user)
  await page.goto('/')
  await expect(page.getByRole('tab', { name: /Mis promotores/i })).toBeVisible()
  await expectNeutral(page, 'Digitar')

  // La planilla de un promotor, con el formulario para digitar a un contacto
  await page.goto(`/#/digitar/${c.leaderA.cedula}`)
  await expect(page.getByLabel('Cédula *')).toBeVisible()
  await expectNeutral(page, 'La planilla de un promotor')

  await page.goto('/#/no-entraron')
  await expectNeutral(page, 'Lo que no entró')

  // Sus promotores, con la dirección nueva, y uno abierto
  await page.goto('/#/mis-promotores')
  await expect(page.getByRole('tab', { name: /^Mis promotores/i, selected: true })).toBeVisible()
  await page.getByText(/pablo/i).first().click()
  await expectNeutral(page, 'Mis promotores')
  // La dirección de siempre sigue sirviendo
  await page.goto('/#/mis-lideres')
  await expect(page.getByRole('tab', { name: /^Mis promotores/i, selected: true })).toBeVisible()

  await page.getByRole('tab', { name: /Actividades/ }).click()
  await expect(page.getByText(/Entrega de mercados/).first()).toBeVisible()
  await expectNeutral(page, 'Actividades')
  // Transporte, si la tiene
  const transport = page.getByRole('tab', { name: /Transporte/ })
  if (await transport.count()) {
    await transport.click()
    await expectNeutral(page, 'Transporte')
  }
  await expectHealthy(page, w)
})

test('[ayu-palabras-neutras] El ayudante digita para su gestor sin las palabras de siempre', async ({ page }) => {
  const h = await loginAs(c.helper.username, c.helper.password)
  expect(h.status, 'el ayudante entra').toBeLessThan(300)
  expect(h.body.user.campaign.neutralWordsOn, 'su entrada trae las palabras').toBe(true)
  const w = await enterWith(page, h.body.access_token, h.body.user)
  await page.goto('/')
  await expectNeutral(page, 'Digitar (ayudante)')
  await page.goto(`/#/digitar/${c.leaderA.cedula}`)
  await expect(page.getByLabel('Cédula *')).toBeVisible()
  await expectNeutral(page, 'La planilla de un promotor (ayudante)')
  await expectHealthy(page, w)
})

// La gente de calle usa el celular
test.describe('En el celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('[lid-palabras-neutras] El promotor ve sus contactos sin las palabras de siempre', async ({ page }) => {
    const w = await enterWith(page, c.leaderAccount.token, c.leaderAccount.user)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: /Mis contactos/i })).toBeVisible()
    await expect(page.getByText(/luz/i).first()).toBeVisible()
    await expectNeutral(page, 'Mis contactos')
    await page.getByText(/luz/i).first().click()
    await expectNeutral(page, 'Un contacto abierto')
    await expectHealthy(page, w)
  })

  test('[lid-digita-palabras-neutras] El promotor que digita su gente, sin las palabras de siempre', async ({ page }) => {
    const w = await enterWith(page, c.digitAccount.token, c.digitAccount.user)
    await page.goto('/')
    await expect(page.getByRole('tab', { name: /Mis contactos/i })).toBeVisible()
    await expectNeutral(page, 'Mis contactos (digita)')
    await page.getByRole('tab', { name: 'Digitar' }).click()
    await expect(page.getByLabel('Cédula *')).toBeVisible()
    await expectNeutral(page, 'Digitar (promotor)')
    await expectHealthy(page, w)
  })
})

test('[adm-palabras-neutras] El Admin sigue viendo las de siempre y, en Configuración, lo que ve la gente de calle', async ({ page }) => {
  // Entra de nuevo para traer la línea de Configuración (las palabras se prendieron en esta prueba)
  const cred = credentialFor('admin')
  const fresh = await login(cred.username, cred.password)
  expect(fresh.status, 'el Admin entra').toBeLessThan(300)
  expect(fresh.body.user.campaign.neutralWords, 'el Admin no lleva las palabras neutras').toBeNull()
  const w = await enterWith(page, fresh.body.access_token, fresh.body.user)
  await page.goto('/#/configuracion')
  await settle(page, 800)
  const line = page.getByRole('region', { name: 'Palabras neutras' })
  await expect(line).toContainText('Palabras neutras prendidas')
  await expect(line).toContainText('«promotores» y «contactos»')
  await line.getByRole('button', { name: 'Ver más ▾' }).click()
  await expect(line).toContainText(/los coordinadores/i)
  await expect(line).toContainText('líder → promotor')
  await expect(line).toContainText('pedagogo → visitador (pedagogía → visitas)')
  await expect(line).toContainText('votos → contactos')
  await expect(line).not.toContainText('los revisores')
  // El resto de su pantalla, con las palabras de siempre
  expect(await page.locator('body').innerText()).toMatch(/L[ií]deres/)
  await expectHealthy(page, w)
})
