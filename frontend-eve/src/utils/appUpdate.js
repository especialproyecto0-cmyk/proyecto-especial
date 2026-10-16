import { createWorkTracker } from './workInProgress.js'
import { parseHash } from './hashRoute.js'
import { shouldInvalidateCache } from '../api/apiCache.js'
import { CHANGE_EVENT } from '../hooks/useHashRoute.js'

// Versión nueva de EVE publicada mientras alguien la tenía abierta. La app no
// baja todo de una vez: varias pantallas se bajan al usarlas, y después de
// publicar solo quedan las piezas nuevas — en una pestaña vieja, el botón que
// necesitaba una pieza vieja no hacía nada (pasó con "Tomar foto").
//
// - Si una pieza no carga y /version.json confirma que hay una versión nueva,
//   se recarga sola (con un aviso corto). Sin señal no se recarga: el
//   servidor no responde y se deja todo como está.
// - Al volver a la app (y cada 10 minutos con la pantalla prendida) se
//   revisa si hay versión nueva y se avisa con un botón para actualizar.
// - Y se pone al día sola en un momento tranquilo: al volver a EVE después de
//   10 minutos o más fuera, o al cambiar de pantalla en el menú — nunca con
//   algo a medias (ver workInProgress.js). Antes, con "Después", el aviso no
//   volvía y la persona podía quedarse días con la versión vieja.
// - Después de recargar sale "✓ EVE se actualizó" unos segundos, para que
//   nadie se asuste si vio parpadear la pantalla.

export const APP_VERSION = import.meta.env.VITE_APP_VERSION
const RELOAD_KEY = 'eve-update-reload'
const UPDATED_FROM_KEY = 'eve-updated-from'
const RELOAD_GUARD_MS = 60_000
const CHECK_EVERY_MS = 10 * 60_000
export const AWAY_MS = 10 * 60_000

// ¿Recargar? Solo si el servidor confirma otra versión, y no si ya se
// recargó por lo mismo hace menos de un minuto (así nunca queda en bucle).
export function shouldReload({ published, current, lastReloadAt, now }) {
  if (!published || published === current) return false
  return !(lastReloadAt && now - lastReloadAt < RELOAD_GUARD_MS)
}

// La pantalla del menú en la que está ("buscar", "informes"...): las pestañas
// internas y lo que va después del "?" no cuentan como cambiar de pantalla.
export function screenOf(hash) {
  return parseHash(hash).path[0] ?? ''
}

export async function fetchPublishedVersion() {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return null
    const data = await res.json()
    return typeof data?.version === 'string' ? data.version : null
  } catch {
    return null // sin señal o sin servidor
  }
}

function lastReload() {
  try {
    return Number(sessionStorage.getItem(RELOAD_KEY) || 0)
  } catch {
    return 0
  }
}

function showNotice(text, { dark = false, removeAfterMs = 0 } = {}) {
  const el = document.createElement('div')
  el.setAttribute('role', 'status')
  el.textContent = text
  el.style.cssText =
    `position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:6000;background:${dark ? '#1d1d1f' : '#0066cc'};color:#fff;` +
    'padding:10px 16px;border-radius:9999px;font:500 14px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);white-space:nowrap'
  document.body.appendChild(el)
  if (removeAfterMs) setTimeout(() => el.remove(), removeAfterMs)
}

function reload(notice, delayMs) {
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    sessionStorage.setItem(UPDATED_FROM_KEY, APP_VERSION ?? '')
  } catch {
    // sin sessionStorage: igual se recarga (solo que sin el "✓ EVE se actualizó")
  }
  if (notice) showNotice(notice)
  setTimeout(() => window.location.reload(), delayMs)
}

// "Actualizar ahora" del aviso: la persona lo pidió, sin más preguntas
export function updateNow() {
  reload(null, 0)
}

let published = null // la versión publicada, si es otra que la abierta
const listeners = new Set()

// fn() se llama una vez cuando se detecta una versión nueva (para el aviso con botón)
export function onNewVersion(fn) {
  listeners.add(fn)
  if (published) fn()
  return () => listeners.delete(fn)
}

async function checkForNewVersion() {
  if (published || document.visibilityState !== 'visible') return
  const latest = await fetchPublishedVersion()
  if (latest && latest !== APP_VERSION) {
    published = latest
    listeners.forEach((fn) => fn())
  }
}

