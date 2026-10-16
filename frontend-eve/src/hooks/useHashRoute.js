import { useSyncExternalStore, useMemo } from 'react'
import { parseHash, formatHash } from '../utils/hashRoute.js'

// La URL es la fuente de verdad de "en qué pantalla estoy". Varios
// componentes leen la misma URL (el dashboard, la ficha); navigate() avisa a
// todos con un evento propio, porque pushState no dispara popstate.
export const CHANGE_EVENT = 'eve:navigate'

function subscribe(callback) {
  window.addEventListener('popstate', callback)
  window.addEventListener('hashchange', callback)
  window.addEventListener(CHANGE_EVENT, callback)
  return () => {
    window.removeEventListener('popstate', callback)
    window.removeEventListener('hashchange', callback)
    window.removeEventListener(CHANGE_EVENT, callback)
  }
}

const getSnapshot = () => window.location.hash

// replace: true no agrega una entrada al historial (ej. corregir una URL
// inválida, o cerrar algo que no se abrió con un push).
// state: se guarda en history.state de la nueva entrada (ver PersonDetailProvider).
export function navigate(route, { replace = false, state = null } = {}) {
  const url = formatHash(route)
  if (url === window.location.hash && !replace) return
  if (replace) window.history.replaceState(state, '', url)
  else window.history.pushState(state, '', url)
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

export default function useHashRoute() {
  const hash = useSyncExternalStore(subscribe, getSnapshot, () => '')
  return useMemo(() => parseHash(hash), [hash])
}
