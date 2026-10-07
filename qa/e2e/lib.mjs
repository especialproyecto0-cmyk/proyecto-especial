import { expect } from '@playwright/test'
import { API_URL } from '../lib/env.mjs'
import { session } from '../lib/api.mjs'

// Piezas comunes de las pruebas de punta a punta.

// Lo único que la app puede mandar al servidor fuera de consultas durante QA:
// entrar. El "estoy en línea" (heartbeat) se bloquea en silencio — cambia la
// hora de última conexión, y QA no cambia nada.
const ALLOWED_WRITES = [/\/auth\/login$/, /\/auth\/switch-role$/]
const SILENT_BLOCK = [/\/users\/heartbeat$/]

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
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method()) || ALLOWED_WRITES.some((r) => r.test(path))) return route.continue()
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
