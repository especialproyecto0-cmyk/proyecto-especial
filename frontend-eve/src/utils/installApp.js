// Instalar EVE (con su ícono, en el celular o el computador; ver
// public/manifest.webmanifest). Android y Chrome/Edge en el computador
// avisan que se puede (beforeinstallprompt) y se instala con un botón; el
// iPhone no avisa: se explica cómo («Compartir › Agregar a inicio»).

let deferred = null
const listeners = new Set()
const notify = () => listeners.forEach((fn) => fn())

// Al arrancar (ver main.jsx): el aviso del navegador llega una sola vez
export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    notify()
  })
}

export function onInstallChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Abierta desde el ícono (ya instalada)
export const isInstalled = (win = globalThis) =>
  !!win.matchMedia?.('(display-mode: standalone)').matches || win.navigator?.standalone === true

// iPhone o iPad (el iPad se presenta como Mac, pero con pantalla táctil)
export const isIos = (nav = globalThis.navigator) =>
  /iPhone|iPad|iPod/.test(nav?.userAgent ?? '') || (nav?.platform === 'MacIntel' && nav?.maxTouchPoints > 1)

export const canPromptInstall = () => !!deferred

// true si la persona aceptó instalar
export async function promptInstall() {
  if (!deferred) return false
  const event = deferred
  deferred = null
  event.prompt()
  const { outcome } = await event.userChoice
  notify()
  return outcome === 'accepted'
}
