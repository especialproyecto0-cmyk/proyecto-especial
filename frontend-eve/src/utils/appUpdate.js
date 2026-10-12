// Versión nueva de EVE publicada mientras alguien la tenía abierta. La app no
// baja todo de una vez: varias pantallas se bajan al usarlas, y después de
// publicar solo quedan las piezas nuevas — en una pestaña vieja, el botón que
// necesitaba una pieza vieja no hacía nada (pasó con "Tomar foto").
//
// - Si una pieza no carga y /version.json confirma que hay una versión nueva,
//   se recarga sola (con un aviso corto). Sin señal no se recarga: el
//   servidor no responde y se deja todo como está.
// - Al volver a la app (y cada 10 minutos con la pantalla prendida) se
//   revisa si hay versión nueva y se avisa con un botón para actualizar,
//   sin recargar de golpe por si había algo a medio llenar.

export const APP_VERSION = import.meta.env.VITE_APP_VERSION
const RELOAD_KEY = 'eve-update-reload'
const RELOAD_GUARD_MS = 60_000
const CHECK_EVERY_MS = 10 * 60_000

// ¿Recargar? Solo si el servidor confirma otra versión, y no si ya se
// recargó por lo mismo hace menos de un minuto (así nunca queda en bucle).
export function shouldReload({ published, current, lastReloadAt, now }) {
  if (!published || published === current) return false
  return !(lastReloadAt && now - lastReloadAt < RELOAD_GUARD_MS)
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

function showUpdatingNotice() {
  const el = document.createElement('div')
  el.setAttribute('role', 'status')
  el.textContent = 'Hay una versión nueva de EVE · actualizando…'
  el.style.cssText =
    'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:6000;background:#0066cc;color:#fff;' +
    'padding:10px 16px;border-radius:9999px;font:500 14px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);white-space:nowrap'
  document.body.appendChild(el)
}

async function reloadIfOutdated() {
  const published = await fetchPublishedVersion()
  if (!shouldReload({ published, current: APP_VERSION, lastReloadAt: lastReload(), now: Date.now() })) return
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    // sin sessionStorage: igual se recarga
  }
  showUpdatingNotice()
  setTimeout(() => window.location.reload(), 900)
}

const listeners = new Set()
let newVersion = false

// fn() se llama una vez cuando se detecta una versión nueva (para el aviso con botón)
export function onNewVersion(fn) {
  listeners.add(fn)
  if (newVersion) fn()
  return () => listeners.delete(fn)
}

async function checkForNewVersion() {
  if (newVersion || document.visibilityState !== 'visible') return
  const published = await fetchPublishedVersion()
  if (published && published !== APP_VERSION) {
    newVersion = true
    listeners.forEach((fn) => fn())
  }
}

let started = false
export function startUpdateWatch() {
  if (started) return
  started = true
  window.addEventListener('vite:preloadError', () => {
    reloadIfOutdated()
  })
  // En desarrollo no hay /version.json: solo se vigila la versión publicada
  if (!import.meta.env.PROD) return
  document.addEventListener('visibilitychange', checkForNewVersion)
  setInterval(checkForNewVersion, CHECK_EVERY_MS)
}
