import { expect } from '@playwright/test'
import { API_URL } from '../lib/env.mjs'
import { session } from '../lib/api.mjs'

// Piezas comunes de las pruebas de punta a punta.

// Lo único que la app puede mandar al servidor fuera de consultas durante QA:
// entrar. El "estoy en línea" (heartbeat) se bloquea en silencio — cambia la
// hora de última conexión, y QA no cambia nada. Salir también: cerraría la
// sesión que comparten las pruebas de ese rol (ver lib/api.mjs).
const ALLOWED_WRITES = [/\/auth\/login$/, /\/auth\/switch-role$/]
// El aviso de cada descarga al historial de lo delicado (ver frontend utils/sensitiveLog.js) también: la QA
// que mira no deja nada anotado; lo revisa la QA que escribe (escribe/e2e/58-historial.spec.mjs).
const SILENT_BLOCK = [/\/users\/heartbeat$/, /\/auth\/logout$/, /\/history\/exports$/]
// Consultas que van por POST porque llevan una lista (no guardan nada): las fotos de varias personas
// a la vez, comparar una base externa y las caras de la libreta del Visor
const READ_POSTS = [/\/affiliates\/photo-urls$/, /\/person-photos\/batch\/images$/, /\/external-cross$/, /\/notebook\/faces$/]

// Entra como un rol sin pasar por el formulario (la prueba del formulario va
// aparte): deja la sesión en el navegador como lo hace la pantalla de entrada.
// Devuelve un vigilante que anota errores de la página, respuestas con error
// del servidor e intentos de escritura bloqueados.
export async function enterAs(page, role) {
  const s = await session(role)
  if (!s) throw new Error(`Sin usuario para ${role}`)
  await page.addInitScript(
    ([token, user]) => {
      if (!sessionStorage.getItem('qa-session-set')) {
        localStorage.setItem('token', token)
        localStorage.setItem('user', JSON.stringify(user))
        sessionStorage.setItem('qa-session-set', '1')
      }
    },
    [s.token, s.user],
  )
  return watch(page)
}

export function watch(page) {
  const w = { pageErrors: [], apiErrors: [], blockedWrites: [], consoleErrors: [] }
  page.on('pageerror', (e) => w.pageErrors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|favicon|ERR_FAILED|net::ERR_ABORTED/.test(m.text()))
      w.consoleErrors.push(m.text())
  })
  page.on('response', (res) => {
    const url = res.url()
    if (url.startsWith(API_URL) && res.status() >= 400 && res.request().method() === 'GET') {
      w.apiErrors.push(`${res.status()} ${res.request().method()} ${url.slice(API_URL.length)}`)
    }
  })
  // Una consulta que ni siquiera recibe respuesta (ej. el servidor contesta un
  // error sin los encabezados que pide el navegador y este la descarta)
  page.on('requestfailed', (req) => {
    const error = req.failure()?.errorText ?? ''
    if (req.url().startsWith(API_URL) && req.method() === 'GET' && !/ERR_ABORTED/.test(error)) {
      w.apiErrors.push(`sin respuesta (${error}) GET ${req.url().slice(API_URL.length)}`)
    }
  })
  page.route(`${API_URL}/**`, (route) => {
    const req = route.request()
    const path = req.url().slice(API_URL.length).split('?')[0]
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method()) || [...ALLOWED_WRITES, ...READ_POSTS].some((r) => r.test(path))) return route.continue()
    if (!SILENT_BLOCK.some((r) => r.test(path))) w.blockedWrites.push(`${req.method()} ${path}`)
    return route.fulfill({ status: 204, body: '' })
  })
  return w
}

// Espera a que la pantalla termine de cargar: sin "Cargando…" ni rueditas
export async function settle(page, ms = 600) {
  await page.waitForLoadState('domcontentloaded')
  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    const busy = await page
      .locator('text=/^Cargando|Preparando…|Consultando\\.\\.\\./')
      .or(page.locator('.animate-spin'))
      .first()
      .isVisible()
      .catch(() => false)
    if (!busy) break
    await page.waitForTimeout(250)
  }
  await page.waitForTimeout(ms)
}

// Lo que toda pantalla debe cumplir
export async function expectHealthy(page, w, { allowApi = [] } = {}) {
  const api = w.apiErrors.filter((e) => !allowApi.some((r) => r.test(e)))
  expect(w.pageErrors, 'errores de JavaScript en la página').toEqual([])
  expect(api, 'consultas que el servidor rechazó o fallaron').toEqual([])
  expect(w.blockedWrites, 'la pantalla intentó guardar algo solo con mirarla').toEqual([])
  expect(await page.locator('text=/No se pudo cargar|Algo salió mal/').count(), 'mensaje de error en pantalla').toBe(0)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, 'la página se sale por el costado').toBeLessThanOrEqual(1)
}

export function resetWatch(w) {
  w.pageErrors.length = 0
  w.apiErrors.length = 0
  w.blockedWrites.length = 0
  w.consoleErrors.length = 0
}

// La ficha de una persona: el panel que se abre encima de la pantalla al tocar un nombre
export const ficha = (page) =>
  page.getByText(/^(Ficha de la persona|Ficha de consulta)/).locator('xpath=ancestor::div[contains(@class,"overflow-y-auto")][1]')

// La vista previa de un PDF o un Excel
export const preview = (page) => page.getByRole('dialog', { name: 'Vista previa' })

// Espera a que la vista previa termine de armarse
export async function previewReady(page) {
  const dialog = preview(page)
  await expect(dialog).toBeVisible({ timeout: 120_000 })
  await expect(dialog.getByText('Preparando…')).toBeHidden({ timeout: 90_000 })
  return dialog
}

// Compartir abre una ventana del sistema que una prueba no puede ver: se anota lo que la app pidió
// compartir (el PDF) en window.__qa.shared, sin abrir nada. Imprimir se revisa por el marco oculto
// con el PDF que la app arma para la impresión del navegador.
export async function watchPrintAndShare(page, { share = false } = {}) {
  await page.addInitScript((share) => {
    window.__qa = { shared: [] }
    if (share) {
      navigator.canShare = () => true
      navigator.share = async (data) => {
        window.__qa.shared.push(...(data.files ?? []).map((f) => `${f.name} (${f.type})`))
      }
    }
  }, share)
}

// La primera opción de un desplegable que no sea «Todos…»
export async function firstRealOption(select) {
  const options = await select.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, label: o.textContent.trim() })))
  return options.find((o) => o.value && !/^(Todos|Todas|Elegir|Elige)/i.test(o.label))
}

// «Mostrando 4 de 10 filtrados (70 en total)» → { shown: 4, filtered: 10, total: 70 }
export async function shownCount(page) {
  const text = await page.getByText(/^Mostrando \d/).first().innerText()
  // Con punto de miles: «Mostrando 50 de 1.234 filtrados (287.769 en total)»
  const [shown, filtered, total] = (text.match(/\d[\d.]*/g) ?? []).map((n) => Number(n.replace(/\./g, '')))
  return { shown, filtered, total }
}

// Deslizar con el dedo sobre algo (dx < 0: hacia la izquierda)
export async function swipe(locator, dx) {
  await locator.evaluate((el, dx) => {
    const touch = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 })
    el.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(200)], changedTouches: [touch(200)], bubbles: true }))
    el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(200 + dx)], bubbles: true }))
  }, dx)
}
