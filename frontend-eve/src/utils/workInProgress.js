// ¿Hay algo a medias en EVE? Lo pregunta la actualización automática (ver
// appUpdate.js) para no recargar encima de lo que la persona está haciendo.
// Cuenta como "a medias":
// - un campo donde escribió y que sigue en pantalla con algo adentro (el
//   buscador, los filtros y las listas de opciones no cuentan);
// - una ventana abierta: la ficha, una confirmación, un detalle, el menú del celular;
// - haber salido desde EVE a la cámara, la galería, a llamar o a WhatsApp,
//   hasta que guarde algo, cambie de pantalla o pasen 30 minutos (el Llamador
//   vuelve a anotar cómo le fue; el Líder, a subir la foto);
// - algo guardándose en ese momento.

export const LEFT_APP_MS = 30 * 60_000

// Campos donde escribir (o marcar) es trabajo que se perdería al recargar.
// Un <select> casi siempre es un filtro o una opción de la lista: no cuenta.
const TEXT_TYPES = ['', 'text', 'tel', 'email', 'number', 'date', 'time', 'datetime-local', 'password']
const WORK_INPUT_TYPES = new Set([...TEXT_TYPES, 'file', 'checkbox', 'radio'])
const SEARCH_LIKE = /^\s*(buscar|filtrar)/i

const attr = (el, name) => (el?.getAttribute?.(name) ?? '').toString()
const inputType = (el) => attr(el, 'type').toLowerCase()
const isChoice = (el) => ['checkbox', 'radio'].includes(inputType(el))

export function countsAsWork(el) {
  if (el?.tagName === 'TEXTAREA') return true
  if (el?.tagName !== 'INPUT' || !WORK_INPUT_TYPES.has(inputType(el))) return false
  if (attr(el, 'role') === 'searchbox') return false
  return !SEARCH_LIKE.test(attr(el, 'placeholder')) && !SEARCH_LIKE.test(attr(el, 'aria-label'))
}

// Lo que saca de EVE a otra app: elegir una foto, llamar, escribir por WhatsApp
export function leavesApp(el) {
  if (el?.tagName === 'INPUT') return inputType(el) === 'file'
  const href = attr(el, 'href')
  return /^(tel:|sms:|whatsapp:)/i.test(href) || /^https?:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(href)
}

// Sigue en pantalla con algo adentro (una casilla marcada cuenta hasta que se guarde)
const holdsWork = (el) => el.isConnected && (isChoice(el) || String(el.value ?? '') !== '')

// hasOpenWindow: ¿hay una ventana abierta? (en el navegador, ver appUpdate.js)
export function createWorkTracker({ hasOpenWindow = () => false, now = () => Date.now() } = {}) {
  let touched = new Set()
  let leftAppAt = 0
  let saving = 0

  return {
    typed(el) {
      if (!countsAsWork(el)) return
      touched.add(el)
      if (inputType(el) === 'file') leftAppAt = 0 // ya volvió con la foto: ahora cuenta el campo
    },
    clicked(el) {
      if (leavesApp(el)) leftAppAt = now()
    },
    pickerCanceled() {
      leftAppAt = 0
    },
    saveStarted() {
      saving += 1
    },
    // Al guardar, lo marcado ya se usó; un texto que sigue escrito sigue contando
    // (pudo guardarse otra cosa mientras ese campo quedaba a medias).
    saveEnded(ok) {
      saving = Math.max(0, saving - 1)
      if (!ok) return
      leftAppAt = 0
      touched = new Set([...touched].filter((el) => el.isConnected && !isChoice(el)))
    },
    screenChanged() {
      leftAppAt = 0
    },
    isBusy() {
      if (saving > 0) return true
      if (leftAppAt && now() - leftAppAt < LEFT_APP_MS) return true
      if (hasOpenWindow()) return true
      for (const el of touched) {
        if (holdsWork(el)) return true
        if (!el.isConnected) touched.delete(el)
      }
      return false
    },
  }
}
