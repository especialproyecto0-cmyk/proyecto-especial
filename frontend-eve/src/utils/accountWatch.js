// Varias pestañas del mismo navegador (hallazgo n.º 27 de docs/seguridad/hallazgos.md): el pase vive en el
// navegador y lo usan todas las pestañas. Si en otra se entra con otra cuenta, esta seguiría mostrando lo de antes
// pero pediría y guardaría con la cuenta nueva (su campaña y su rol). Por eso cada pestaña escucha cuando otra cambia
// la cuenta (el aviso `storage` del navegador, que solo les llega a las demás) y, si cambió, se vuelve a cargar.

// El aviso que se muestra después de recargar (una sola vez)
export const OTHER_TAB_KEY = 'eve:otraPestana'
export const OTHER_TAB_TITLE = 'Entraste con otra cuenta en otra pestaña'
export const OTHER_TAB_TEXT = 'Esta pestaña se actualizó para mostrar esa cuenta, así no se mezcla lo de una con lo de la otra.'
export const LOGGED_OUT_ELSEWHERE = 'Saliste de EVE en otra pestaña.'

// ¿Es la misma cuenta? El usuario, su campaña y su rol (el que es coordinador y líder cambia de rol con «Ver como»)
export function sameAccount(a, b) {
  if (!a || !b) return !a && !b
  return a.username === b.username && (a.campaign?.id ?? null) === (b.campaign?.id ?? null) && a.role === b.role
}

export function readSavedUser(storage = globalThis.localStorage) {
  try {
    const saved = storage.getItem('user')
    return saved ? JSON.parse(saved) : null
  } catch {
    return null
  }
}

// current: la cuenta que muestra esta pestaña. onChange(siguiente): otra pestaña la cambió (siguiente es null si
// salió). Devuelve con qué dejar de escuchar.
export function watchAccount(current, onChange, { target = globalThis.window, storage = globalThis.localStorage } = {}) {
  if (!target?.addEventListener) return () => {}
  function onStorage(event) {
    // key null: se borró todo el almacenamiento
    if (event.key !== null && event.key !== 'user' && event.key !== 'token') return
    if (event.storageArea && event.storageArea !== storage) return
    const next = readSavedUser(storage)
    if (sameAccount(current, next)) return
    onChange(next)
  }
  target.addEventListener('storage', onStorage)
  return () => target.removeEventListener('storage', onStorage)
}