async function reloadIfOutdated() {
  const latest = await fetchPublishedVersion()
  if (!shouldReload({ published: latest, current: APP_VERSION, lastReloadAt: lastReload(), now: Date.now() })) return
  reload('Hay una versión nueva de EVE · actualizando…', 900)
}

// ¿Hay una ventana abierta? (ficha, confirmación, detalle, el menú del celular)
const WINDOW_SELECTOR = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], .fixed.inset-0'
function hasOpenWindow() {
  for (const el of document.querySelectorAll(WINDOW_SELECTOR)) {
    const style = getComputedStyle(el)
    if (style.display !== 'none' && style.visibility !== 'hidden') return true
  }
  return false
}

const work = createWorkTracker({ hasOpenWindow })

// Momento tranquilo: hay versión nueva y nada a medias
function updateIfQuiet() {
  if (!shouldReload({ published, current: APP_VERSION, lastReloadAt: lastReload(), now: Date.now() })) return
  if (work.isBusy()) return
  reload('Actualizando EVE…', 600)
}

function showUpdatedNotice() {
  let from
  try {
    from = sessionStorage.getItem(UPDATED_FROM_KEY)
    sessionStorage.removeItem(UPDATED_FROM_KEY)
  } catch {
    return
  }
  // Si el servidor todavía entregó la misma versión, no se dice que se actualizó
  if (from === null || from === APP_VERSION) return
  showNotice('✓ EVE se actualizó', { dark: true, removeAfterMs: 3000 })
}

// Lo que la persona hace, para saber si hay algo a medias (ver workInProgress.js)
function watchWork(api) {
  document.addEventListener('input', (e) => work.typed(e.target), true)
  document.addEventListener('change', (e) => work.typed(e.target), true)
  document.addEventListener('click', (e) => work.clicked(e.target?.closest?.('a[href], input[type="file"]')), true)
  // Cerró la cámara o la galería sin elegir foto
  document.addEventListener(
    'cancel',
    (e) => {
      if (e.target?.tagName === 'INPUT') work.pickerCanceled()
    },
    true,
  )
  // Guardar = cualquier cambio real (el heartbeat y la entrada no cuentan; ver apiCache.js)
  api.interceptors.request.use((config) => {
    if (shouldInvalidateCache(config.method, config.url)) {
      config.eveSave = true
      work.saveStarted()
    }
    return config
  })
  api.interceptors.response.use(
    (response) => {
      if (response.config?.eveSave) work.saveEnded(true)
      return response
    },
    (error) => {
      if (error.config?.eveSave) work.saveEnded(false)
      return Promise.reject(error)
    },
  )
}

// Al volver a EVE después de 10 minutos o más fuera
function watchReturns() {
  let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') {
      hiddenAt = Date.now()
      return
    }
    const awayMs = hiddenAt ? Date.now() - hiddenAt : 0
    hiddenAt = 0
    await checkForNewVersion()
    if (awayMs >= AWAY_MS) updateIfQuiet()
  })
}

// Al cambiar de pantalla en el menú: se espera a que se dibuje la nueva (y se
// cierre el menú del celular) y se recarga ya en la pantalla que eligió.
function watchScreens() {
  let screen = screenOf(window.location.hash)
  const onRoute = () => {
    const next = screenOf(window.location.hash)
    if (next === screen) return
    const changed = Boolean(screen && next)
    screen = next
    if (!changed) return
    work.screenChanged()
    if (published) setTimeout(updateIfQuiet, 150)
  }
  window.addEventListener(CHANGE_EVENT, onRoute)
  window.addEventListener('popstate', onRoute)
  window.addEventListener('hashchange', onRoute)
}

let started = false
export function startUpdateWatch({ api } = {}) {
  if (started) return
  started = true
  window.addEventListener('vite:preloadError', () => {
    reloadIfOutdated()
  })
  showUpdatedNotice()
  // En desarrollo no hay /version.json: solo se vigila la versión publicada
  if (!import.meta.env.PROD) return
  if (api) watchWork(api)
  watchReturns()
  watchScreens()
  setInterval(checkForNewVersion, CHECK_EVERY_MS)
}
