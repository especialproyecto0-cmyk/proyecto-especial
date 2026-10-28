// La copia de EVE en este equipo, para que abra aunque no haya internet (ver
// sw/sw.js). Solo en la versión publicada: en desarrollo no hay copia.

export function registerAppCopy() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // sin copia (navegador viejo o modo privado): EVE funciona igual con internet
    })
  })
}

// ¿Este equipo ya abre EVE sin internet? (la copia ya está activa en esta pestaña)
export const appCopyReady = () => !!globalThis.navigator?.serviceWorker?.controller

// fn() cuando la copia queda activa (la primera vez tarda unos segundos)
export function onAppCopyReady(fn) {
  const sw = globalThis.navigator?.serviceWorker
  if (!sw) return () => {}
  sw.addEventListener('controllerchange', fn)
  return () => sw.removeEventListener('controllerchange', fn)
}
